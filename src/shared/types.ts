export type MemberId = string
export interface Member { id: MemberId; name: string; color: string; persona: string; enabled: boolean; avatar?: number; deleted?: boolean }
// 成员列表由数据库载入，主进程和界面层各自原地更新
export const MEMBERS: Member[] = []
export interface Attachment { kind: 'image' | 'text'; name: string; data: string }
export type Style = 'toxic' | 'praise'
export interface State {
  members: Member[]
  sessions: { id: string; name: string; members: MemberId[] ; time: number}[]
  current: string
  messages: { from: string; text: string; time: number; files?: Attachment[] }[]
}

export interface Settings { solo?: string; mask?: { on: boolean; words: string[] }; baseUrl: string; models: Record<MemberId, string>; backups?: Record<MemberId, string> }
export interface Custom { id: string; name: string; baseUrl: string; model: string }
export interface SettingsView extends Settings { hasKey: boolean; custom: Custom[] }
export type Result<T> = { ok: true; data: T } | { ok: false; error: string }

export interface TestProgress { percent: number; line: string }

export interface StepView { name: string; owner: string; status: '待做' | '进行中' | '返工' | '完成' }
// 常规模式的回复记为 ai:角色id（沿用角色的名字、头像和模型，不带人设）；早期版本记为 ai
export const isSolo = (from: string) => from === 'ai' || from.startsWith('ai:')
export const memberOf = (from: string) => MEMBERS.find(m => m.id === from.replace(/^ai:/, ''))
export const speakerName = (from: string) => from === 'ai' ? 'AI 助手' : memberOf(from)?.name ?? '用户'
export interface ChatMessage { from: MemberId | 'user'; text: string; files?: Attachment[]; mustSee?: boolean; style?: Style }

export type ChatEvent =
  | { type: 'user'; id: number; text: string; files?: Attachment[] }
  | { type: 'start'; id: number; from: MemberId }
  | { type: 'delta' | 'end'; id: number; text: string }
  | { type: 'storm'; start: number; end: number; done?: boolean }
  | { type: 'work'; elapsed: number; running: boolean; done: number; total: number; steps?: StepView[] }
  | { type: 'notice'; text: string }
  | { type: 'link'; ok: boolean; detail: string }
  | { type: 'status'; paused: boolean; reason: string; auth?: boolean; file?: boolean }

// AI 连接状态：未配置 / 正常 / 失败 / 已配置但接口无法预检
export interface Link { state: 'none' | 'ok' | 'fail' | 'ready'; detail: string }

export interface PriceRow { model: string; used: string; price: number | null; base: number | null }

export interface Api {
  prices(next?: Record<string, number | null>): Promise<Result<PriceRow[]>>
  linkCheck(normal: boolean): Promise<Result<Link>>
  store(action: string, value?: unknown): Promise<Result<State>>
  saveCustom(c: Custom, apiKey: string): Promise<Result<SettingsView>>
  deleteCustom(id: string): Promise<Result<SettingsView>>
  send(text: string, minutes: number, storm?: boolean, host?: string, files?: Attachment[]): Promise<Result<unknown>>
  regen(from: MemberId, text: string, style?: Style, later?: number): Promise<Result<string>>
  summaryConfig(v?: { on: boolean; limit: number; model: string }): Promise<Result<{ on: boolean; limit: number; model: string }>>
  summary(): Promise<Result<string>>
  search(q: string): Promise<Result<{ session: string; name: string; sender: string; text: string; pos: number }[]>>
  autoBackup(every?: string): Promise<Result<{ every: string; list: string[] }>>
  theme(dark: boolean, dim?: boolean): Promise<Result<unknown>>
  exportData(password: string, ui: string): Promise<Result<string>>
  importData(password: string, name?: string): Promise<Result<{ ui: string; replace: boolean } | undefined>>
  addOllama(): Promise<Result<SettingsView & { added: number; total: number }>>
  maskConfig(v?: { on: boolean; words: string[] }): Promise<Result<{ on: boolean; words: string[] }>>
  vote(question: string, options: string[]): Promise<Result<{ text: string; time: number }>>
  soloModels(pick?: string): Promise<Result<{ current: string; options: { value: string; label: string }[] }>>
  autoTitle(id: string): Promise<Result<boolean>>
  ledger(): Promise<Result<{ days: Record<string, { tokens: number; cost: number }>; total: { tokens: number; cost: number; count: number; since: string } }>>
  reset(kind: 'today' | 'bill' | 'prices' | 'total'): Promise<Result<boolean>>
  usage(limit?: number): Promise<Result<{ limit: number; total: number; used: Record<string, { tokens: number; estimated: boolean }>; cost: number; unpriced: number }>>
  fork(from: MemberId, text: string, later: number): Promise<Result<unknown>>
  saveFile(path: string, body: string): Promise<Result<string>>
  showReport(): Promise<Result<unknown>>
  control(cmd: 'pause' | 'resume' | 'interrupt' | 'clear' | 'finish'): Promise<Result<unknown>>
  typing(value: boolean): Promise<Result<unknown>>
  onChat(cb: (e: ChatEvent) => void): () => void
  onTestProgress(cb: (p: TestProgress) => void): () => void
  get(): Promise<Result<SettingsView>>
  save(s: Settings, apiKey?: string): Promise<Result<SettingsView>>
  listModels(): Promise<Result<string[]>>
  test(): Promise<Result<string[]>>
}
