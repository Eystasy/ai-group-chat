// 临时 Mock：只用来验证界面能在 iPhone 上运行，数据不保存，也不连接模型
import { MEMBERS, type Api, type ChatEvent, type Member, type Result, type SettingsView, type State } from '../shared/types'

const members: Member[] = [
  { id: 'a', name: '测试角色甲', color: '#4f7cff', persona: '', enabled: true, avatar: 0 },
  { id: 'b', name: '测试角色乙', color: '#22a06b', persona: '', enabled: true, avatar: 1 }
]
const state: State = {
  members,
  sessions: [{ id: 'demo', name: '预览会话', members: ['a', 'b'], time: Date.now() }],
  current: 'demo',
  messages: []
}
const settings: SettingsView = { baseUrl: '', models: {}, hasKey: false, custom: [] }

const listeners = new Set<(event: ChatEvent) => void>()
const emit = (event: ChatEvent) => listeners.forEach(f => f(event))
const ok = async <T>(data: T): Promise<Result<T>> => ({ ok: true, data })
const no = async (): Promise<Result<never>> => ({ ok: false, error: '预览模式暂不支持此功能' })
let nextId = 1000

const api: Api = {
  store: () => ok(state),
  // 假的流式回复，用来检查气泡、滚动和键盘
  send: async text => {
    emit({ type: 'user', id: nextId++, text })
    const id = nextId++
    const reply = `**预览回复**：收到“${text}”。\n\n- 这是模拟的流式输出\n- 尚未连接模型`
    emit({ type: 'start', id, from: 'ai' })
    for (let i = 0; i < reply.length; i += 3) {
      await new Promise(r => setTimeout(r, 60))
      emit({ type: 'delta', id, text: reply.slice(i, i + 3) })
    }
    emit({ type: 'end', id, text: reply })
    return { ok: true, data: undefined }
  },
  onChat: cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
  onTestProgress: () => () => {},
  theme: () => ok(undefined),
  typing: () => ok(undefined),
  control: () => ok(undefined),
  autoTitle: () => ok(false),
  linkCheck: () => ok({ state: 'none' as const, detail: '预览模式' }),
  soloModels: () => ok({ current: 'mock', options: [{ value: 'mock', label: '模拟回复' }] }),
  get: () => ok(settings),
  search: () => ok([]),
  summary: () => ok(''),
  summaryConfig: () => ok({ on: false, limit: 40, model: '' }),
  maskConfig: () => ok({ on: false, words: [] }),
  autoBackup: () => ok({ every: 'off', list: [] }),
  prices: () => ok([]),
  usage: () => ok({ limit: 0, total: 0, used: {}, cost: 0, unpriced: 0 }),
  ledger: () => ok({ days: {}, total: { tokens: 0, cost: 0, count: 0, since: '' } }),
  save: no, saveCustom: no, deleteCustom: no, listModels: no, test: no, addOllama: no,
  regen: no, vote: no, fork: no, reset: no, exportData: no, importData: no, saveFile: no, showReport: no
}

export async function installMobileApi() {
  MEMBERS.splice(0, MEMBERS.length, ...members)
  window.api = api
}
