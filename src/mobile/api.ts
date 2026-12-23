// 手机版 window.api。设置、连接测试和常规模式聊天是真实功能；
// 会话和消息只在内存里，关闭 App 就清空
import { MEMBERS, type Api, type ChatEvent, type Member, type Result, type State, type TestProgress } from '../shared/types'
import { deleteCustom, getSettings, load, saveCustom, saveSettings, setSolo } from './settings'
import { linkCheck, listModels, testModels } from './llm'
import { loadMembers, saveMember } from './members'
import { busy, maskSettings, reply, stopChat, type Message } from './chat'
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
let history: Message[] = []
let session = 'demo', started = Date.now()

function state(): State {
  const members = [...MEMBERS]
  const ids = members.filter(m => m.enabled && !m.deleted).map(m => m.id).slice(0, 6)
  return { members, sessions: [{ id: session, name: '临时会话', members: ids, time: started }], current: session, messages: [...history] }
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
  store: (action, value) => run(async () => {
    if (action === 'member') await saveMember(value as Member)
    if (action === 'new') { stopChat(); history = []; started = Date.now(); session = 'demo-' + started }
    return state()
  }),
  send: (text, _minutes, _storm, host, files) => run(async () => {
    if (host !== 'normal') throw new Error('手机版目前只支持常规模式，请在顶部切换')
    if (busy()) throw new Error('上一条回复还没结束')
    const { current: role } = await soloRoles()
    if (!role) throw new Error('还没有角色选择模型，请到设置页选择并保存')
    const who = 'ai:' + role, list = history
    list.push({ from: 'user', text, files, time: Date.now() })
    emit({ type: 'user', id: nextId++, text, files })
    const id = nextId++
    emit({ type: 'start', id, from: who })
    let answer = ''
    try {
      answer = await reply(role, [...list], t => emit({ type: 'delta', id, text: t }), t => emit({ type: 'notice', text: t }))
      if (answer) emit({ type: 'link', ok: true, detail: '' })
    } catch (e) {
      emit({ type: 'link', ok: false, detail: (e as Error).message.slice(0, 120) })
      throw e
    } finally {
      emit({ type: 'end', id, text: answer })
      if (answer) list.push({ from: who, text: answer, time: Date.now() })
    }
  }),
  onChat: cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
  theme: () => ok(undefined),
  typing: () => ok(undefined),
  control: cmd => run(async () => {
    if (cmd === 'interrupt' || cmd === 'clear') stopChat()
    if (cmd === 'clear') history = []
  }),
  autoTitle: () => ok(false),
  search: () => ok([]),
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
  addOllama: no, regen: no, vote: no, fork: no, reset: no, exportData: no, importData: no, saveFile: no, showReport: no
}

export async function installMobileApi() {
  await loadMembers()
  window.api = api
}
