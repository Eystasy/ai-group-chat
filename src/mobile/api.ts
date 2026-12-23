// 手机版 window.api。设置、密钥、角色、模型列表、连接测试已是真实功能；
// 聊天回复仍是模拟的，会话和消息不保存
import { MEMBERS, type Api, type ChatEvent, type Member, type Result, type State, type TestProgress } from '../shared/types'
import { deleteCustom, getSettings, load, saveCustom, saveSettings, setSolo } from './settings'
import { linkCheck, listModels, testModels } from './llm'
import { loadMembers, saveMember } from './members'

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
const started = Date.now()

function state(): State {
  const members = [...MEMBERS]
  const ids = members.filter(m => m.enabled && !m.deleted).map(m => m.id).slice(0, 6)
  return { members, sessions: [{ id: 'demo', name: '预览会话', members: ids, time: started }], current: 'demo', messages: [] }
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
    return state()
  }),
  // 假的流式回复，下一步接入真实模型
  send: async text => {
    emit({ type: 'user', id: nextId++, text })
    const id = nextId++
    const reply = `**预览回复**：收到“${text}”。\n\n聊天功能还没有接入模型，这是模拟回复。`
    emit({ type: 'start', id, from: 'ai' })
    for (let i = 0; i < reply.length; i += 3) {
      await new Promise(r => setTimeout(r, 60))
      emit({ type: 'delta', id, text: reply.slice(i, i + 3) })
    }
    emit({ type: 'end', id, text: reply })
    return { ok: true, data: undefined }
  },
  onChat: cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
  theme: () => ok(undefined),
  typing: () => ok(undefined),
  control: () => ok(undefined),
  autoTitle: () => ok(false),
  search: () => ok([]),
  summary: () => ok(''),
  summaryConfig: () => ok({ on: false, limit: 40, model: '' }),
  maskConfig: () => ok({ on: false, words: [] }),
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
