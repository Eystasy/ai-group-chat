// 备份导入导出。文件格式、合并和覆盖规则与桌面版 main/backup.ts、main/merge.ts 一致，两边可以互相导入
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { scryptAsync } from '@noble/hashes/scrypt.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import type { Custom, Settings } from '../shared/types'
import type { Driver, Statement } from './driver'
import { getSecret, removeSecret, setSecret } from './keychain'
import { load, readJson, writeJson } from './settings'

type Stored = Settings & { custom: (Custom & { key?: string })[]; key?: string; prices?: Record<string, number>; noMain?: string }
type Row = Record<string, any>
export interface Backup { settings: Stored; ui: string; members: Row[]; sessions: Row[]; messages: Row[]; daily: Row[] }

const MAIN = 'api.main'
const secretOf = (id: string) => 'api.custom.' + id
const DIR = 'AI群聊/备份'
const stamp = () => new Date().toLocaleString('sv').replace(/\D/g, '')

async function sqlite() {
  const [{ default: init }, wasm] = await Promise.all([import('sql.js'), fetch(wasmUrl).then(r => r.arrayBuffer())])
  return (await init({ wasmBinary: wasm } as object)).Database
}

const toBase64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromBase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))

// 密钥加密：scrypt + AES-256-GCM，排列为 盐16 | IV12 | 校验16 | 密文，与桌面版相同
async function aes(password: string, salt: Uint8Array, use: 'encrypt' | 'decrypt') {
  const key = await scryptAsync(password, salt, { N: 16384, r: 8, p: 1, dkLen: 32 })
  return crypto.subtle.importKey('raw', new Uint8Array(key), 'AES-GCM', false, [use])
}
export async function seal(text: string, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(password, salt, 'encrypt'), new TextEncoder().encode(text)))
  return toBase64(new Uint8Array([...salt, ...iv, ...out.subarray(-16), ...out.subarray(0, -16)]))
}
export async function unseal(value: string, password: string) {
  const b = fromBase64(value)
  const data = new Uint8Array([...b.subarray(44), ...b.subarray(28, 44)])
  const key = await aes(password, b.slice(0, 16), 'decrypt')
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28) }, key, data)) }
  catch { throw new Error('密钥保护密码不对') }
}

async function exportSettings(password: string): Promise<Stored> {
  const { noMain: _, ...s } = await load() as Stored
  const key = async (id: string) => {
    const value = password ? await getSecret(id) : ''
    return value ? seal(value, password) : ''
  }
  const custom = []
  for (const c of s.custom) custom.push({ ...c, key: await key(secretOf(c.id)) })
  const out: Stored = { ...s, custom, key: await key(MAIN), prices: await readJson('prices', {}),
    mask: await readJson('mask', { on: true, words: [] }) }
  // 桌面版导入时要求主接口地址非空：没填时放一个占位地址并做标记
  if (!out.baseUrl) out.baseUrl = out.noMain = custom[0]?.baseUrl ?? 'https://api.openai.com/v1'
  return out
}

