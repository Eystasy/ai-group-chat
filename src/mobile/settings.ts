// 手机版设置：普通项存 Preferences，密钥只存钥匙串。规则与桌面版 main/settings.ts 一致
import { Preferences } from '@capacitor/preferences'
import { MEMBERS, type Custom, type Settings, type SettingsView } from '../shared/types'
import { getSecret, removeSecret, setSecret } from './keychain'

type Stored = Settings & { custom: Custom[] }
const MAIN = 'api.main'
const secretOf = (id: string) => 'api.custom.' + id

export async function readJson<T>(key: string, fallback: T): Promise<T> {
  const { value } = await Preferences.get({ key })
  return value ? JSON.parse(value) as T : fallback
}
export const writeJson = (key: string, value: unknown) => Preferences.set({ key, value: JSON.stringify(value) })

export const load = () => readJson<Stored>('settings', { baseUrl: '', models: {}, custom: [] })

async function view(s: Stored): Promise<SettingsView> {
  return { ...s, hasKey: !!await getSecret(MAIN) }
}
async function store(s: Stored) {
  await writeJson('settings', s)
  return view(s)
}
export const getSettings = async () => view(await load())

function checkUrl(raw: string): string {
  let u: URL
  try { u = new URL(raw.trim()) } catch { throw new Error('接口地址格式不对') }
  if (u.protocol !== 'https:') throw new Error('接口地址必须以 https:// 开头')
  return u.href.replace(/\/+$/, '')
}

export async function saveSettings(input: Settings, apiKey?: string) {
  const old = await load()
  const raw = String(input.baseUrl).trim()
  const baseUrl = raw ? checkUrl(raw) : ''
  const models = { ...old.models }
  for (const m of MEMBERS) models[m.id] = String(input.models?.[m.id] ?? '').trim()
  const backups = { ...old.backups, ...input.backups }
  const fresh = apiKey?.trim() ?? ''
  if (fresh) {
    if (!baseUrl) throw new Error('请先填写接口地址')
    await setSecret(MAIN, fresh)
  } else if (baseUrl !== old.baseUrl && await getSecret(MAIN)) {
    throw new Error('修改了接口地址，请重新输入密钥')
  }
  return store({ ...old, baseUrl, models, backups })
}

export async function saveCustom(input: Custom, apiKey: string) {
  const s = await load()
  const old = s.custom.find(c => c.id === input.id)
  const name = String(input.name).trim(), model = String(input.model).trim()
  if (!name || !model) throw new Error('请填写自定义名称和模型名')
  if (s.custom.some(c => c.name === name && c !== old)) throw new Error('这个名称已经用过了')
  const baseUrl = checkUrl(String(input.baseUrl))
  const fresh = String(apiKey ?? '').trim()
  if (!fresh && (!old || old.baseUrl !== baseUrl)) throw new Error('请输入密钥')
  const item: Custom = { id: old?.id ?? crypto.randomUUID(), name, model, baseUrl }
  if (fresh) await setSecret(secretOf(item.id), fresh)
  return store({ ...s, custom: old ? s.custom.map(c => c === old ? item : c) : [...s.custom, item] })
}

export async function deleteCustom(id: string) {
  const s = await load()
  const ref = 'custom:' + id
  const clean = (r: Record<string, string> = {}) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === ref ? '' : v]))
  await removeSecret(secretOf(id))
  // 摘要指定的模型被删掉时改回跟随发言成员
  const { summary } = s as { summary?: { model: string } }
  const extra = summary?.model === ref ? { summary: { ...summary, model: '' } } : {}
  return store({ ...s, ...extra, models: clean(s.models), backups: clean(s.backups), custom: s.custom.filter(c => c.id !== id) })
}

export async function setSolo(solo: string) {
  await store({ ...await load(), solo })
}

// 把成员选的模型换成实际的接口地址、密钥和模型名
export async function resolve(ref: string) {
  const s = await load()
  if (!ref.startsWith('custom:')) {
    if (!s.baseUrl) throw new Error('还没有填写接口地址，请到设置页填写')
    const apiKey = await getSecret(MAIN)
    if (!apiKey) throw new Error('还没有保存密钥')
    return { baseUrl: s.baseUrl, apiKey, model: ref, label: ref }
  }
  const c = s.custom.find(x => 'custom:' + x.id === ref)
  if (!c) throw new Error('选择的自定义模型已删除，请重新选择')
  const apiKey = await getSecret(secretOf(c.id))
  if (!apiKey) throw new Error('这个模型还没有密钥，请到设置页填写')
  return { baseUrl: c.baseUrl, apiKey, model: c.model, label: `${c.name}（${c.model}）` }
}
