// 上下文滚动摘要。规则和提示词与桌面版 main/summary.ts 一致
import { CapacitorHttp } from '@capacitor/core'
import { speakerName, type ChatMessage } from '../shared/types'
import { mask, unmask } from './mask'
import { load, readJson, resolve, writeJson } from './settings'
import { estimate, overLimit, record } from './usage'

export interface Saved { text: string; count: number; mark: string }
export interface Store { session(): string; summary(id: string): Promise<Saved | undefined>; setSummary(id: string, s: Saved): Promise<void> }
export interface Config { on: boolean; limit: number; model: string }

const KEEP = 10
const mark = (m?: ChatMessage) => m ? m.from + '\n' + m.text : ''
const line = (m: ChatMessage) => `${speakerName(m.from)}：${m.text}${m.files?.length ? `（附件：${m.files.map(f => f.name).join('、')}）` : ''}`

// 和桌面版一样存在 settings.summary，备份覆盖导入后也能带过来
export async function summaryConfig(v?: Config): Promise<Config> {
  const s = await load() as Awaited<ReturnType<typeof load>> & { summary?: Config }
  if (v) await writeJson('settings', { ...s, summary: s.summary = { on: !!v.on, limit: Math.max(11, Math.floor(v.limit) || 30), model: String(v.model) } })
  return s.summary ?? { on: true, limit: 30, model: '' }
}

// CapacitorHttp 不能取消，中断时直接放弃等待
function abortable<T>(job: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((done, fail) => {
    const stop = () => fail(new DOMException('已中断', 'AbortError'))
    if (signal.aborted) return stop()
    signal.addEventListener('abort', stop, { once: true })
    job.then(done, fail).finally(() => signal.removeEventListener('abort', stop))
  })
}

// 返回摘要和尚未摘要的消息；关闭或没有摘要时返回 undefined，沿用原来的取法
export async function recap(db: Store, history: ChatMessage[], speaker: string, signal: AbortSignal, notice: (t: string) => void) {
  const { on, limit, model } = await summaryConfig()
  if (!on) return
  const id = db.session()
  let saved = await db.summary(id)
  // 记录被清空或改动过时，旧摘要作废
  if (saved && mark(history[saved.count - 1]) !== saved.mark) saved = undefined
  const from = saved?.count ?? 0
  if (history.length - from > Math.max(limit, KEEP) && !await overLimit()) try {
    const count = history.length - KEEP
    const { baseUrl, apiKey, model: name } = await resolve(model || speaker)
    const ask = `把下面的群聊内容压缩成不超过 600 字的摘要。必须保留用户提出的要求、限制条件和已经得出的结论，只输出摘要。\n\n${saved ? `已有摘要：\n${saved.text}\n\n` : ''}新增对话：\n${history.slice(from, count).map(line).join('\n').slice(-40_000)}`
    const hide = await readJson('mask', { on: true, words: [] as string[] })
    const res = await abortable(CapacitorHttp.post({
      url: baseUrl + '/chat/completions',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      data: { model: name, messages: [{ role: 'user', content: hide.on ? mask(ask, hide.words) : ask }], stream: false },
      connectTimeout: 60_000, readTimeout: 60_000
    }), signal)
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    const body = typeof res.data === 'string' ? JSON.parse(res.data) : res.data
    const text = unmask(String(body.choices?.[0]?.message?.content ?? '').trim())
    if (!text) throw new Error('没有返回内容')
    const tokens = body.usage?.total_tokens
    await record('summary', tokens || estimate(ask + text), !tokens, name)
    saved = { text, count, mark: mark(history[count - 1]) }
    await db.setSummary(id, saved)
  } catch (e) {
    if (signal.aborted) throw e
    notice(`摘要生成失败（${(e as Error).message.slice(0, 80)}），本次按原方式发送`)
  }
  return saved && { text: saved.text, rest: history.slice(saved.count) }
}
