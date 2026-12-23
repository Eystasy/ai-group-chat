// 手机版 window.api。支持常规模式、自由讨论、毒舌、夸夸、主持、风暴、工作、投票和用量统计；
// 会话、消息、角色存 SQLite
import { MEMBERS, type Api, type ChatEvent, type Member, type Result, type TestProgress } from '../shared/types'
import { deleteCustom, getSettings, load, saveCustom, saveSettings, setSolo } from './settings'
import { linkCheck, listModels, testModels } from './llm'
import { initialMembers } from './members'
import { openDb } from './db'
import { openDriver, type Driver } from './driver'
import { applyBackup, askMode, autoBackup, blocking, exportData, listBackups, pickFile, readBackup, readStored } from './backup'
import { busy, hooks as chatHooks, maskSettings, reply, stopChat } from './chat'
import { recap, summaryConfig } from './summary'
import { search, shareReport, writeReport } from './report'
import { deliver, newProject, saveOne, writeFiles } from './files'
import { createWork } from '../main/work'
import { hooks, openUsage, priceConfig, readLedger, reset, usage } from './usage'
import { readJson, writeJson } from './settings'
import { createScheduler } from '../main/scheduler'
import * as ballot from '../shared/vote'
import { CUT, draft, recover } from './draft'

const listeners = new Set<(event: ChatEvent) => void>()
const testListeners = new Set<(p: TestProgress) => void>()
const emit = (event: ChatEvent) => listeners.forEach(f => f(event))
const ok = async <T>(data: T): Promise<Result<T>> => ({ ok: true, data })
const no = async (): Promise<Result<never>> => ({ ok: false, error: '手机版暂不支持此功能' })
const run = async <T>(work: () => Promise<T>): Promise<Result<T>> => {
  try { return { ok: true, data: await work() } }
  catch (e) { return { ok: false, error: (e as Error).message } }
}
let nextId = 2_000_000 // 与群聊调度器的编号错开
let db: Awaited<ReturnType<typeof openDb>>
let driver: Driver
// 正在生成的回复；清空和删除前要等它收尾
let running: Promise<unknown> = Promise.resolve()
const stopAndWait = async () => {
  stopChat()
  // 会话被清空或删除时，草稿不能在下次启动时又冒出来
  await draft.drop()
  await running.catch(() => {})
  // 群聊和工作模式的请求也要收尾，否则紧接着的新请求会被拒绝
  for (let i = 0; i < 60 && busy(); i++) await new Promise(r => setTimeout(r, 50))
}
// 只停常规回复和重新生成；群聊里插话不能打断正在发言的人或正在生成的汇报
let jobs = 0
const track = <T>(job: Promise<T>) => {
  jobs++
  running = job
  return job.finally(() => { jobs-- })
}
const stopJob = async () => { if (jobs) await stopAndWait() }
const idle = () => { if (chat.storming() || work.active()) throw new Error('讨论或任务进行中，结束后再试') }
// 会话操作逐个执行，避免交错
let queue: Promise<unknown> = Promise.resolve()
const locked = <T>(work: () => Promise<T>) => {
  const next = queue.then(work, work)
  queue = next.catch(() => {})
  return next
}

// 群聊调度器与桌面版是同一份代码。消息按顺序写库
let saves: Promise<unknown> = Promise.resolve()
let loaded = ''
let soloActive = false // 正在进行常规模式回复
let redoing = false // 重新生成时历史较短，不改已有摘要
const speak = (id: string, history: Parameters<typeof reply>[1], onDelta: (t: string) => void, hint: string, storm?: Parameters<typeof reply>[5]) =>
  reply(id, history, busy() ? onDelta : draft.track(db.session(), id, onDelta), t => emit({ type: 'notice', text: t }), hint, storm)
    .then(t => { emit({ type: 'link', ok: true, detail: '' }); return t })
    .catch(e => { if (/^(HTTP \d|网络错误|超时)/.test(e.message)) emit({ type: 'link', ok: false, detail: e.message.slice(0, 120) }); throw e })
