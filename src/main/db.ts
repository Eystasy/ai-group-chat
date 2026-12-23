import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { MEMBERS, type ChatMessage, type Member, type State } from '../shared/types'

const PRESETS: Member[] = [
  { id: 'health', name: '养生派', color: '#2f7d5b', persona: '注重养生，说话温和，爱提醒身体健康', enabled: true },
  { id: 'spicy', name: '川菜迷', color: '#c2362b', persona: '无辣不欢的川菜爱好者，热情直爽', enabled: true },
  { id: 'saver', name: '省钱达人', color: '#9a6b00', persona: '精打细算，总想着怎么省钱，幽默实在', enabled: true }
]

export function openDb(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY, data TEXT);
    CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, name TEXT, members TEXT, created INTEGER);
    CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, session TEXT, sender TEXT, text TEXT, time INTEGER)`)
  db.exec('CREATE TABLE IF NOT EXISTS summaries(session TEXT PRIMARY KEY, text TEXT, count INTEGER, mark TEXT)')
  // 旧数据库补上附件列
  if (!db.prepare('PRAGMA table_info(messages)').all().some((c: any) => c.name === 'files')) db.exec('ALTER TABLE messages ADD COLUMN files TEXT')
  const run = (sql: string, ...v: (string | number)[]) => db.prepare(sql).run(...v)
  const all = (sql: string, ...v: string[]) => db.prepare(sql).all(...v) as any[]
  let current = ''

  function loadMembers() {
    MEMBERS.splice(0, MEMBERS.length, ...all('SELECT data FROM members ORDER BY rowid').map(r => JSON.parse(r.data)))
  }
  // 0 号头像留给用户，角色从其余里随机取未使用的
  function freeAvatar() {
    const free = Array.from({ length: 19 }, (_, i) => i + 1)
      .filter(i => !MEMBERS.some(m => !m.deleted && m.avatar === i))
    return free[Math.floor(Math.random() * free.length)] ?? 1
  }
  function saveMember(m: Member) {
    const name = String(m.name).trim()
    if (!name) throw new Error('请填写成员名称')
    if (MEMBERS.some(x => !x.deleted && x.name === name && x.id !== m.id)) throw new Error('成员名称重复')
    const item = { id: m.id || randomUUID(), name, color: String(m.color), persona: String(m.persona), enabled: !!m.enabled, deleted: !!m.deleted, avatar: m.avatar ?? freeAvatar() }
    const isNew = !MEMBERS.some(x => x.id === item.id)
    run('INSERT INTO members VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', item.id, JSON.stringify(item))
    loadMembers()
    // 新角色自动加入当前会话（不超过 6 个）
    const s = isNew && current ? sessions().find(x => x.id === current) : undefined
    const ids = s?.members.filter(i => MEMBERS.some(x => x.id === i && !x.deleted))
    if (ids && ids.length < 6) run('UPDATE sessions SET members=? WHERE id=?', JSON.stringify([...ids, item.id]), current)
  }
  function create() {
    current = randomUUID()
    const ids = MEMBERS.filter(m => m.enabled).slice(0, 6).map(m => m.id)
    run('INSERT INTO sessions VALUES(?,?,?,?)', current, '新会话', JSON.stringify(ids), Date.now())
  }
  const sessions = () => all('SELECT id,name,members,MAX(created, COALESCE((SELECT MAX(time) FROM messages WHERE session=sessions.id), 0)) AS time FROM sessions ORDER BY time DESC')
    .map(s => ({ id: s.id as string, name: s.name as string, members: JSON.parse(s.members) as string[], time: s.time as number }))

  // 没有任何消息的会话不保留（当前正在看的除外）
  function prune() {
    run('DELETE FROM sessions WHERE id<>? AND NOT EXISTS(SELECT 1 FROM messages WHERE session=sessions.id)', current)
    run('DELETE FROM summaries WHERE session NOT IN (SELECT id FROM sessions)')
  }
  // 最近一次删除的内容，用于撤销
  let trash: { current: string; rows: [string, any[]][] } | undefined

  loadMembers()
  if (!MEMBERS.length) PRESETS.forEach(saveMember)
  ;[...MEMBERS].filter(m => m.avatar === undefined).forEach(saveMember)
  if (sessions().length) current = sessions()[0].id
  else create()
  prune()

  return {
    saveMember,
    create() { create(); prune() },
    session: () => current,
    summary: (id: string) => db.prepare('SELECT text,count,mark FROM summaries WHERE session=?').get(id) as { text: string; count: number; mark: string } | undefined,
    setSummary(id: string, s: { text: string; count: number; mark: string }) {
      // 生成期间会话可能已被删除
      if (sessions().some(x => x.id === id)) run('INSERT OR REPLACE INTO summaries VALUES(?,?,?,?)', id, s.text, s.count, s.mark)
    },
    dropSummary() { run('DELETE FROM summaries WHERE session=?', current) },
    search(q: string) {
      const word = q.trim()
      if (!word) return []
      return db.prepare(`SELECT m.session, s.name, m.sender, m.text,
          (SELECT COUNT(*) FROM messages p WHERE p.session=m.session AND (p.time<m.time OR (p.time=m.time AND p.id<m.id))) AS pos
        FROM messages m JOIN sessions s ON s.id=m.session WHERE m.text LIKE ? ESCAPE '\\' ORDER BY m.time DESC, m.id DESC LIMIT 50`)
        .all('%' + word.replace(/[\\%_]/g, '\\$&') + '%') as unknown as { session: string; name: string; sender: string; text: string; pos: number }[]
    },
    raw: db,
    refresh() { loadMembers(); if (!MEMBERS.length) PRESETS.forEach(saveMember); if (!sessions().some(s => s.id === current)) { if (sessions().length) current = sessions()[0].id; else create() } },
    open(id: string) { if (sessions().some(s => s.id === id)) { current = id; prune() } },
    rename(id: string, name: string) { if (name.trim()) run('UPDATE sessions SET name=? WHERE id=?', name.trim(), id) },
    remove(ids: string[]) {
      const marks = ids.map(() => '?').join(',')
      trash = { current, rows: ([['sessions', 'id'], ['messages', 'session'], ['summaries', 'session']] as const)
        .map(([table, key]) => [table, all(`SELECT * FROM ${table} WHERE ${key} IN (${marks})`, ...ids)]) }
      for (const [table, key] of [['messages', 'session'], ['summaries', 'session'], ['sessions', 'id']])
        run(`DELETE FROM ${table} WHERE ${key} IN (${marks})`, ...ids)
      if (ids.includes(current)) { const next = sessions()[0]; if (next) current = next.id; else create() }
    },
    undo() {
      if (!trash) return
      for (const [table, rows] of trash.rows) for (const row of rows) {
        const keys = Object.keys(row)
        run(`INSERT OR IGNORE INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`, ...keys.map(k => row[k]))
      }
      if (sessions().some(s => s.id === trash!.current)) current = trash.current
      trash = undefined
      prune()
    },
    toggle(id: string) {
      const ids = sessions().find(s => s.id === current)!.members
        .filter(i => MEMBERS.some(m => m.id === i && !m.deleted))
      const next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]
      if (next.length < 2 || next.length > 6) throw new Error('每个会话需要 2～6 个成员')
      run('UPDATE sessions SET members=? WHERE id=?', JSON.stringify(next), current)
    },
    active() {
      const ids = sessions().find(s => s.id === current)!.members
      return MEMBERS.filter(m => m.enabled && ids.includes(m.id)).map(m => m.id)
    },
    add(sender: string, text: string, files?: unknown[], session = current) {
      // 回答生成期间会话可能已被删除
      if (!sessions().some(s => s.id === session)) return
      run('INSERT INTO messages(session,sender,text,time,files) VALUES(?,?,?,?,?)', session, sender, text, Date.now(), JSON.stringify(files ?? []))
    },
    // later：界面上排在后面的同人同内容消息条数，用来区分重复内容
    find(from: string, text: string, later = 0) {
      const rows = all('SELECT id,sender,text,files FROM messages WHERE session=? ORDER BY time,id', current)
      const i = rows.flatMap((r, n) => r.sender === from && r.text === text ? [n] : []).at(-1 - later) ?? -1
      if (i < 0) return
      const before: ChatMessage[] = rows.slice(0, i).map(r => ({ from: r.sender, text: r.text, files: JSON.parse(r.files ?? '[]') }))
      return { id: rows[i].id as number, before }
    },
    fork(from: string, text: string, later = 0) {
      const target = this.find(from, text, later), source = sessions().find(s => s.id === current)!
      if (!target) throw new Error('找不到这条消息')
      const id = randomUUID()
      run('INSERT INTO sessions VALUES(?,?,?,?)', id, source.name + '（分叉）', JSON.stringify(source.members), Date.now() + 1)
      run('INSERT INTO messages(session,sender,text,time,files) SELECT ?,sender,text,time,files FROM messages WHERE session=? ORDER BY time,id LIMIT ?', id, current, target.before.length + 1)
      run('INSERT INTO summaries SELECT ?,text,count,mark FROM summaries WHERE session=? AND count<=?', id, current, target.before.length + 1)
      current = id
    },
    update(id: number, text: string) { db.prepare('UPDATE messages SET text=? WHERE id=?').run(text, id) },
    clear() { run('DELETE FROM messages WHERE session=?', current); this.dropSummary() },
    state: (): State => ({
      members: [...MEMBERS], sessions: sessions(), current,
      messages: all('SELECT sender,text,time,files FROM messages WHERE session=? ORDER BY time,id', current)
        .map(r => ({ from: r.sender, text: r.text, time: r.time, files: JSON.parse(r.files ?? '[]') }))
    })
  }
}