export async function buildBackup(d: Driver, password: string, ui: string): Promise<Uint8Array> {
  const settings = await exportSettings(password)
  const Database = await sqlite()
  const out = new Database()
  try {
    out.run(`CREATE TABLE members(id TEXT PRIMARY KEY, data TEXT);
      CREATE TABLE sessions(id TEXT PRIMARY KEY, name TEXT, members TEXT, created INTEGER);
      CREATE TABLE messages(id INTEGER PRIMARY KEY, session TEXT, sender TEXT, text TEXT, time INTEGER, files TEXT);
      CREATE TABLE summaries(session TEXT PRIMARY KEY, text TEXT, count INTEGER, mark TEXT);
      CREATE TABLE daily(day TEXT, model TEXT, tokens INTEGER, cost REAL, PRIMARY KEY(day, model));
      CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT)`)
    out.run('BEGIN')
    for (const r of await d.all('SELECT id,data FROM members ORDER BY rowid')) out.run('INSERT INTO members VALUES(?,?)', [r.id, r.data])
    for (const s of await d.all('SELECT id,name,members,created FROM sessions')) {
      out.run('INSERT INTO sessions VALUES(?,?,?,?)', [s.id, s.name, s.members, s.created])
      // 按会话分批读，带图片时单次传输不至于太大
      for (const m of await d.all('SELECT id,session,sender,text,time,files FROM messages WHERE session=? ORDER BY id', [s.id]))
        out.run('INSERT INTO messages VALUES(?,?,?,?,?,?)', [m.id, m.session, m.sender, m.text, m.time, m.files ?? '[]'])
    }
    for (const r of await d.all('SELECT day,model,tokens,cost FROM daily')) out.run('INSERT INTO daily VALUES(?,?,?,?)', [r.day, r.model, r.tokens, r.cost])
    out.run('INSERT INTO meta VALUES(?,?)', ['settings', JSON.stringify(settings)])
    out.run('INSERT INTO meta VALUES(?,?)', ['ui', ui])
    out.run('COMMIT')
    return out.export()
  } finally { out.close() }
}

export async function readBackup(bytes: Uint8Array): Promise<Backup> {
  const Database = await sqlite()
  let src: InstanceType<typeof Database> | undefined
  try {
    src = new Database(bytes)
    const rows = (sql: string) => {
      const st = src!.prepare(sql), out: Row[] = []
      while (st.step()) out.push(st.getAsObject())
      st.free()
      return out
    }
    const meta = rows('SELECT k,v FROM meta')
    const value = (k: string) => String(meta.find(x => x.k === k)?.v ?? '{}')
    const daily = rows("SELECT 1 FROM sqlite_master WHERE name='daily'").length ? rows('SELECT * FROM daily') : []
    return { settings: JSON.parse(value('settings')), ui: value('ui'), daily,
      members: rows('SELECT * FROM members'), sessions: rows('SELECT * FROM sessions'), messages: rows('SELECT * FROM messages') }
  } catch { throw new Error('这不是本软件导出的备份文件') }
  finally { src?.close() }
}

// 电脑上的本机 Ollama 地址原样保留，手机上用不了，但不能让整个导入失败
function checkUrl(raw: string) {
  let u: URL
  try { u = new URL(String(raw).trim()) } catch { throw new Error('备份里的接口地址格式不对') }
  const local = ['localhost', '127.0.0.1'].includes(u.hostname)
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error('备份里的接口地址必须以 https:// 开头')
  return u.href.replace(/\/+$/, '')
}

// 解开全部密钥。任何一步出错都发生在改动数据之前
async function decode(theirs: Stored, password: string) {
  const local = async (k?: string) => k && password ? unseal(k, password) : ''
  const empty = !theirs.baseUrl || theirs.noMain === theirs.baseUrl && !theirs.key
  const { noMain: _, ...rest } = theirs
  const custom = []
  for (const c of theirs.custom ?? []) custom.push({ ...c, baseUrl: checkUrl(c.baseUrl), key: await local(c.key) })
  return { ...rest, baseUrl: empty ? '' : checkUrl(theirs.baseUrl), key: await local(theirs.key), custom }
}

