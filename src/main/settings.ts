import { randomUUID } from 'node:crypto'
import { app, safeStorage } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { MEMBERS, type Custom, type Settings, type SettingsView } from '../shared/types'

type Stored = Settings & { prices?: Record<string, number>; summary?: { on: boolean; limit: number; model: string }; auto?: 'off' | 'day' | 'week'; mask?: { on: boolean; words: string[] }; key?: string; custom: (Custom & { key: string })[] }
const file = () => join(app.getPath('userData'), 'settings.json')

export async function load(): Promise<Stored> {
  const def: Stored = { custom: [], baseUrl: '', models: { health: '', spicy: '', saver: '' } }
  try {
    return { ...def, ...JSON.parse(await readFile(file(), 'utf8')) }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return def
    throw new Error('设置文件读取失败')
  }
}

const view = ({ key, custom, ...s }: Stored): SettingsView =>
  ({ ...s, hasKey: !!key, custom: custom.map(({ key: _, ...c }) => c) })
export const store = async (next: Stored) => {
  await writeFile(file(), JSON.stringify(next, null, 2), 'utf8')
  return view(next)
}
export function encrypt(key: string) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('系统加密不可用，密钥未保存')
  return safeStorage.encryptString(key).toString('base64')
}
export const decrypt = (key: string) => safeStorage.decryptString(Buffer.from(key, 'base64'))
export const getSettings = async () => view(await load())

export const isLocal = (url: string) => { try { return ['localhost', '127.0.0.1'].includes(new URL(url).hostname) } catch { return false } }

export function checkUrl(raw: string): string {
  const u = new URL(raw.trim())
  const local = isLocal(u.href)
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:'))
    throw new Error('接口地址必须以 https:// 开头')
  return u.href.replace(/\/+$/, '')
}

export async function saveSettings(input: Settings, apiKey?: string) {
  const old = await load()
  const raw = String(input.baseUrl).trim()
  const baseUrl = raw ? checkUrl(raw) : ''
  const models = { ...old.models }
  for (const m of MEMBERS) models[m.id] = String(input.models?.[m.id] ?? '').trim()

  const backups: Record<string, string> = { ...(old as Stored).backups, ...input.backups }
  let key = old.key
  const fresh = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (fresh && !baseUrl) throw new Error('请先填写接口地址')
  if (fresh) {
    key = encrypt(fresh)
  } else if (baseUrl !== old.baseUrl && key) {
    throw new Error('修改了接口地址，请重新输入密钥')
  }
  return store({ ...old, baseUrl, models, backups, key })
}

export async function saveCustom(input: Custom, apiKey: string) {
  const s = await load()
  const old = s.custom.find(c => c.id === input.id)
  const name = String(input.name).trim(), model = String(input.model).trim()
  if (!name || !model) throw new Error('请填写自定义名称和模型名')
  if (s.custom.some(c => c.name === name && c !== old)) throw new Error('这个名称已经用过了')
  const baseUrl = checkUrl(String(input.baseUrl))
  const fresh = String(apiKey ?? '').trim()
  if (!fresh && !isLocal(baseUrl) && (!old || old.baseUrl !== baseUrl)) throw new Error('请输入密钥')
  const item = { id: old?.id ?? randomUUID(), name, model, baseUrl, key: fresh ? encrypt(fresh) : old?.baseUrl === baseUrl ? old.key : '' }
  return store({ ...s, custom: old ? s.custom.map(c => c === old ? item : c) : [...s.custom, item] })
}

export async function deleteCustom(id: string) {
  const s = await load()
  const models = { ...s.models }
  for (const m of MEMBERS) if (models[m.id] === 'custom:' + id) models[m.id] = ''
  const backups = { ...s.backups }
  for (const k of Object.keys(backups)) if (backups[k] === 'custom:' + id) backups[k] = ''
  const summary = s.summary?.model === 'custom:' + id ? { ...s.summary, model: '' } : s.summary
  return store({ ...s, models, backups, summary, custom: s.custom.filter(c => c.id !== id) })
}

export async function credentials() {
  const s = await load()
  if (!s.baseUrl) throw new Error('还没有填写接口地址，请到设置页填写')
  if (!s.key) throw new Error('还没有保存密钥')
  return { ...s, apiKey: decrypt(s.key) }
}

// 把成员选的模型换成实际的接口地址、密钥和模型名
export async function resolve(ref: string) {
  if (!ref.startsWith('custom:')) {
    const { baseUrl, apiKey } = await credentials()
    return { baseUrl, apiKey, model: ref, label: ref }
  }
  const c = (await load()).custom.find(x => 'custom:' + x.id === ref)
  if (!c) throw new Error('选择的自定义模型已删除，请重新选择')
  if (!c.key && !isLocal(c.baseUrl)) throw new Error('这个模型还没有密钥，请到设置页填写')
  return { baseUrl: c.baseUrl, apiKey: c.key ? decrypt(c.key) : '', model: c.model, label: `${c.name}（${c.model}）` }
}

// 读取本机 Ollama 的模型列表，把还没有的加进自定义模型
export async function addOllama() {
  let names: string[]
  try {
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(5_000) })
    if (!res.ok) throw new Error()
    names = ((await res.json() as any).models ?? []).map((m: any) => String(m.name))
  } catch { throw new Error('没有检测到本机 Ollama，请确认它正在运行') }
  const s = await load(), baseUrl = 'http://127.0.0.1:11434/v1'
  const added = names.filter(n => !/embed/i.test(n) && !s.custom.some(c => c.model === n && c.baseUrl === baseUrl))
    .map(n => ({ id: randomUUID(), name: s.custom.some(c => c.name === `Ollama ${n}`) ? `Ollama ${n}（本机）` : `Ollama ${n}`, model: n, baseUrl, key: '' }))
  return { ...await store({ ...s, custom: [...s.custom, ...added] }), added: added.length, total: names.length }
}