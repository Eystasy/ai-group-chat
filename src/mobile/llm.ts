// 拉取模型和测试连接。用原生 HTTP，不受网页跨域限制
import { CapacitorHttp } from '@capacitor/core'
import { MEMBERS, type Link, type TestProgress } from '../shared/types'
import { load, resolve } from './settings'

export async function request(url: string, apiKey: string, body?: unknown, timeout = 60_000) {
  let res
  try {
    res = await CapacitorHttp.request({
      url,
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      data: body,
      connectTimeout: timeout,
      readTimeout: timeout
    })
  } catch (e) { throw new Error(`网络错误：${(e as Error).message}`) }
  let json: any = res.data
  if (typeof json === 'string') { try { json = JSON.parse(json) } catch { json = undefined } }
  const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data)
  // 日志和错误里不出现密钥
  return { status: res.status, json, text: apiKey ? text.split(apiKey).join('***') : text }
}

export async function listModels(): Promise<string[]> {
  // 不带 custom: 前缀即默认接口
  const { baseUrl, apiKey } = await resolve('')
  const res = await request(baseUrl + '/models', apiKey)
  if (res.status >= 400) throw new Error(`HTTP ${res.status}：${res.text.slice(0, 200)}`)
  if (!res.json) throw new Error('返回的不是 JSON，请检查接口地址')
  return (res.json.data ?? []).map((m: { id: string }) => m.id)
}

export async function testModels(report: (p: TestProgress) => void): Promise<string[]> {
  const { models } = await load()
  const list = MEMBERS.filter(m => m.enabled && !m.deleted)
  const summary: string[] = []
  let percent = 0
  const log = (line: string) => report({ percent, line })
  log('开始测试')
  for (const [i, m] of list.entries()) {
    const start = Date.now()
    let result: string
    try {
      if (!models[m.id]) throw new Error('未选择模型')
      const t = await resolve(models[m.id])
      log(`${m.name}：发送请求，模型 ${t.label}`)
      const res = await request(t.baseUrl + '/chat/completions', t.apiKey,
        { model: t.model, max_tokens: 800, messages: [{ role: 'user', content: '你好' }] })
      if (res.status >= 400) {
        const hint = res.status === 401 ? '密钥错误' : res.status === 404 ? '地址或模型名不对'
          : res.status === 429 ? '限速或额度用完' : res.status >= 500 ? '服务端出错' : '请求被拒绝'
        log(`${m.name}：错误详情 ${res.text.slice(0, 500)}`)
        result = `失败（HTTP ${res.status}，${hint}）`
      } else result = res.json?.choices?.[0] ? '连接成功' : '返回格式异常，请检查接口地址'
    } catch (e) { result = (e as Error).message }
    percent = Math.round((i + 1) / list.length * 100)
    const line = `${m.name}：${result}，用时 ${((Date.now() - start) / 1000).toFixed(1)} 秒`
    log(line); summary.push(line)
  }
  return summary
}

export async function linkCheck(ref: string | undefined): Promise<Link> {
  if (!ref) return { state: 'none', detail: '还没有给成员选择模型' }
  let t
  try { t = await resolve(ref) } catch (e) { return { state: 'none', detail: (e as Error).message } }
  try {
    const { status } = await request(t.baseUrl + '/models', t.apiKey, undefined, 8_000)
    if (status < 400) return { state: 'ok', detail: t.label }
    if (status === 404 || status === 405) return { state: 'ready', detail: '接口不支持预检' }
    return { state: 'fail', detail: status === 401 || status === 403 ? '密钥错误或无权限' : `HTTP ${status}` }
  } catch (e) { return { state: 'fail', detail: (e as Error).message } }
}