const members = async () => {
  const { models } = await load()
  return (await db.active()).filter(id => models[id])
}
const save = (from: string, text: string, files?: Parameters<Api['send']>[4]) => {
  const session = db.session()
  saves = saves.then(() => db.add(from, text, files, session)).catch(e => emit({ type: 'notice', text: `保存失败：${e.message}` }))
}
// 记下群聊和工作模式是否在跑；一条发言结束（已存库或丢弃）后删掉草稿
const paused = { chat: true, work: true }
const from = (who: keyof typeof paused) => (e: ChatEvent) => {
  if (e.type === 'status') paused[who] = e.paused
  if (e.type === 'end') saves = saves.then(() => draft.drop())
  emit(e)
}
const chat = createScheduler({ speak, abort: stopChat, members, save, emit: from('chat'), search, report: writeReport })
// 工作模式与桌面版是同一份代码
const work = createWork({ speak, abort: stopChat, members, save, emit: from('work'), project: newProject, write: writeFiles, deliver })
// 投票：成员逐个表态，结果作为一条消息存入会话
let voting: { cancel: boolean } | undefined
let hides = 0 // 切到后台的次数，用来判断某一票是不是被后台打断的
const notVoting = () => { if (voting) throw new Error('投票进行中，请稍候') }
const cancelVote = () => { if (voting) { voting.cancel = true; stopChat() } }
async function vote(q: string, list: string[]) {
  notVoting()
  const line = (s: string) => String(s).replace(/\s+/g, ' ').trim()
  const question = line(q), options = list.map(line).filter(Boolean)
  if (!question || options.length < 2 || options.length > 4) throw new Error('请填写问题和 2～4 个方案')
  // 在第一个 await 之前占位，避免连点发起两次
  const job = voting = { cancel: false }, session = db.session()
  const gone = () => job.cancel || db.session() !== session
  try {
    chat.control('interrupt')
    await stopAndWait()
    await saves
    const history = await db.messages(session)
    const ids = await members()
    if (!ids.length) throw new Error('还没有成员选择模型')
    const ballots: ballot.Ballot[] = []
    for (const id of ids) {
      const name = MEMBERS.find(m => m.id === id)!.name
      let result: ballot.Ballot = { name, reason: '' }
      // 被切后台打断的票，回到前台后重投，最多 2 次
      for (let n = 0; n < 3 && !gone(); n++) {
        const before = hides
        emit({ type: 'notice', text: `${name}正在投票…（${ballots.length + 1}/${ids.length}）` })
        try {
          const text = await reply(id, history, () => {}, t => emit({ type: 'notice', text: t }), ballot.ask(question, options), 'turn')
          result = ballot.read(name, text, options)
        } catch (e) { result = { name, reason: (e as Error).message.slice(0, 60) } }
        if (result.pick !== undefined || hides === before) break
        while (document.hidden && !gone()) await new Promise(r => setTimeout(r, 500))
      }
      if (gone()) throw new Error('投票已取消')
      ballots.push(result)
    }
    if (!ballots.some(b => b.pick !== undefined)) throw new Error(`没有收到有效投票：${ballots[0]?.reason ?? ''}`)
    const text = ballot.format(question, options, ballots)
    await db.add('vote', text, [], session)
    chat.load(await db.messages(session))
    return { text, time: Date.now() }
  } finally { voting = undefined }
}

// 切到后台：先存草稿；群聊和工作模式暂停，回来后由用户点“继续”。正在说的这条不打断
function leave() {
  hides++
  void draft.flush()
  const who = work.active() ? 'work' : 'chat'
  if (paused[who]) return
  if (who === 'work') work.control('pause')
  else chat.control('pause')
  paused[who] = true
  emit({ type: 'status', paused: true, reason: '切到后台，已暂停，点“继续”接着进行' })
}
// 换了会话才重置调度器
async function sync() {
  await saves
  const state = await db.state()
  if (state.current !== loaded) { loaded = state.current; chat.load(state.messages) }
  return state
}

