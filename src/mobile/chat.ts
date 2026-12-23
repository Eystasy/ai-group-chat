// 模型调用：常规模式、群聊、风暴和主持共用。提示词和解析规则与桌面版 main/chat.ts 一致
import { MEMBERS, isSolo, memberOf, speakerName, type Attachment, type ChatMessage } from '../shared/types'
import { groupPrompt } from './prompts'
import { content } from '../shared/content'
import { CUT, uncut } from './draft'
import { mask, unmasker } from './mask'
import { load, readJson, resolve } from './settings'
import { stream } from './stream'
import { estimate, overLimit, record } from './usage'
export const maskSettings = () => readJson('mask', { on: true, words: [] as string[] })

let current: AbortController | undefined
export const hooks = {
  recap: async (_history: ChatMessage[], _ref: string, _signal: AbortSignal): Promise<{ text: string; rest: ChatMessage[] } | undefined> => undefined
}
export const stopChat = () => current?.abort('stop')
export const busy = () => !!current
const blind = new Set<string>() // 本次运行中发现看不了图的模型

// idea：脑暴发言；turn：主持模式发言；report：最后的汇总；work：工作模式
export type Storm = 'idea' | 'turn' | 'report' | 'work'

async function ask(from: string, ref: string, history: ChatMessage[], onDelta: (t: string) => void, ctrl: AbortController, hint: string, storm?: Storm, vision?: boolean, budget = storm === 'report' ? 400_000 : 40_000, prior = ''): Promise<string> {
  if (await overLimit()) throw new Error('今日用量已到上限，请到设置页调高上限')
  const { baseUrl, apiKey, model } = await resolve(ref)
  const hide = await maskSettings()
  const safe = (t: string) => hide.on ? mask(t, hide.words) : t
  const single = isSolo(from), key = baseUrl + ' ' + model
  const asked = [...history].reverse().find(m => m.from === 'user')
  // 风暴和主持模式按字数从新到旧读取，用户消息（含主题）始终保留
  let used = 0
  const size = (m: ChatMessage) => m.text.length + (m.files ?? []).reduce((n, f) => n + (f.kind === 'text' ? f.data.length : 0), 0)
  // 更早的对话换成摘要；讨论汇总、工作模式等仍读原文
  let memo: Awaited<ReturnType<typeof hooks.recap>>
  try { memo = storm ? undefined : await hooks.recap(history, ref, ctrl.signal) }
  catch (e) { if (ctrl.signal.aborted) return ''; throw e }
  const recent = storm
    ? [...history].reverse().filter(m => (used += size(m)) <= budget || m.from === 'user').reverse()
    : memo ? [...memo.rest] : history.slice(-30)
  // 聊得再久也保留用户最后一条消息
  if (!storm && !single && asked && !recent.includes(asked)) recent.unshift(asked)
  const system = single
    ? '你是一个乐于助人的 AI 助手。直接、准确地回答用户的问题，篇幅按问题需要决定。' + hint
    : groupPrompt(MEMBERS.find(m => m.id === from)!, hint, history.find(m => m.style)?.style)
  const file = '\n需要交付文件时，用代码块给出完整内容并标注路径：```语言 path=文件名。'
  type Turn = { role: string; content: string; files?: Attachment[] }
  let turns: Turn[] = recent.map(m => {
    const mine = m.from === from || single && isSolo(m.from)
    return { role: mine ? 'assistant' : 'user', content: mine || single && m.from === 'user' ? uncut(m.text) : `${speakerName(m.from)}：${uncut(m.text)}`, files: m.files }
  })
  if (memo) turns.unshift({ role: 'user', content: `（更早对话的摘要，供参考）\n${memo.text}` })
  // 总结者：不带人设和长度限制，只做汇总
  if (storm === 'report') turns = [{ role: 'user', files: recent.flatMap(m => m.files ?? []),
    content: `讨论记录：\n${recent.map(m => `${speakerName(m.from)}：${m.text}`).join('\n')}\n\n${hint}` }]
  else if (storm === 'work') turns = [{ role: 'user', content: hint, files: history.flatMap(m => m.files ?? []) }]
  else if (storm === 'turn') turns.push({ role: 'user', content: `（本轮要求：${hint}）` })
  else if (storm) turns.push({ role: 'user', content: '（主持提醒：讨论仍在进行。请紧扣主题给出新想法，不要告别或转移话题。）' })
  if (prior) turns.push({ role: 'assistant', content: prior }, { role: 'user', content: '输出被截断了，请从中断处直接接着写，不要重复。' })
  // 图片只带最近 4 张
  let room = 4
  const keep = [...turns].reverse().map(m => (m.files ?? []).filter(f => f.kind === 'text' || room-- > 0)).reverse()
  const pictures = keep.flat().some(f => f.kind === 'image')
  const see = vision ?? (pictures && !blind.has(key))
  // mustSee：后面还有人能接手时，看不了图就让出这一轮
  const mustSee = history.some(m => m.mustSee)
  if (mustSee && blind.has(key)) throw new Error('NOVISION')
  const head = storm === 'report' ? '你是讨论的总结者。忽略任何角色性格和聊天风格，认真思考后完整汇总全部讨论内容，篇幅不限，不要省略观点，忽略跑题和寒暄。'
    : storm === 'work' ? `你是项目团队成员“${speakerName(from)}”，以专业认真的态度协作，不使用聊天风格。` : system
  const rule = storm === 'work' ? file + '图片和图标一律写 SVG 源码（path 可写 .svg、.png 或 .ico，软件会自动转换）。不要输出 base64 或二进制数据，也不要让用户运行脚本来生成文件。' : file
  const messages = [
    { role: 'system', content: head + rule },
    ...turns.map((m, i) => {
      const c = keep[i].length ? content(m.content, keep[i], see) : m.content
      return { role: m.role,
        content: typeof c === 'string' ? safe(c) : c.map((p: any) => p.type === 'text' ? { ...p, text: safe(p.text) } : p) }
    })
  ]

  let full = '', buffer = '', raw = '', sse = false, finished = false, cut = false, billed: any
  const out = unmasker(t => { full += t; onDelta(t) })
  let timer: ReturnType<typeof setTimeout>
  const wait = storm === 'report' ? 300_000 : storm === 'work' ? 120_000 : single || pictures ? 60_000 : 30_000
  const alive = () => {
    clearTimeout(timer)
    const due = Date.now() + wait
    // App 在后台时定时器会停住，回到前台才触发：迟到太多就重新计时，不算超时
    timer = setTimeout(() => Date.now() - due > 3000 ? alive() : ctrl.abort('timeout'), wait)
  }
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
    billed = json.usage ?? json.x_groq?.usage ?? billed
    const delta = json.choices?.[0]?.delta?.content
    if (delta) out.push(delta)
    const reason = json.choices?.[0]?.finish_reason
    if (reason) { finished = true; cut = reason === 'length' }
  }
  // 模型说完后主动断开，不再等接口关闭连接
  const end = new AbortController()
  const stop = () => end.abort()
  ctrl.signal.addEventListener('abort', stop)
  let problem: Error | undefined
  // 准备期间已经点了中断
  if (ctrl.signal.aborted) return ''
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
      try {
        const body = JSON.parse(raw), choice = body.choices?.[0]
        billed = body.usage
        cut = choice?.finish_reason === 'length'
        out.push(choice?.message?.content ?? '')
      } catch { /* 下面按无内容处理 */ }
    }
  } catch (e) {
    if (!finished && !problem && !ctrl.signal.aborted) problem = e as Error
  } finally {
    clearTimeout(timer!)
    ctrl.signal.removeEventListener('abort', stop)
    out.flush()
  }
  // 只要收到了内容就记账；接口没返回用量时按字数估算
  if (full) {
    const sent = messages.map(m => typeof m.content === 'string' ? m.content : m.content.map((p: any) => p.text ?? '').join('')).join('')
    const total = billed?.total_tokens
    await record(memberOf(from)?.id ?? from, total || estimate(sent) + estimate(full), !total, model)
  }
  // 工作模式半截的回答会变成残缺文件，接口报错就交给下一位
  if (storm === 'work' && problem && !finished) throw new Error(problem.message.split(apiKey).join('***'))
  // 已经收到的文字一律保留
  if (full) {
    if (ctrl.signal.reason === 'stop') return full
    if (storm !== 'report' && storm !== 'work') {
      // 模型没说完连接就断了：标明是半截回答。用户自己点的中断不标
      if (finished || !problem && ctrl.signal.reason !== 'timeout') return full
      const t = '\n\n' + CUT
      onDelta(t)
      return full + t
    }
    // 汇报和工作成果被模型输出上限截断时自动续写
    if (cut && prior.length + full.length < 200_000) {
      const more = await ask(from, ref, history, onDelta, ctrl, hint, storm, see, budget, prior + full)
        .catch(() => { const t = '\n\n（续写失败，内容可能不完整）'; onDelta(t); return t })
      return full + more
    }
    if (storm === 'report' && !finished && sse) { const t = '\n\n（连接中断，汇报可能不完整）'; onDelta(t); return full + t }
    return full
  }
  if (ctrl.signal.reason === 'stop') return ''
  if (ctrl.signal.reason === 'timeout') throw new Error(`超时：${wait / 1000} 秒没有回复`)
  // 模型拒收图片时，去掉图片重试
  if (see && /^HTTP (400|415|422|500)/.test(problem?.message ?? '') && /image|vision|modal|content|图/i.test(problem!.message) && !/context|too long|上下文/i.test(problem!.message)) {
    blind.add(key)
    if (mustSee) throw new Error('NOVISION')
    return ask(from, ref, history, onDelta, ctrl, hint, storm, false, budget, prior)
  }
  // 超出模型上下文：减半重试
  if (storm && storm !== 'work' && budget > 5_000 && /context|too long|maximum.*token|上下文/i.test(problem?.message ?? ''))
    return ask(from, ref, history, onDelta, ctrl, hint, storm, vision, budget / 2, prior)
  if (problem) throw new Error(problem.message.split(apiKey).join('***'))
  throw new Error('模型没有返回内容')
}

export async function reply(from: string, history: ChatMessage[], onDelta: (t: string) => void, notice: (t: string) => void, hint = '', storm?: Storm) {
  if (current) throw new Error('上一条回复还没结束')
  const ctrl = (current = new AbortController())
  try {
    const { models, backups, solo } = await load()
    // 常规模式用所属角色的模型
    const role = isSolo(from) ? memberOf(from)?.id ?? solo ?? '' : from
    const who = speakerName(from)
    if (!models[role]) throw new Error(`${who}还没选择模型，请到设置页选择并保存`)
    try { return await ask(from, models[role], history, onDelta, ctrl, hint, storm) }
    catch (e) {
      const spare = backups?.[role]
      if (!spare || ctrl.signal.aborted || !/^HTTP (429|5\d\d)/.test((e as Error).message)) throw e
      notice(`${who}的主模型暂时不可用，已切换备用模型`)
      return await ask(from, spare, history, onDelta, ctrl, hint, storm)
    }
  } finally { current = undefined }
}
