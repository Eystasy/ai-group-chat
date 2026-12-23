import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

interface StreamEvent { streamId: string; status?: number; base64?: string; message?: string }
type Name = 'response' | 'chunk' | 'complete' | 'error'

const AIStream = registerPlugin<{
  start(o: { streamId: string; url: string; headers: Record<string, string>; body: string }): Promise<void>
  cancel(o: { streamId: string }): Promise<void>
  addListener(name: Name, cb: (e: StreamEvent) => void): Promise<PluginListenerHandle>
}>('AIStream')

export interface StreamRequest { url: string; headers: Record<string, string>; body: string }

/** 流式 POST。onText 收到原始文本片段；HTTP 4xx/5xx 抛错 */
export async function stream(req: StreamRequest, onText: (text: string) => void, signal: AbortSignal): Promise<void> {
  const decoder = new TextDecoder() // 处理被切开的中文字节
  let status = 0, errorBody = ''
  const feed = (text: string) => { if (status >= 400) errorBody += text; else onText(text) }
  const httpError = () => new Error(`HTTP ${status}：${errorBody.slice(0, 300)}`)

  // 浏览器预览没有原生插件，用 fetch
  if (!Capacitor.isNativePlatform()) {
    const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: req.body, signal })
    status = res.status
    const reader = res.body!.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      feed(decoder.decode(value, { stream: !done }))
      if (done) break
    }
    if (status >= 400) throw httpError()
    return
  }

  const streamId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const handles: PluginListenerHandle[] = []
  let done!: () => void, fail!: (e: Error) => void
  const finished = new Promise<void>((resolve, reject) => { done = resolve; fail = reject })
  finished.catch(() => {})
  const on = async (name: Name, cb: (e: StreamEvent) => void) => {
    handles.push(await AIStream.addListener(name, e => { if (e.streamId === streamId) cb(e) }))
  }
  const abort = () => { void AIStream.cancel({ streamId }); fail(new DOMException('已中断', 'AbortError')) }

  try {
    // 先监听，再发请求，避免丢掉最早的数据
    await on('response', e => { status = e.status ?? 0 })
    await on('chunk', e => feed(decoder.decode(Uint8Array.from(atob(e.base64!), c => c.charCodeAt(0)), { stream: true })))
    await on('complete', () => {
      feed(decoder.decode())
      status >= 400 ? fail(httpError()) : done()
    })
    await on('error', e => fail(new Error(`网络错误：${e.message}`)))
    if (signal.aborted) throw new DOMException('已中断', 'AbortError')
    signal.addEventListener('abort', abort)
    await AIStream.start({ streamId, ...req })
    await finished
  } finally {
    signal.removeEventListener('abort', abort)
    await Promise.all(handles.map(h => h.remove()))
  }
}
