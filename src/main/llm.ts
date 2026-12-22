import { net } from 'electron'
import { MEMBERS, type TestProgress } from '../shared/types'
import { credentials, getSettings, resolve } from './settings'

async function call(path: string, body?: unknown): Promise<any> {
  const { baseUrl, apiKey } = await credentials()
  const res = await net.fetch(baseUrl + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60_000)
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status}：${text.slice(0, 200)}`)
  try { return JSON.parse(text) } catch { throw new Error('返回的不是 JSON，请检查接口地址') }
}

export async function listModels(): Promise<string[]> {
  const json = await call('/models')
  return (json.data ?? []).map((m: { id: string }) => m.id)
}

export async function testModels(report: (p: TestProgress) => void): Promise<string[]> {
  const { models } = await getSettings()
  let apiKey = ''
  const hide = (s: string) => apiKey ? s.split(apiKey).join('***') : s // 日志里不出现密钥
  const summary: string[] = []
  let percent = 0
  const log = (line: string) => report({ percent, line: hide(line) })
  log('开始测试')

  const list = MEMBERS.filter(m => m.enabled)
  for (const [i, m] of list.entries()) {
    // 每个成员分三步：发送请求、收到响应、检查内容
    const step = (n: number) => { percent = Math.round((i + n / 3) / list.length * 100) }
    apiKey = ''
    let target: Awaited<ReturnType<typeof resolve>>
    try {
      if (!models[m.id]) throw new Error('未选择模型')
      target = await resolve(models[m.id])
    } catch (e) {
      const line = `${m.name}：${(e as Error).message}`
      step(3); log(line); summary.push(line); continue
    }
    apiKey = target.apiKey
    const { model, label } = target
    const url = target.baseUrl + '/chat/completions'
    const start = Date.now()
    const took = () => `${((Date.now() - start) / 1000).toFixed(1)} 秒`
    log(`${m.name}：发送请求，模型 ${label}，地址 ${url}`)
    step(1); log(`${m.name}：等待响应（最长 60 秒）`)
    const waiting = setInterval(() => log(`${m.name}：仍在等待，已 ${took()}`), 10_000)
    let result: string
    try {
      const res = await net.fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: 800, messages: [{ role: 'user', content: '你好' }] }),
        signal: AbortSignal.timeout(60_000)
      })
      step(2); log(`${m.name}：收到响应 HTTP ${res.status}，用时 ${took()}`)
      const text = hide(await res.text())
      if (!res.ok) {
        const hint = res.status === 401 ? '密钥错误' : res.status === 404 ? '地址或模型名不对'
          : res.status === 429 ? '限速或额度用完' : res.status >= 500 ? '服务端出错' : '请求被拒绝'
        log(`${m.name}：错误详情 ${text.slice(0, 500)}`)
        result = `失败（HTTP ${res.status}，${hint}）`
      } else {
        let json: any
        try { json = JSON.parse(text) } catch { /* 下面统一处理 */ }
        if (json?.choices?.[0]) result = '连接成功'
        else {
          log(`${m.name}：返回内容 ${text.slice(0, 500)}`)
          result = json ? '返回格式异常' : '返回的不是 JSON，请检查接口地址'
        }
      }
    } catch (e) {
      const err = e as Error
      result = err.name === 'TimeoutError' ? '超时（60 秒无结果）' : `网络错误：${err.message}`
    } finally { clearInterval(waiting) }
    step(3)
    const line = hide(`${m.name}：${result}，总用时 ${took()}`)
    log(line); summary.push(line)
  }
  log(`测试结束：${summary.filter(s => s.includes('：连接成功')).length}/${list.length} 个成员连接成功`)
  return summary
}
