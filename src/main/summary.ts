import { net } from 'electron'
import { speakerName, type ChatMessage } from '../shared/types'
import { mask, unmask } from './mask'
import { load, resolve } from './settings'
import { estimate, overLimit, record } from './usage'

export interface Saved { text: string; count: number; mark: string }
export interface Store { session(): string; summary(id: string): Saved | undefined; setSummary(id: string, s: Saved): void }

const KEEP = 10
const mark = (m?: ChatMessage) => m ? m.from + '\n' + m.text : ''
const line = (m: ChatMessage) => `${speakerName(m.from)}：${m.text}${m.files?.length ? `（附件：${m.files.map(f => f.name).join('、')}）` : ''}`

// 返回摘要和尚未摘要的消息；关闭或没有摘要时返回 undefined，沿用原来的取法
export async function recap(db: Store, history: ChatMessage[], speaker: string, signal: AbortSignal, notice: (t: string) => void) {
  const settings = await load()
  const { on = true, limit = 30, model = '' } = settings.summary ?? {}
  if (!on) return
  const id = db.session()
  let saved = db.summary(id)
  // 记录被清空或改动过时，旧摘要作废
  if (saved && mark(history[saved.count - 1]) !== saved.mark) saved = undefined
  const from = saved?.count ?? 0
  if (history.length - from > Math.max(limit, KEEP) && !overLimit()) try {
    const count = history.length - KEEP
    const { baseUrl, apiKey, model: name } = await resolve(model || speaker)
    const ask = `把下面的群聊内容压缩成不超过 600 字的摘要。必须保留用户提出的要求、限制条件和已经得出的结论，只输出摘要。\n\n${saved ? `已有摘要：\n${saved.text}\n\n` : ''}新增对话：\n${history.slice(from, count).map(line).join('\n').slice(-40_000)}`
    const res = await net.fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: name, messages: [{ role: 'user', content: settings.mask?.on === false ? ask : mask(ask, settings.mask?.words) }], stream: false }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)])
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = await res.json() as any
    const text = unmask(String(body.choices?.[0]?.message?.content ?? '').trim())
    if (!text) throw new Error('没有返回内容')
    const tokens = body.usage?.total_tokens
    const warn = record('summary', tokens || estimate(ask + text), !tokens, name)
    if (warn) notice(warn)
    saved = { text, count, mark: mark(history[count - 1]) }
    db.setSummary(id, saved)
  } catch (e) {
    if (signal.aborted) throw e
    notice(`摘要生成失败（${(e as Error).message.slice(0, 80)}），本次按原方式发送`)
  }
  return saved && { text: saved.text, rest: history.slice(saved.count) }
}
