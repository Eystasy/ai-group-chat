// 会话、消息、角色。表结构和规则与桌面版 main/db.ts 一致
import { MEMBERS, type Attachment, type Member, type State } from '../shared/types'
import type { Driver } from './driver'

export const UNTITLED = '新会话'
export interface Message { from: string; text: string; time: number; files?: Attachment[] }
const toMessage = (r: any): Message => ({ from: r.sender, text: r.text, time: r.time, files: JSON.parse(r.files ?? '[]') })

export async function openDb(d: Driver, initialMembers: Member[]) {
  for (const sql of [
    'CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY, data TEXT)',
    'CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, name TEXT, members TEXT, created INTEGER)',
    'CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, session TEXT, sender TEXT, text TEXT, time INTEGER, files TEXT)',
    'CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session, time, id)',
    'CREATE TABLE IF NOT EXISTS summaries(session TEXT PRIMARY KEY, text TEXT, count INTEGER, mark TEXT)'
  ]) await d.run(sql)
  let current = ''

  async function loadMembers() {
    const rows = await d.all('SELECT data FROM members ORDER BY rowid')
    MEMBERS.splice(0, MEMBERS.length, ...rows.map(r => JSON.parse(r.data)))
  }
  const put = (m: Member) => d.run('INSERT INTO members VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [m.id, JSON.stringify(m)])
  const sessions = async () => (await d.all('SELECT id,name,members,MAX(created, COALESCE((SELECT MAX(time) FROM messages WHERE session=sessions.id), 0)) AS time FROM sessions ORDER BY time DESC'))
    .map(s => ({ id: s.id as string, name: s.name as string, members: JSON.parse(s.members) as string[], time: s.time as number }))
  const exists = async (id: string) => (await d.all('SELECT 1 FROM sessions WHERE id=?', [id])).length > 0
  const messages = async (id: string) => (await d.all('SELECT sender,text,time,files FROM messages WHERE session=? ORDER BY time,id', [id])).map(toMessage)

  async function create() {
    current = crypto.randomUUID()
    const ids = MEMBERS.filter(m => m.enabled && !m.deleted).slice(0, 6).map(m => m.id)
    await d.run('INSERT INTO sessions VALUES(?,?,?,?)', [current, UNTITLED, JSON.stringify(ids), Date.now()])
  }
  // 没有任何消息的会话不保留（当前正在看的除外）
  async function prune() {
    await d.run('DELETE FROM sessions WHERE id<>? AND NOT EXISTS(SELECT 1 FROM messages WHERE session=sessions.id)', [current])
    await d.run('DELETE FROM summaries WHERE session NOT IN (SELECT id FROM sessions)')
  }
  async function ensureCurrent() {
    if (await exists(current)) return
    const first = (await sessions())[0]
    if (first) current = first.id
    else await create()
  }

  await loadMembers()
  if (!MEMBERS.length) { for (const m of initialMembers) await put(m); await loadMembers() }
  await ensureCurrent()
  await prune()

  // 最近一次删除的内容，用于撤销
  let trash: { current: string; rows: [string, any[]][] } | undefined

  async function find(from: string, text: string, later = 0) {
    const rows = await d.all('SELECT id,sender,text,time,files FROM messages WHERE session=? ORDER BY time,id', [current])
    const i = rows.flatMap((r, n) => r.sender === from && r.text === text ? [n] : []).at(-1 - later) ?? -1
    if (i < 0) return
    return { id: rows[i].id as number, before: rows.slice(0, i).map(toMessage) }
  }

  return {
    session: () => current,
    messages,
    find,
    // 当前会话里启用中的成员
    async active() {
      const ids = (await sessions()).find(s => s.id === current)?.members ?? []
      return MEMBERS.filter(m => m.enabled && !m.deleted && ids.includes(m.id)).map(m => m.id)
    },
    async state(): Promise<State> {
      return { members: [...MEMBERS], sessions: await sessions(), current, messages: await messages(current) }
    },
    async create() { await create(); await prune() },
    async open(id: string) { if (await exists(id)) { current = id; await prune() } },
    async rename(id: string, name: string) { if (name.trim()) await d.run('UPDATE sessions SET name=? WHERE id=?', [name.trim(), id]) },
    async add(from: string, text: string, files: Attachment[] = [], session = current) {
      // 回答生成期间会话可能已被删除
      if (await exists(session)) await d.run('INSERT INTO messages(session,sender,text,time,files) VALUES(?,?,?,?,?)', [session, from, text, Date.now(), JSON.stringify(files)])
    },
    update: (id: number, text: string) => d.run('UPDATE messages SET text=? WHERE id=?', [text, id]),
    async clear() {
      await d.run('DELETE FROM messages WHERE session=?', [current])
      await d.run('DELETE FROM summaries WHERE session=?', [current])
    },
    summary: async (id: string) => (await d.all('SELECT text,count,mark FROM summaries WHERE session=?', [id]))[0] as { text: string; count: number; mark: string } | undefined,
    async setSummary(id: string, s: { text: string; count: number; mark: string }) {
      // 生成期间会话可能已被删除
      if (await exists(id)) await d.run('INSERT OR REPLACE INTO summaries VALUES(?,?,?,?)', [id, s.text, s.count, s.mark])
    },
    dropSummary: () => d.run('DELETE FROM summaries WHERE session=?', [current]),
    // 用第一条提问当标题
    async autoTitle(id: string) {
      const [s] = await d.all('SELECT name FROM sessions WHERE id=?', [id])
      if (s?.name !== UNTITLED) return false
      const [first] = await d.all("SELECT text FROM messages WHERE session=? AND sender='user' ORDER BY time,id LIMIT 1", [id])
      const title = Array.from(String(first?.text ?? '').replace(/\s+/g, ' ').trim()).slice(0, 12).join('')
      if (!title) return false
      await d.run('UPDATE sessions SET name=? WHERE id=?', [title, id])
      return true
    },
    async remove(ids: string[]) {
      const marks = ids.map(() => '?').join(',')
      trash = { current, rows: [
        ['sessions', await d.all(`SELECT * FROM sessions WHERE id IN (${marks})`, ids)],
        ['messages', await d.all(`SELECT * FROM messages WHERE session IN (${marks})`, ids)],
        ['summaries', await d.all(`SELECT * FROM summaries WHERE session IN (${marks})`, ids)]] }
      await d.run(`DELETE FROM messages WHERE session IN (${marks})`, ids)
      await d.run(`DELETE FROM summaries WHERE session IN (${marks})`, ids)
      await d.run(`DELETE FROM sessions WHERE id IN (${marks})`, ids)
      await ensureCurrent()
    },
    async undo() {
      if (!trash) return
      for (const [table, rows] of trash.rows) for (const row of rows) {
        const keys = Object.keys(row).filter(k => row[k] !== null)
        await d.run(`INSERT OR IGNORE INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`, keys.map(k => row[k]))
      }
      if (await exists(trash.current)) current = trash.current
      trash = undefined
      await prune()
    },
    async toggle(member: string) {
      const s = (await sessions()).find(s => s.id === current)!
      const ids = s.members.filter(i => MEMBERS.some(m => m.id === i && !m.deleted))
      const next = ids.includes(member) ? ids.filter(x => x !== member) : [...ids, member]
      if (next.length < 2 || next.length > 6) throw new Error('每个会话需要 2～6 个成员')
      await d.run('UPDATE sessions SET members=? WHERE id=?', [JSON.stringify(next), current])
    },
    async fork(from: string, text: string, later = 0) {
      const target = await find(from, text, later), source = (await sessions()).find(s => s.id === current)!
      if (!target) throw new Error('找不到这条消息')
      const id = crypto.randomUUID()
      await d.run('INSERT INTO sessions VALUES(?,?,?,?)', [id, source.name + '（分叉）', JSON.stringify(source.members), Date.now() + 1])
      await d.run('INSERT INTO messages(session,sender,text,time,files) SELECT ?,sender,text,time,files FROM messages WHERE session=? ORDER BY time,id LIMIT ?', [id, current, target.before.length + 1])
      await d.run('INSERT INTO summaries SELECT ?,text,count,mark FROM summaries WHERE session=? AND count<=?', [id, current, target.before.length + 1])
      current = id
    },
    async saveMember(m: Member) {
      const name = String(m.name).trim()
      if (!name) throw new Error('请填写成员名称')
      if (MEMBERS.some(x => !x.deleted && x.name === name && x.id !== m.id)) throw new Error('成员名称重复')
      const item = { ...m, id: m.id || crypto.randomUUID(), name }
      const isNew = !MEMBERS.some(x => x.id === item.id)
      await put(item)
      await loadMembers()
      // 新角色自动加入当前会话（不超过 6 个）
      const s = isNew ? (await sessions()).find(x => x.id === current) : undefined
      const ids = s?.members.filter(i => MEMBERS.some(x => x.id === i && !x.deleted))
      if (ids && ids.length < 6) await d.run('UPDATE sessions SET members=? WHERE id=?', [JSON.stringify([...ids, item.id]), current])
    },
    async search(q: string) {
      const word = q.trim()
      if (!word) return []
      return await d.all(`SELECT m.session, s.name, m.sender, m.text,
          (SELECT COUNT(*) FROM messages p WHERE p.session=m.session AND (p.time<m.time OR (p.time=m.time AND p.id<m.id))) AS pos
        FROM messages m JOIN sessions s ON s.id=m.session WHERE m.text LIKE ? ESCAPE '\\' ORDER BY m.time DESC, m.id DESC LIMIT 50`,
        ['%' + word.replace(/[\\%_]/g, '\\$&') + '%']) as { session: string; name: string; sender: string; text: string; pos: number }[]
    }
  }
}
