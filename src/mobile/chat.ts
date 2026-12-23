// 常规模式：一问一答。提示词和解析规则与桌面版 main/chat.ts 一致
import { MEMBERS, isSolo, speakerName, type Attachment } from '../shared/types'
import { content } from '../shared/content'
import { mask, unmasker } from './mask'
import { load, readJson, resolve } from './settings'
import { stream } from './stream'

export interface Message { from: string; text: string; time: number; files?: Attachment[] }
export const maskSettings = () => readJson('mask', { on: true, words: [] as string[] })

let current: AbortController | undefined
export const stopChat = () => current?.abort('stop')
export const busy = () => !!current

async function ask(ref: string, history: Message[], onDelta: (t: string) => void, ctrl: AbortController) {
  const { baseUrl, apiKey, model } = await resolve(ref)
  const hide = await maskSettings()
  const safe = (t: string) => hide.on ? mask(t, hide.words) : t
  const recent = history.slice(-30)
  // 图片只带最近 4 张
  let room = 4
  const keep = [...recent].reverse().map(m => (m.files ?? []).filter(f => f.kind === 'text' || room-- > 0)).reverse()
  const messages = [
    { role: 'system', content: '你是一个乐于助人的 AI 助手。直接、准确地回答用户的问题，篇幅按问题需要决定。\n需要交付文件时，用代码块给出完整内容并标注路径：```语言 path=文件名。' },
    ...recent.map((m, i) => {
      const text = m.from === 'user' || isSolo(m.from) ? m.text : `${speakerName(m.from)}：${m.text}`
      const c = keep[i].length ? content(text, keep[i], true) : text
      return { role: isSolo(m.from) ? 'assistant' : 'user',
        content: typeof c === 'string' ? safe(c) : c.map((p: any) => p.type === 'text' ? { ...p, text: safe(p.text) } : p) }
    })
  ]

  let full = '', buffer = '', raw = '', sse = false, finished = false
  const out = unmasker(t => { full += t; onDelta(t) })
  let timer: ReturnType<typeof setTimeout>
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => ctrl.abort('timeout'), 60_000) }
  const line = (l: string) => {
    if (finished || !l.startsWith('data:')) return
    sse = true
    const data = l.slice(5).trim()
    if (data === '[DONE]') { finished = true; return }
    let json: any
    try { json = JSON.parse(data) } catch { return }
    if (json.error) {
      const code = Number(json.error.code ?? json.error.status)
      const message = json.error.message ?? data
      throw new Error(code >= 400 ? `HTTP ${code}：${message}` : message)
    }
    const delta = json.choices?.[0]?.delta?.content
    if (delta) out.push(delta)
    if (json.choices?.[0]?.finish_reason) finished = true
  }
  // 模型说完后主动断开，不再等接口关闭连接
  const end = new AbortController()
  const stop = () => end.abort()
  ctrl.signal.addEventListener('abort', stop)
  let problem: Error | undefined
  try {
    alive()
    await stream({
      url: baseUrl + '/chat/completions',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true })
    }, text => {
      if (finished || problem) return
      alive()
      if (!sse) raw += text
      buffer += text
      const lines = buffer.split('\n')
      buffer = lines.pop()!
      try { lines.forEach(line) } catch (e) { problem = e as Error }
      if (finished || problem) end.abort()
    }, end.signal)
    if (!finished && !problem) line(buffer)
    // 有些接口忽略 stream，直接返回整段 JSON
    if (!sse && !problem) {
      try { out.push(JSON.parse(raw).choices?.[0]?.message?.content ?? '') } catch { /* 下面按无内容处理 */ }
    }
  } catch (e) {
    if (!finished && !problem && !ctrl.signal.aborted) problem = e as Error
  } finally {
    clearTimeout(timer!)
    ctrl.signal.removeEventListener('abort', stop)
    out.flush()
  }
  // 已经收到的文字一律保留
  if (full) return full
  if (ctrl.signal.reason === 'stop') return ''
  if (ctrl.signal.reason === 'timeout') throw new Error('超时：60 秒没有回复')
  if (problem) throw new Error(problem.message.split(apiKey).join('***'))
  throw new Error('模型没有返回内容')
}

export async function reply(role: string, history: Message[], onDelta: (t: string) => void, notice: (t: string) => void) {
  if (current) throw new Error('上一条回复还没结束')
  const ctrl = (current = new AbortController())
  try {
    const { models, backups } = await load()
    try { return await ask(models[role], history, onDelta, ctrl) }
    catch (e) {
      const spare = backups?.[role]
      if (!spare || ctrl.signal.aborted || !/^HTTP (429|5\d\d)/.test((e as Error).message)) throw e
      notice(`${speakerName(role)}的主模型暂时不可用，已切换备用模型`)
      return await ask(spare, history, onDelta, ctrl)
    }
  } finally { current = undefined }
}