async function send(text: string, files: Parameters<Api['send']>[4]) {
  const { current: role } = await soloRoles()
  if (!role) throw new Error('还没有角色选择模型，请到设置页选择并保存')
  const who = 'ai:' + role, session = db.session()
  await db.add('user', text, files, session)
  emit({ type: 'user', id: nextId++, text, files })
  const history = await db.messages(session)
  const id = nextId++
  emit({ type: 'start', id, from: who })
  let answer = ''
  soloActive = true
  try {
    const show = (t: string) => emit({ type: 'delta', id, text: t })
    answer = await reply(who, history, busy() ? show : draft.track(session, who, show), t => emit({ type: 'notice', text: t }))
    if (answer) emit({ type: 'link', ok: true, detail: '' })
  } catch (e) {
    emit({ type: 'link', ok: false, detail: (e as Error).message.slice(0, 120) })
    throw e
  } finally {
    soloActive = false
    emit({ type: 'end', id, text: answer })
    if (answer) await db.add(who, answer, [], session)
    await draft.drop()
  }
}

// 可选的回答角色：启用中且已选模型
async function soloRoles() {
  const { models, solo } = await load()
  const list = MEMBERS.filter(m => m.enabled && !m.deleted && models[m.id])
  return { current: list.some(m => m.id === solo) ? solo! : list[0]?.id ?? '', options: list.map(m => ({ value: m.id, label: m.name })) }
}

// 导入前停掉所有正在进行的生成
const halt = async () => { cancelVote(); chat.control('clear'); work.reset(); loaded = ''; await stopAndWait(); await saves }
const backupNow = () => autoBackup(driver).catch(e => emit({ type: 'notice', text: `自动备份失败：${(e as Error).message}` }))

