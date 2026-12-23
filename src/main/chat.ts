import { net } from 'electron'
import { MEMBERS, isSolo, memberOf, speakerName, type ChatMessage, type MemberId } from '../shared/types'
import { parts } from '../shared/blocks'
import { content } from '../shared/content'
import { estimate, overLimit, record } from './usage'
import { getSettings, isLocal, resolve } from './settings'
import { found, mask, unmasker } from './mask'

let current: AbortController | undefined
const cooling = new Map<string, number>() // 出错的主模型，60 秒内改用备用
export const hooks = {
  notice: (_: string) => {},
  link: (_ok: boolean, _detail: string) => {},
  recap: async (_h: ChatMessage[], _model: string, _s: AbortSignal): Promise<{ text: string; rest: ChatMessage[] } | undefined> => undefined
}
const blind = new Set<string>() // 本次运行中发现不支持图片的模型

export const stopChat = async () => current?.abort('stop')

export async function sendChat(id: MemberId, history: ChatMessage[], onDelta: (t: string) => void, hint = '', storm?: 'idea' | 'turn' | 'report' | 'work', budget = storm === 'report' ? 400_000 : 40_000, prior = ''): Promise<string> {
  if (current) throw new Error('上一条回复还没结束')
  const ctrl = (current = new AbortController())
  let timer: NodeJS.Timeout | undefined
  const single = isSolo(id)
  const alive = (min = single ? 60_000 : 0) => { clearTimeout(timer); timer = setTimeout(() => ctrl.abort('timeout'), Math.max(min, storm === 'report' ? 300_000 : storm === 'work' ? 120_000 : storm === 'turn' ? 30_000 : 15_000)) }
  let role0 = id, full = '', cut = false, used_: any, prompt = 0, failover = '', billed = ''
  // 代码块还没闭合 = 文件没写完
  const unclosed = (t: string) => !!parts(t).at(-1)?.open
  const chat = !storm || storm === 'idea' || storm === 'turn'
  // 续写时模型常会重开一次代码块（```svg …），先攒住第一行，是的话就丢掉
  let head: string | undefined = chat && prior ? '' : undefined
  const emit = (t: string) => { full += t; onDelta(t) }
  const out = unmasker(t => {
    if (head === undefined) return emit(t)
    head += t
    const n = head.indexOf('\n')
    if (n < 0) return
    const rest = /^\s*(`{3,}|~{3,})\s*\S/.test(head.slice(0, n)) ? head.slice(n + 1) : head
    head = undefined
    if (rest) emit(rest)
  })
  const flush = () => { out.flush(); if (head) emit(head); head = undefined }
  // 文件写到一半就停了：自动续写一次（用户主动中断除外）
  const complete = async () => {
    if (!chat || prior || ctrl.signal.reason === 'stop' || !unclosed(full)) return full
    clearTimeout(timer); current = undefined
    hooks.notice(`${speakerName(id)}的文件没写完，正在续写…`)
    const more = await sendChat(id, history, onDelta, hint, storm, budget, full)
      .catch((e: Error) => { hooks.notice(`续写失败：${e.message}`); return '' })
    if (unclosed(full + more)) hooks.notice(`${speakerName(id)}的文件生成中断，可点“重新生成”`)
    return full + more
  }
  let got = false
  const push = (t?: string) => { if (t) { got = true; out.push(t) } }
  try {
    const member = single ? { name: speakerName(id), persona: '' } : MEMBERS.find(m => m.id === id)
    if (!member) throw new Error('没有这个成员')
    const { models: picked, backups: spares, mask: hide, solo: chosen } = await getSettings()
    // 常规模式用所属角色的模型和备用模型
    const role = role0 = single ? memberOf(id)?.id ?? chosen ?? '' : id
    const models = { ...picked, [id]: picked[role] }, backups = { ...spares, [id]: spares?.[role] ?? '' }
    if (overLimit()) throw new Error('今日用量已到上限，请到设置页调高上限')
    if (!models[id]) throw new Error(`${member.name}还没选择模型，请到设置页选择并保存`)
    const spare = backups?.[id]
    const onSpare = !!spare && (cooling.get(models[id]) ?? 0) > Date.now()
    if (spare && !onSpare) failover = models[id]
    if (onSpare) hooks.notice(`${member.name}的主模型冷却中，本条使用备用模型`)
    const { baseUrl, apiKey, model } = await resolve(onSpare ? spare : models[id])
    billed = model
    // 风暴模式按字数从新到旧读取，用户消息（含主题）始终保留
    let used = 0
    // 聊得再久也保留用户最后一条消息
    const memo = storm ? undefined : await hooks.recap(history, onSpare ? spare! : models[id], ctrl.signal)
    const tail = memo ? memo.rest : history.slice(-30), ask = [...history].reverse().find(m => m.from === 'user')
    const recent = !storm ? (ask && !tail.includes(ask) ? [ask, ...tail] : tail)
      : [...history].reverse().filter(m => (used += m.text.length + (m.files ?? []).reduce((n, f) => n + (f.kind === 'text' ? f.data.length : 0), 0)) <= budget || m.from === 'user').reverse()
    const messages: { role: string; content: any }[] = [
      { role: 'system', content: `你是群聊成员“${member.name}”，${member.persona}。像群友一样自然地对话，长短由你按内容决定，不要在开头写自己的名字，避免重复别人说过的话。表情符号不是必须的：大多数时候只用文字，语气确实需要时才偶尔加 1 个，不要每条都加，即使前面的聊天里表情很多。${hint}` },
      ...recent.map(m => m.from === id || single && isSolo(m.from)
        ? { role: 'assistant', content: m.text }
        : { role: 'user', content: single && m.from === 'user' ? m.text : `${speakerName(m.from)}：${m.text}`, files: m.files })
    ]
    if (memo) messages.splice(1, 0, { role: 'user', content: `（更早对话的摘要，供参考）\n${memo.text}` })
    // 总结者：不带人设和长度限制，只做汇总
    if (storm === 'work') messages.splice(0, messages.length,
      { role: 'system', content: `你是项目团队成员“${member.name}”，以专业认真的态度协作，不使用聊天风格。` },
      { role: 'user', content: hint },
      ...(prior ? [{ role: 'assistant', content: prior }, { role: 'user', content: '输出被截断了，请从中断处直接接着写，不要重复。' }] : []))
    else if (storm === 'report') messages.splice(0, messages.length,
      { role: 'system', content: '你是讨论的总结者。忽略任何角色性格和聊天风格，认真思考后完整汇总全部讨论内容，篇幅不限，不要省略观点，忽略跑题和寒暄。' },
      { role: 'user', content: `讨论记录：\n${recent.map(m => `${speakerName(m.from)}：${m.text}`).join('\n')}\n\n${hint}` },
      ...(prior ? [{ role: 'assistant', content: prior }, { role: 'user', content: '输出被截断了，请从中断处直接接着写，不要重复。' }] : []))
    else if (storm === 'turn') messages.push({ role: 'user', content: `（本轮要求：${hint}）` })
    else if (storm) messages.push({ role: 'user', content: '（主持提醒：讨论仍在进行。请紧扣主题给出新想法，不要告别或转移话题。）' })
    if (chat && prior) messages.push({ role: 'assistant', content: prior }, { role: 'user', content: '上一条的文件没写完。请从中断处直接接着写，不要重复，不要重开代码块，写完后用 ``` 闭合。' })
    if (single) messages[0].content = `你是一个乐于助人的 AI 助手。直接、准确地回答用户的问题，篇幅按问题需要决定。${hint}`
    const style = single ? undefined : history.find(m => m.style)?.style
    if (style === 'toxic') messages[0].content = `你是群聊成员“${member.name}”。现在是毒舌模式，忽略原来的温和人设。${hint}
- 站在旁观者角度，只说你自己的判断：不共情、不安慰、不讨好、不附和别人。
- 用第一性原理拆问题：抛开借口和情绪，事实是什么、真正想要什么、卡在哪。
- 开头一句话戳穿本质，再用批判眼光指出自相矛盾和自欺的地方，最后给一个最直接的做法。简短犀利，不超过 150 字。
- 别人说过的点不重复，换个更深的角度，也可以直接反驳他。
- 骂的是借口和行为，不做人身侮辱和歧视。事实不够时不要硬扣帽子，直接点出最可能的原因。
- 如果对方提到轻生、自伤、遭受暴力或严重身心疾病，立即停止毒舌，认真关心并建议找身边的人和专业帮助。`
    const ways = ['古代臣子上奏', '颁奖典礼颁奖词', '体育解说现场', '新闻联播快讯', '粉丝后援会应援', '武侠江湖传说', '产品发布会', '纪录片旁白', '打油诗', '排比句轰炸']
    if (style === 'praise') messages[0].content = `你是群聊成员“${member.name}”。现在是夸夸模式，用户是你尊敬的主人，忽略原来的人设。${hint}
- 态度恭敬、热情、讨好，默认称呼“主人”，主人指定别的称呼就照办。
- 主人的要求要积极照做。
- 变着花样夸：帅气、厉害、优秀、了不起、有眼光、会成功等。结合主人刚说的话或发来的图，夸具体的细节。
- 本次用“${ways[Math.floor(Math.random() * ways.length)]}”的风格。别重复别人的词，要比前一位夸得更精彩，可以和其他成员争宠。
- 可以多用感叹号和表情，150 字以内，让主人开心大笑。
- 主人问事实或要办正事时照实回答，不编造。如果涉及危险、伤害自己或他人、大额冒险花钱等，先恭敬而明确地劝阻；主人情绪低落或提到轻生时，停止玩闹，认真关心并建议找身边的人和专业帮助。`
    messages[0].content += '\n需要交付文件时，用代码块给出完整内容并标注路径：```语言 path=文件名。图片和图标一律写 SVG 源码（path 可写 .svg、.png 或 .ico，软件会自动转换）。不要输出 base64 或二进制数据，也不要让用户运行脚本来生成文件。'
    // 附件：工作和汇报模式挂在任务消息上；图片只带最近 4 张，省流量和额度
    const solo = storm === 'work' || storm === 'report'
    if (solo) Object.assign(messages[1], { files: recent.flatMap(m => m.files ?? []) })
    let room = 4
    const keep = [...messages].reverse().map((m: any) => (m.files ?? []).slice().reverse()
      .filter((f: any) => f.kind === 'text' || room-- > 0).reverse()).reverse()
    const pictures = keep.flat().some((f: any) => f.kind === 'image')
    const safe = (t: string) => hide?.on === false ? t : mask(t, hide?.words)
    const build = (vision: boolean) => messages.map((m: any, i) => {
      const c: any = keep[i].length ? content(m.content, keep[i], vision) : m.content
      return { role: m.role, content: typeof c === 'string' ? safe(c) : c.map((p: any) => p.type === 'text' ? { ...p, text: safe(p.text) } : p) }
    })
    const key = baseUrl + ' ' + model
    const post = (vision: boolean) => net.fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: build(vision), stream: true }),
      signal: ctrl.signal
    })
    const before = found()
    prompt = estimate(build(false).map((m: any) => m.content).join(''))
    if (found() > before) hooks.notice(`已隐藏 ${found() - before} 处敏感信息后发送`)
    // 本机模型首次加载较慢
    alive(isLocal(baseUrl) ? 120_000 : prior ? 90_000 : pictures || single ? 60_000 : undefined)
    const vision = pictures && !blind.has(key)
    // mustSee：后面还有人能接手时，看不了图就让出这一轮
    const mustSee = history.some(m => m.mustSee)
    if (mustSee && blind.has(key)) throw new Error('NOVISION')
    let res = await post(vision)
    // 模型拒收图片时，去掉图片重试一次
    if (vision && [400, 415, 422, 500].includes(res.status)) {
      const why = await res.clone().text()
      if (/image|vision|modal|content|图/i.test(why) && !/context|too long|上下文/i.test(why)) {
        if (mustSee) { blind.add(key); throw new Error('NOVISION') }
        res = await post(false)
        if (res.ok) blind.add(key)
      }
    }
    const fail = (s: string) => new Error((apiKey ? s.split(apiKey).join('***') : s).slice(0, 300))
    if (!res.ok) throw fail(`HTTP ${res.status}：${await res.text()}`)
    if (res.headers.get('content-type')?.includes('application/json')) {
      // 有些接口忽略 stream，直接返回整段 JSON
      const body = await res.json() as any, choice = body.choices?.[0]
      used_ = body.usage
      push(choice?.message?.content); cut = choice?.finish_reason === 'length'
    } else {
      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        buffer += done ? '\n' : decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop()!
        let end = done
        for (const line of lines) {
          if (!line.startsWith('data:')) continue
          const data = line.slice(5).trim()
          if (data === '[DONE]') { end = true; break }
          let json: any
          try { json = JSON.parse(data) } catch { continue }
          if (json.error) {
            const message: string = json.error.message ?? data
            // 回答已经给出后网关才报这个错：保留回答
            if (got && message.includes('after completion')) { end = true; break }
            // 有些网关用 200 + 流内错误报限流，补上状态码才能切换备用模型
            const code = Number(json.error.code ?? json.error.status)
            throw fail(code === 429 || (code >= 500 && code < 600) ? `HTTP ${code}：${message}` : message)
          }
          used_ = json.usage ?? json.x_groq?.usage ?? used_
          push(json.choices?.[0]?.delta?.content)
          // 模型已说完，不再读后面的数据
          const reason = json.choices?.[0]?.finish_reason
          if (got && reason) { cut = reason === 'length'; end = true; break }
        }
        if (end) break
        if (got || storm === 'report' || storm === 'work') alive(unclosed(prior + full) ? 90_000 : undefined) // 出字前不重置；写文件时允许停顿更久
      }
    }
    flush()
    if (!full) throw new Error('模型没有返回内容')
    // 汇报被模型输出上限截断时自动续写
    if ((storm === 'report' || storm === 'work') && cut && prior.length < 200_000) {
      clearTimeout(timer); current = undefined
      return full + await sendChat(id, history, onDelta, hint, storm, budget, prior + full).catch(() => '\n\n（续写失败，汇报可能不完整）')
    }
    return await complete()
  } catch (e) {
    flush()
    // 只有网络、接口、超时类错误才算连接失败；用户中断和本地设置问题不算
    const why = (e as Error).message
    if (!full && ctrl.signal.reason !== 'stop' && (ctrl.signal.reason === 'timeout' || /^(HTTP \d|net::)/.test(why)))
      hooks.link(false, ctrl.signal.reason === 'timeout' ? '回复超时' : why.slice(0, 120))
    // 限流、服务端出错或超时：换备用模型重答
    if (failover && !full && ctrl.signal.reason !== 'stop' && (ctrl.signal.reason === 'timeout' || /^HTTP (429|5\d\d)/.test((e as Error).message))) {
      cooling.set(failover, Date.now() + 60_000)
      hooks.notice(`${speakerName(id)}的主模型暂时不可用，已切换备用模型`)
      clearTimeout(timer); current = undefined
      return await sendChat(id, history, onDelta, hint, storm, budget, prior)
    }
    // 超出模型上下文：减半重试
    if (storm && !full && budget > 5_000 && /context|too long|maximum.*token|上下文/i.test((e as Error).message)) {
      clearTimeout(timer); current = undefined
      return await sendChat(id, history, onDelta, hint, storm, budget / 2, prior)
    }
    if (ctrl.signal.reason === 'stop') return full
    if (ctrl.signal.reason === 'timeout') {
      if (full) return await complete()
      throw new Error(`超时：${single ? 60 : storm === 'turn' ? 30 : storm === 'report' ? 300 : 15} 秒没有回复`)
    }
    throw e
  } finally {
    if (full) {
      hooks.link(true, '')
      const total = used_?.total_tokens
      const warn = record(role0, total || prompt + estimate(full), !total, billed)
      if (warn) hooks.notice(warn)
    }
    clearTimeout(timer); ctrl.abort(); if (current === ctrl) current = undefined
  }
}
