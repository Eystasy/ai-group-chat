import { fileBlocks, type FileBlock } from '../shared/blocks'
import { MEMBERS, type Attachment, type ChatEvent, type ChatMessage, type MemberId } from '../shared/types'

export interface Step { name: string; who: MemberId; out: string }
interface Deps {
  speak(id: MemberId, h: ChatMessage[], onDelta: (t: string) => void, hint: string, mode: 'work'): Promise<string>
  abort(): void
  members(): Promise<MemberId[]>
  emit(e: ChatEvent): void
  save(from: string, text: string, files?: Attachment[]): void
  project(): void
  write(files: FileBlock[]): Promise<{ dir: string; saved: string[] }>
  deliver(task: string, steps: Step[], summary: string): Promise<string>
}
const nameOf = (id: string) => MEMBERS.find(m => m.id === id)?.name ?? ''

// 工作模式：经理拆步骤 → 用户分工 → 按步执行（可退回返工）→ 经理汇总交付
export function createWork({ speak, abort, members, emit, save, deliver, project, write }: Deps) {
  let phase: '' | 'plan' | 'run' = '', task = '', i = 0, rework = 0, seq = 1_000_000, gen = 0
  let files: Attachment[] = []
  let steps: Step[] = [], notes: string[] = [], paused = false, busy = false, cut = false
  const status = (reason: string, file = false) => emit({ type: 'status', paused, reason, file })
  const stop = (reason: string) => { paused = true; status(reason) }

  // 指定的人没反应就按成员顺序轮流代替
  async function say(who: MemberId, hint: string) {
    const ids = await members(), g = gen
    const order = [...new Set([who, ...ids])].filter(x => ids.includes(x))
    for (const [n, from] of order.entries()) {
      const id = ++seq
      cut = false
      emit({ type: 'start', id, from })
      let text = '', error = ''
      try { text = await speak(from, files.length ? [{ from: 'user', text: '', files, mustSee: n < order.length - 1 && files.some(f => f.kind === 'image') }] : [], t => emit({ type: 'delta', id, text: t }), hint, 'work') }
      catch (e) { error = (e as Error).message }
      const drop = g !== gen || cut || !text
      emit({ type: 'end', id, text: drop ? '' : text })
      if (g !== gen || cut) return null
      if (text) { save(from, text); return text }
      status(`${nameOf(from)}没有反应，换人接手（${error === 'NOVISION' ? '模型不支持看图' : error}）`)
    }
    stop('所有成员都调用失败，点“继续”重试')
    return null
  }

  let ms = 0, since = 0, handed = 0, fixing = -1
  // 正计时只累计实际工作时间，进度按完成步骤数计算
  function tick(running: boolean) {
    const now = Date.now()
    if (since) ms += now - since
    since = running ? now : 0
    emit({ type: 'work', elapsed: ms, running, done: i, total: steps.length, steps: steps.map((s, n) => ({
      name: s.name, owner: nameOf(s.who), status: n === fixing ? '返工' as const : n < i ? '完成' as const : n === i ? '进行中' as const : '待做' as const })) })
  }

  // 项目经理拆分并分配任务；代码保证先一人一个，任务多于人数才重复
  async function assign() {
    const ids = await members()
    const list = MEMBERS.filter(m => ids.includes(m.id)).sort((a, b) => b.name.length - a.name.length)
    for (let n = 0; n < 2 && !paused; n++) {
      const reply = await say(ids[0], `你是项目经理，全权负责分工，不需要用户确认。任务：${task}\n${notes.join('\n')}\n按实际流程拆成 4～6 个步骤并分配，优先一人一个任务，任务多于人数才重复。每步单独一行，严格用格式：步骤1：步骤名@成员名（换行写步骤2）。可选成员：${list.map(m => m.name).join('、')}。分配完直接开工。`)
      if (!reply) return
      const found = [...reply.matchAll(/^[\s*#>-]*步骤\s*\d+\s*\**\s*[:：.、]\s*(.+?)\s*@(.+)$/gm)].slice(0, 6)
      if (found.length < 2) continue
      const load = new Map(ids.map(id => [id, 0]))
      steps = found.map(f => {
        let who = list.find(m => f[2].startsWith(m.name))?.id
        const min = Math.min(...load.values())
        if (!who || load.get(who)! > min) who = ids.find(id => load.get(id) === min)!
        load.set(who, min === load.get(who) ? min + 1 : load.get(who)!)
        return { name: f[1].replace(/\*/g, ''), who, out: '' }
      })
      // 若代码调整过分配，向用户说明最终分工
      status(`最终分工：${steps.map(x => `${x.name}→${nameOf(x.who)}`).join('，')}`)
      phase = 'run'; i = rework = handed = 0
      return
    }
    if (!paused) stop('项目经理没有按格式分配，点“继续”重试')
  }
  const SOURCE = /\.(pyw?|m?js|tsx?|jsx|html|java|cpp|c|go|rs)$/i
  const have = new Map<string, string>()
  let retry = 0, asked = false
  const isCode = (n: string) => /代码|编码|编写|实现|程序|开发/.test(n) && !/文档|需求|设计|测试/.test(n)

  // 代码一写出来就落盘
  async function keep(text: string) {
    const files = fileBlocks(text).map(f => f.guessed ? { ...f, path: `未命名/步骤${i + 1}-${f.path}` } : f)
    if (!files.length) return
    const { dir, saved } = await write(files)
    for (const f of files) if (saved.includes(f.path)) have.set(f.path.replace(/\\/g, '/'), f.body)
    status(`已保存 ${saved.length}/${files.length} 个文件到：${dir}`, true)
  }
  // 脚本或网页里引用了、但没有交付的源文件
  function missing() {
    const names = new Set([...have.keys()].map(p => p.split('/').pop()))
    const refs = [...have].filter(([p]) => /\.(bat|cmd|sh|ps1|html)$/i.test(p))
      .flatMap(([, body]) => Array.from(body.matchAll(/(?:^|[^:\/\w.-])([\w.\\\/-]+\.(?:py|js|css))\b/g), m => m[1]))
    return [...new Set(refs.filter(r => !names.has(r.split(/[\\/]/).pop())))]
  }

  async function run() {
    if (busy) return
    busy = true
    const g = gen
    let force = false
    tick(true)
    if (phase === 'plan') await assign()
    if (g === gen) tick(!paused && phase === 'run')
    while (!paused && phase === 'run' && g === gen) {
      const ids = await members(), s = steps[i]
      const ctx = `项目任务：${task}\n分工：${steps.map((x, n) => `${n + 1}.${x.name}（${nameOf(x.who)}）`).join('，')}\n${notes.join('\n')}\n已完成成果：\n${steps.slice(0, i).map(x => `## ${x.name}（${nameOf(x.who)}）\n${x.out}`).join('\n\n')}\n\n`
      if (!s) {
        const lost = missing()
        if (lost.length && !asked) {
          asked = true
          const owner = (steps.find(x => isCode(x.name)) ?? steps[steps.length - 1]).who
          const extra = await say(owner, ctx + `脚本引用了这些文件但没有交付：${lost.join('、')}。请逐个用 \`\`\`语言 path=相对路径 给出完整内容。`)
          if (!extra) break
          await keep(extra)
          steps[steps.length - 1].out += '\n\n' + extra
          continue
        }
        const sum = await say(ids[0], ctx + `你是项目经理。实际已保存的文件：${[...have.keys()].join('、') || '无'}。${lost.length ? `仍缺少：${lost.join('、')}，必须如实说明。` : ''}请按这份清单写交付说明：成果概览、使用方法、遗留问题、尚未实际运行验证的部分。不要贴代码。`)
        if (!sum) break
        try { status(`项目完成，已保存到：${await deliver(task, steps, sum)}`, true); phase = '' }
        catch (e) { stop(`保存失败：${(e as Error).message}`) }
        break
      }
      // 交接由项目经理完成
      if (handed !== i + 1) {
        const note = await say(ids[0], ctx + `你是项目经理。用 1～3 句话把第 ${i + 1} 步“${s.name}”交接给${nameOf(s.who)}：说明上一步情况和本步要点。分工已定，不要改动，不要自己做这一步。`)
        if (!note) break
        handed = i + 1
        notes.push(`项目经理交接（第${i + 1}步）：${note}`)
        continue
      }
      status(`第 ${i + 1}/${steps.length} 步：${s.name}（${nameOf(s.who)}）`)
      const out = await say(s.who, ctx + `你负责“${s.name}”。先检查前面成果。${force ? '不要再退回，直接完成本步，遗留问题写在末尾。' : '只有发现影响你工作的实质问题时，整条回复只写“问题@负责人名字：问题说明”；没问题就不用提。'}否则直接输出本步完整成果。代码文件必须用 \`\`\`语言 path=相对路径 的代码块给出完整内容；只展示修改片段时不要标 path。`)
      if (!out) break
      const m = out.trim().match(/^问题\s*@([^：:，,\s]+)/)
      if (m && !force) {
        const k = steps.slice(0, i).map(x => nameOf(x.who)).lastIndexOf(m[1])
        if (k < 0 || rework >= 2) { force = true; continue }
        rework++; fixing = k; tick(true)
        const fixed = await say(steps[k].who, ctx + `${nameOf(s.who)}指出你负责的“${steps[k].name}”有问题：${out}\n请输出修订后的完整成果。代码块格式同前。`)
        if (!fixed) break
        steps[k].out = fixed
        await keep(fixed)
        fixing = -1; tick(true)
        continue
      }
      await keep(out)
      if (isCode(s.name) && ![...have.keys()].some(p => SOURCE.test(p))) {
        if (retry++ < 2) { notes.push(`第${i + 1}步没有交付任何源代码文件，必须给出完整代码，格式：\`\`\`python path=src/文件名.py`); continue }
        stop('编写代码的步骤没有产出代码文件，可换模型后点“继续”'); retry = 0; break
      }
      retry = 0
      s.out = out; i++; rework = 0; force = false; tick(true)
    }
    if (g === gen) { busy = false; tick(false) }
  }

  return {
    active: () => phase !== '',
    reset() { gen++; phase = ''; busy = false; fixing = -1; notes = []; since = 0 },
    async send(text: string, added: Attachment[] = []) {
      files = phase ? [...files, ...added] : added
      emit({ type: 'user', id: ++seq, text, files: added }); save('user', text, added)
      paused = false; status('')
      if (phase) notes.push(`用户补充要求：${text}`)
      else { task = text; notes = []; steps = []; i = ms = since = 0; fixing = -1; phase = 'plan'; have.clear(); asked = false; retry = 0; project() }
      void run()
    },
    control(cmd: string) {
      if (cmd === 'pause') stop('已暂停，当前这条说完后停下')
      else if (cmd === 'interrupt') { cut = true; abort(); stop('已中断，点“继续”重做当前步骤') }
      else if (cmd === 'resume') { paused = false; status(''); void run() }
    }
  }
}
