import { net } from 'electron'
import type { DatabaseSync } from 'node:sqlite'
import { mask, unmask } from './mask'
import { load, resolve } from './settings'
import { estimate, overLimit, record } from './usage'

export const UNTITLED = '新会话'
const busy = new Set<string>()

// 让第一个回复的 AI 在后台起标题；不写入对话。失败时保留“新会话”，下次结束时再试
export async function autoTitle(db: DatabaseSync, id: string): Promise<boolean> {
  const name = () => (db.prepare('SELECT name FROM sessions WHERE id=?').get(id) as any)?.name
  if (busy.has(id) || name() !== UNTITLED || overLimit()) return false
  const rows = db.prepare('SELECT sender,text FROM messages WHERE session=? ORDER BY time,id LIMIT 8').all(id) as { sender: string; text: string }[]
  const first = rows.find(r => r.sender !== 'user' && r.sender !== 'vote')
  if (!first) return false
  busy.add(id)
  try {
    const settings = await load()
    const ref = settings.models[first.sender.replace(/^ai:/, '')]
    if (!ref) return false
    const { baseUrl, apiKey, model } = await resolve(ref)
    const talk = rows.map(r => `${r.sender === 'user' ? '用户' : 'AI'}：${r.text.slice(0, 300)}`).join('\n')
    const ask = `用不超过 8 个字概括下面对话的主题，作为会话标题。只输出标题，不要引号、标点和解释。\n\n${talk}`
    const res = await net.fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: settings.mask?.on === false ? ask : mask(ask, settings.mask?.words) }], stream: false }),
      signal: AbortSignal.timeout(30_000)
    })
    if (!res.ok) return false
    const body = await res.json() as any
    const raw = String(body.choices?.[0]?.message?.content ?? '')
    const tokens = body.usage?.total_tokens
    record('summary', tokens || estimate(ask + raw), !tokens, model)
    const line = unmask(raw.replace(/<think>[\s\S]*?<\/think>/g, '')).trim().split('\n')[0].replace(/^标题[:：]/, '')
    const title = Array.from(line.replace(/["'“”‘’《》【】#*。.!！?？，,]/g, '').trim()).slice(0, 8).join('')
    // 等待期间用户可能已经手动改名
    if (!title || name() !== UNTITLED) return false
    db.prepare('UPDATE sessions SET name=? WHERE id=?').run(title, id)
    return true
  } catch { return false }
  finally { busy.delete(id) }
}