const api: Api = {
  get: () => run(getSettings),
  save: (s, key) => run(() => saveSettings(s, key)),
  saveCustom: (c, key) => run(() => saveCustom(c, key)),
  deleteCustom: id => run(() => deleteCustom(id)),
  listModels: () => run(listModels),
  test: () => run(() => testModels(p => testListeners.forEach(f => f(p)))),
  onTestProgress: cb => { testListeners.add(cb); return () => { testListeners.delete(cb) } },
  soloModels: pick => run(async () => {
    if (pick !== undefined) await setSolo(pick)
    return soloRoles()
  }),
  linkCheck: normal => run(async () => {
    const { models } = await load()
    const id = normal ? (await soloRoles()).current : MEMBERS.find(m => m.enabled && !m.deleted && models[m.id])?.id
    return linkCheck(id ? models[id] : undefined)
  }),
  store: (action, value) => run(() => locked(async () => {
    const v = value as any
    // 离开当前会话前停掉正在生成的回复
    // 清掉调度器，避免旧会话的发言或汇报落到新会话里
    const leaving = action === 'new' || action === 'undo' || action === 'open' && v !== db.session() || action === 'remove' && v.includes(db.session())
    if (leaving) { cancelVote(); chat.control('clear'); work.reset(); loaded = ''; await stopAndWait() }
    await saves
    if (action === 'new') await db.create()
    else if (action === 'open') await db.open(v)
    else if (action === 'rename') await db.rename(v.id, String(v.name))
    else if (action === 'remove') await db.remove(v)
    else if (action === 'undo') await db.undo()
    else if (action === 'toggle') await db.toggle(v)
    else if (action === 'member') await db.saveMember(value as Member)
    return sync()
  })),
  send: (text, minutes, storm, host, files) => run(async () => {
    notVoting()
    if (host === 'normal') {
      if (soloActive) throw new Error('上一条回复还没结束')
      if (chat.storming()) throw new Error('讨论进行中，结束后再用常规模式')
      if (work.active()) work.control('interrupt')
      chat.control('interrupt')
      work.reset()
      await stopAndWait()
      return void await track(send(text, files))
    }
    await stopJob()
    if (host === 'work') { chat.control('pause'); return void await work.send(text, files) }
    work.reset()
    const style = host === 'toxic' || host === 'praise' ? host : undefined
    chat.send(text, minutes, !!storm, host && !style ? host : undefined, files, style)
  }),
  regen: (from, old, style, later = 0) => run(async () => {
    notVoting()
    idle()
    chat.control('pause')
    if (busy()) await stopAndWait()
    await saves
    const target = await db.find(from, old, later)
    if (!target) throw new Error('找不到这条消息')
    const before: Parameters<typeof reply>[1] = target.before
    if (style && before.length) before[before.length - 1].style = style
    redoing = true
    const job = reply(from, before, () => {}, t => emit({ type: 'notice', text: t }), '请重新回答，换个角度，不要和上次重复。')
    const text = await track(job).finally(() => { redoing = false })
    if (!text) throw new Error('没有生成内容')
    if (text.endsWith(CUT)) throw new Error('重新生成中断了，已保留原来的回答')
    await db.update(target.id, text)
    await db.dropSummary()
    chat.replace(from, old, text, later)
    return text
  }),
  fork: (from, text, later) => run(() => locked(async () => { notVoting(); idle(); chat.control('interrupt'); await stopAndWait(); await saves; await db.fork(from, text, later); await sync() })),
  autoTitle: id => run(() => locked(() => db.autoTitle(id))),
  search: q => run(() => db.search(q)),
  onChat: cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
  theme: () => ok(undefined),
  typing: v => run(async () => chat.setTyping(!!v)),
  control: cmd => run(async () => {
    if (voting) {
      if (cmd === 'resume') return
      if (cmd === 'interrupt') return cancelVote()
      if (cmd === 'clear') cancelVote()
    }
    if (cmd === 'clear') return locked(async () => { chat.control('clear'); work.reset(); await stopAndWait(); await saves; await db.clear() })
    // 常规模式的中断只停当前回复
    if (cmd === 'interrupt' && soloActive) return void stopChat()
    if (work.active()) return work.control(cmd)
    chat.control(cmd)
  }),
  summary: () => run(async () => (await db.summary(db.session()))?.text ?? ''),
  summaryConfig: v => run(() => summaryConfig(v)),
  maskConfig: v => run(async () => {
    if (v) await writeJson('mask', { on: !!v.on, words: [...new Set(v.words.map(w => w.trim()).filter(w => w.length > 1))] })
    return maskSettings()
  }),
  autoBackup: every => run(async () => {
    if (every) {
      await writeJson('autoBackup', every === 'day' || every === 'week' ? every : 'off')
      await autoBackup(driver)
    }
    return { every: await readJson('autoBackup', 'off'), list: await listBackups() }
  }),
  exportData: (password, ui) => run(() => exportData(driver, password, ui)),
  importData: (password, name) => run(async () => {
    // 选文件要在任何 await 之前，否则 iOS 不弹出选择框
    const data = await readBackup(await (name ? readStored(name) : pickFile()))
    const replace = await askMode()
    if (replace === undefined) return
    await blocking(() => locked(() => applyBackup(driver, data, password, replace, halt)))
    return { ui: data.ui, replace }
  }),
  prices: next => run(() => priceConfig(next)),
  usage: limit => run(() => usage(limit)),
  ledger: () => run(readLedger),
  reset: kind => run(() => reset(kind)),
  addOllama: no, vote: (q, options) => run(() => vote(q, options)), saveFile: (path, body) => run(() => saveOne(path, body)),
  showReport: () => run(shareReport)
}

export async function installMobileApi() {
  driver = await openDriver()
  db = await openDb(driver, await initialMembers())
  await openUsage(driver)
  await recover(db).catch(() => {})
  hooks.notice = text => emit({ type: 'notice', text })
  chatHooks.recap = async (history, ref, signal) => redoing ? undefined : recap(db, history, ref, signal, hooks.notice)
  window.api = api
  // 自动备份只在打开和回到前台时检查
  setTimeout(backupNow, 3_000)
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); else void backupNow() })
}
