import { DatabaseSync } from 'node:sqlite'

// 合并保留本机已有内容；覆盖先清空。整个过程在一个事务里，出错不改动
export function importTables(db: DatabaseSync, src: DatabaseSync, replace: boolean) {
  const rows = (d: DatabaseSync, t: string) => d.prepare(`SELECT * FROM ${t}`).all() as any[]
  const members = rows(src, 'members'), sessions = rows(src, 'sessions'), messages = rows(src, 'messages')
  db.exec('BEGIN')
  try {
    if (replace) db.exec('DELETE FROM members; DELETE FROM sessions; DELETE FROM messages')
    const names = new Set(rows(db, 'members').map(r => JSON.parse(r.data)).filter(m => !m.deleted).map(m => m.name))
    for (const r of members) {
      const m = JSON.parse(r.data)
      if (!m.deleted && names.has(m.name)) m.name += '（导入）'
      db.prepare('INSERT OR IGNORE INTO members VALUES(?,?)').run(r.id, JSON.stringify(m))
    }
    for (const s of sessions) db.prepare('INSERT OR IGNORE INTO sessions VALUES(?,?,?,?)').run(s.id, s.name, s.members, s.created)
    const has = db.prepare('SELECT 1 FROM messages WHERE session=? AND time=? AND sender=? AND text=?')
    const add = db.prepare('INSERT INTO messages(session,sender,text,time,files) VALUES(?,?,?,?,?)')
    for (const m of messages) if (!has.get(m.session, m.time, m.sender, m.text)) add.run(m.session, m.sender, m.text, m.time, m.files ?? '[]')
    if (src.prepare("SELECT 1 FROM sqlite_master WHERE name='daily'").get()) {
      db.exec('CREATE TABLE IF NOT EXISTS daily(day TEXT, model TEXT, tokens INTEGER, cost REAL, PRIMARY KEY(day, model))')
      if (replace) db.exec('DELETE FROM daily')
      for (const r of rows(src, 'daily')) db.prepare('INSERT OR IGNORE INTO daily VALUES(?,?,?,?)').run(r.day, r.model, r.tokens, r.cost)
    }
    db.exec('COMMIT')
  } catch (e) { db.exec('ROLLBACK'); throw e }
}
