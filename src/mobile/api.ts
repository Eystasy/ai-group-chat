// 手机版 window.api。设置、连接测试和常规模式聊天是真实功能；
// 会话、消息、角色存 SQLite
import { MEMBERS, type Api, type ChatEvent, type Member, type Result, type TestProgress } from '../shared/types'
import { deleteCustom, getSettings, load, saveCustom, saveSettings, setSolo } from './settings'
import { linkCheck, listModels, testModels } from './llm'
import { initialMembers } from './members'
import { openDb } from './db'
import { openDriver } from './driver'
import { busy, maskSettings, reply, stopChat } from './chat'
import { writeJson } from './settings'

const listeners = new Set<(event: ChatEvent) => void>()
const testListeners = new Set<(p: TestProgress) => void>()
const emit = (event: ChatEvent) => listeners.forEach(f => f(event))
const ok = async <T>(data: T): Promise<Result<T>> => ({ ok: true, data })
const no = async (): Promise<Result<never>> => ({ ok: false, error: '手机版暂不支持此功能' })
const run = async <T>(work: () => Promise<T>): Promise<Result<T>> => {
  try { return { ok: true, data: await work() } }
  catch (e) { return { ok: false, error: (e as Error).message } }
}
let nextId = 1000
let db: Awaited<ReturnType<typeof openDb>>
// 正在生成的回复；清空和删除前要等它收尾
let running: Promise<unknown> = Promise.resolve()
const stopAndWait = async () => { stopChat(); await running.catch(() => {}) }
// 会话操作逐个执行，避免交错
let queue: Promise<unknown> = Promise.resolve()
const locked = <T>(work: () => Promise<T>) => {
  const next = queue.then(work, work)
  queue = next.catch(() => {})
  return next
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
  try {
    answer = await reply(role, history, t => emit({ type: 'delta', id, text: t }), t => emit({ type: 'notice', text: t }))
    if (answer) emit({ type: 'link', ok: true, detail: '' })
  } catch (e) {
    emit({ type: 'link', ok: false, detail: (e as Error).message.slice(0, 120) })
    throw e
  } finally {
    emit({ type: 'end', id, text: answer })
    if (answer) await db.add(who, answer, [], session)
  }
}

// 可选的回答角色：启用中且已选模型
async function soloRoles() {
  const { models, solo } = await load()
  const list = MEMBERS.filter(m => m.enabled && !m.deleted && models[m.id])
  return { current: list.some(m => m.id === solo) ? solo! : list[0]?.id ?? '', options: list.map(m => ({ value: m.id, label: m.name })) }
}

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
    if (action === 'new' || action === 'open' && v !== db.session() || action === 'remove') await stopAndWait()
    if (action === 'new') await db.create()
    else if (action === 'open') await db.open(v)
    else if (action === 'rename') await db.rename(v.id, String(v.name))
    else if (action === 'remove') await db.remove(v)
    else if (action === 'undo') await db.undo()
    else if (action === 'toggle') await db.toggle(v)
    else if (action === 'member') await db.saveMember(value as Member)
    return db.state()
  })),
  send: (text, _minutes, _storm, host, files) => run(async () => {
    if (host !== 'normal') throw new Error('手机版目前只支持常规模式，请在顶部切换')
    if (busy()) throw new Error('上一条回复还没结束')
    const job = send(text, files)
    running = job
    await job
  }),
  regen: (from, old, _style, later = 0) => run(async () => {
    if (busy()) throw new Error('上一条回复还没结束')
    const target = await db.find(from, old, later)
    if (!target) throw new Error('找不到这条消息')
    const job = reply(from.replace(/^ai:/, ''), target.before, () => {}, t => emit({ type: 'notice', text: t }), '请重新回答，换个角度，不要和上次重复。')
    running = job
    const text = await job
    if (!text) throw new Error('没有生成内容')
    await db.update(target.id, text)
    return text
  }),
  fork: (from, text, later) => run(() => locked(async () => { await stopAndWait(); await db.fork(from, text, later) })),
  autoTitle: id => run(() => locked(() => db.autoTitle(id))),
  search: q => run(() => db.search(q)),
  onChat: cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
  theme: () => ok(undefined),
  typing: () => ok(undefined),
  control: cmd => run(async () => {
    if (cmd === 'interrupt') stopChat()
    if (cmd === 'clear') await locked(async () => { await stopAndWait(); await db.clear() })
  }),
  summary: () => ok(''),
  summaryConfig: () => ok({ on: false, limit: 40, model: '' }),
  maskConfig: v => run(async () => {
    if (v) await writeJson('mask', { on: !!v.on, words: [...new Set(v.words.map(w => w.trim()).filter(w => w.length > 1))] })
    return maskSettings()
  }),
  autoBackup: () => ok({ every: 'off', list: [] }),
  prices: () => ok([]),
  usage: () => ok({ limit: 0, total: 0, used: {}, cost: 0, unpriced: 0 }),
  ledger: () => ok({ days: {}, total: { tokens: 0, cost: 0, count: 0, since: '' } }),
  addOllama: no, vote: no, reset: no, exportData: no, importData: no, saveFile: no, showReport: no
}

export async function installMobileApi() {
  db = await openDb(await openDriver(), await initialMembers())
  window.api = api
}