async function importRows(d: Driver, b: Backup, replace: boolean) {
  const list: Statement[] = []
  if (replace) for (const t of ['members', 'sessions', 'messages', 'daily', 'summaries']) list.push([`DELETE FROM ${t}`, []])
  const names = new Set(replace ? [] : (await d.all('SELECT data FROM members')).map(r => JSON.parse(r.data)).filter(m => !m.deleted).map(m => m.name))
  for (const r of b.members) {
    const m = JSON.parse(r.data)
    if (!m.deleted && names.has(m.name)) m.name += '（导入）'
    list.push(['INSERT OR IGNORE INTO members VALUES(?,?)', [r.id, JSON.stringify(m)]])
  }
  for (const s of b.sessions) list.push(['INSERT OR IGNORE INTO sessions VALUES(?,?,?,?)', [s.id, s.name, s.members, s.created]])
  const id = (m: Row) => JSON.stringify([m.session, m.time, m.sender, m.text])
  const seen = new Set(replace ? [] : (await d.all('SELECT session,time,sender,text FROM messages')).map(id))
  for (const m of b.messages) {
    if (seen.has(id(m))) continue
    seen.add(id(m))
    list.push(['INSERT INTO messages(session,sender,text,time,files) VALUES(?,?,?,?,?)', [m.session, m.sender, m.text, m.time, m.files ?? '[]']])
  }
  for (const r of b.daily) list.push(['INSERT OR IGNORE INTO daily VALUES(?,?,?,?)', [r.day, r.model, r.tokens, r.cost]])
  // 一个事务内完成，出错不改动
  await d.batch(list)
}

export async function applyBackup(d: Driver, b: Backup, password: string, replace: boolean, before: () => Promise<unknown>) {
  const incoming = await decode(b.settings, password)
  const mine = await load()
  const hasMain = !!await getSecret(MAIN)
  await before()
  if (replace) await store('导入前备份', 3, await buildBackup(d, '', '{}'))
  await importRows(d, b, replace)

  const { key: mainKey, custom: theirs, prices, mask, ...rest } = incoming
  if (replace) {
    // 备份里没有主接口时，保留本机的地址和密钥
    const baseUrl = rest.baseUrl || mine.baseUrl
    if (mainKey) await setSecret(MAIN, mainKey)
    for (const c of theirs) if (c.key) await setSecret(secretOf(c.id), c.key)
    await writeJson('settings', { ...rest, baseUrl, custom: theirs.map(({ key: _, ...c }) => c) })
    await writeJson('prices', prices ?? {})
    if (mask) await writeJson('mask', mask)
    // 本机密钥只在接口地址相同时沿用，避免发到别的地址
    if (!mainKey && baseUrl !== mine.baseUrl) await removeSecret(MAIN)
    for (const c of mine.custom) {
      const next = theirs.find(x => x.id === c.id)
      if (!next || !next.key && next.baseUrl !== c.baseUrl) await removeSecret(secretOf(c.id))
    }
    return
  }
  const models = { ...mine.models }
  for (const [k, m] of Object.entries(rest.models ?? {})) models[k] ||= m
  const backups = { ...mine.backups }
  for (const [k, m] of Object.entries(rest.backups ?? {})) backups[k] ||= m
  let baseUrl = mine.baseUrl
  if (!hasMain && mainKey) { baseUrl = rest.baseUrl; await setSecret(MAIN, mainKey) }
  else if (!baseUrl) baseUrl = rest.baseUrl
  for (const c of mine.custom) {
    const same = theirs.find(x => x.id === c.id && x.baseUrl === c.baseUrl)
    if (same?.key && !await getSecret(secretOf(c.id))) await setSecret(secretOf(c.id), same.key)
  }
  const extra: Custom[] = []
  for (const { key, ...c } of theirs) {
    if (mine.custom.some(x => x.id === c.id)) continue
    if (key) await setSecret(secretOf(c.id), key)
    extra.push(mine.custom.some(x => x.name === c.name) ? { ...c, name: c.name + '（导入）' } : c)
  }
  await writeJson('settings', { ...mine, baseUrl, models, backups, custom: [...mine.custom, ...extra] })
}

// ---- 本机保存的备份（自动备份、导入前备份），只在 App 里能看到，卸载即丢失 ----
async function files() {
  try { return (await Filesystem.readdir({ path: DIR, directory: Directory.Documents })).files.filter(f => /-\d+\.db$/.test(f.name)) }
  catch { return [] }
}
const time = (name: string) => name.match(/(\d+)\.db$/)![1]
export const listBackups = async () => (await files()).map(f => f.name).sort((a, b) => time(b).localeCompare(time(a)))

async function store(prefix: string, keep: number, bytes: Uint8Array) {
  await Filesystem.writeFile({ path: `${DIR}/${prefix}-${stamp()}.db`, data: toBase64(bytes), directory: Directory.Documents, recursive: true })
  const old = (await listBackups()).filter(n => n.startsWith(prefix + '-')).slice(keep)
  for (const name of old) await Filesystem.deleteFile({ path: `${DIR}/${name}`, directory: Directory.Documents })
}

export async function readStored(name: string) {
  // 只接受列表里的文件名
  if (!(await listBackups()).includes(name)) throw new Error('找不到这份备份')
  const { data } = await Filesystem.readFile({ path: `${DIR}/${name}`, directory: Directory.Documents })
  return fromBase64(data as string)
}

// 到期才备份，保留最近 5 份；不传密码，所以不含 API Key
let running: Promise<unknown> = Promise.resolve()
export function autoBackup(d: Driver) {
  const next = running.then(async () => {
    const every = await readJson('autoBackup', 'off')
    if (every === 'off') return
    const last = (await files()).filter(f => f.name.startsWith('自动备份-')).reduce((n, f) => Math.max(n, f.mtime), 0)
    if (Date.now() - last < (every === 'day' ? 1 : 7) * 86_400_000) return
    await store('自动备份', 5, await buildBackup(d, '', '{}'))
  })
  running = next.catch(() => {})
  return next
}

// ---- 界面 ----
export async function exportData(d: Driver, password: string, ui: string) {
  const name = `AI群聊备份-${stamp()}.db`
  await Filesystem.rmdir({ path: 'export', directory: Directory.Cache, recursive: true }).catch(() => {})
  const { uri } = await Filesystem.writeFile({ path: 'export/' + name, data: toBase64(await buildBackup(d, password, ui)), directory: Directory.Cache, recursive: true })
  try { await Share.share({ title: name, files: [uri] }) }
  catch (e) {
    if (/cancel/i.test((e as Error).message)) return '已取消导出'
    throw e
  }
  return `已导出：${name}${password ? '（含密钥）' : '（未填密码，不含密钥）'}`
}

// 必须在点击事件里直接调用。iOS 15 取消选择时没有任何回调，那次调用就停在这里
export function pickFile() {
  document.querySelector('input.m-pick')?.remove()
  const input = document.createElement('input')
  input.type = 'file'
  // 限定为普通文件，直接打开“文件”选择器，菜单里不出现拍照（工程没有相机权限）
  input.accept = 'application/octet-stream'
  input.className = 'm-pick'
  input.hidden = true
  document.body.append(input)
  return new Promise<Uint8Array>((resolve, reject) => {
    input.onchange = () => {
      const file = input.files?.[0]
      input.remove()
      if (file) file.arrayBuffer().then(b => resolve(new Uint8Array(b)), reject)
    }
    input.click()
  })
}

// 返回 true 覆盖，false 合并，undefined 取消
export function askMode() {
  const box = document.createElement('div')
  box.className = 'm-dialog'
  box.innerHTML = `<div role="dialog" aria-modal="true"><h2>怎么导入？</h2>
    <p>合并：保留现有内容，只添加缺少的记录和设置。</p>
    <p>覆盖：用备份替换现有的记录和设置。会先在本机备份聊天记录（不含密钥）；接口地址变了、备份里又没带密钥的接口，要重新填密钥。</p>
    <p>正在进行的讨论会停止。</p>
    <button class="primary">合并</button><button>覆盖</button><button>取消</button></div>`
  document.body.append(box)
  return new Promise<boolean | undefined>(resolve => box.querySelectorAll('button').forEach((button, i) => {
    button.onclick = () => { box.remove(); resolve([false, true, undefined][i]) }
  }))
}

// 写入期间挡住操作
export async function blocking<T>(work: () => Promise<T>) {
  const box = document.createElement('div')
  box.className = 'm-dialog'
  box.innerHTML = '<div role="status">正在导入…</div>'
  document.body.append(box)
  try { return await work() } finally { box.remove() }
}
