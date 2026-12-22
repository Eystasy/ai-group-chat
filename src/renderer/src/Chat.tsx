import Icon from './Icons'
import ModeMenu from './ModeMenu'
import { useEffect, useRef, useState } from 'react'
import Bubble from './Bubble'
import VoteCard from './VoteCard'
import Board from './Board'
import { VOTE } from '../../shared/vote'
import Actions from './Actions'
import Attachments from './Attachments'
import { readFile } from './attach'
import Files from './Files'
import Avatar from './Avatar'
import EmojiPicker from './EmojiPicker'
import { MEMBERS, isSolo, memberOf, type Attachment, type MemberId, type State, type StepView } from '../../shared/types'

interface Item { id: number; from: MemberId | 'user'; text: string; files?: Attachment[]; time: string; at: number; start?: number; seconds?: number }
const clock = (t = Date.now()) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const info = (id: string): { name: string; avatar?: number } | undefined => id === 'ai' ? { name: 'AI 助手' } : memberOf(id)

type Props = { session: string; title: string; members: MemberId[]; initial: State['messages']; onSent: () => void; onSettings: () => void; focus?: { pos: number; n: number } }

export default function Chat({ session, title, members, initial, onSent, onSettings, focus }: Props) {
  const [memo, setMemo] = useState<string>()
  const list = useRef<HTMLDivElement>(null)
  const [items, setItems] = useState<Item[]>(() => initial.map((m, i) =>
    ({ id: i + 1, from: m.from, text: m.text, files: m.files, time: clock(m.time), at: m.time })))
  const [redoing, setRedoing] = useState(0)
  const [party, setParty] = useState(0)
  const [files, setFiles] = useState<Attachment[]>([])
  const [problem, setProblem] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const [input, setInput] = useState('')
  const [minutes, setMinutes] = useState(10)
  const [status, setStatus] = useState<{ paused: boolean; reason: string; auth?: boolean; file?: boolean }>({ paused: true, reason: '' })
  // 按会话记住模式；没记录过时，已有群聊内容的旧会话仍按自由讨论打开
  const [mode, setMode] = useState(() => localStorage.getItem('mode:' + session)
    ?? (initial.some(m => m.from !== 'user' && !isSolo(m.from)) ? 'chat' : 'normal'))
  const normal = mode === 'normal'
  useEffect(() => localStorage.setItem('mode:' + session, mode), [mode])
  const [solo, setSolo] = useState<{ current: string; options: { value: string; label: string }[] }>()
  const [answering, setAnswering] = useState(false)
  async function loadSolo(pick?: string) {
    const r = await window.api.soloModels(pick)
    if (r.ok) setSolo(r.data)
    else setProblem(r.error)
  }
  useEffect(() => { if (normal) void loadSolo() }, [normal])
  const [host, setHost] = useState('')
  const storm = mode === 'storm' || mode === 'host'
  const [limit, setLimit] = useState(true)
  const [run, setRun] = useState<{ start: number; end: number; done?: boolean }>()
  const [job, setJob] = useState<{ elapsed: number; running: boolean; done: number; total: number; at: number; steps?: StepView[] }>()
  const [poll, setPoll] = useState<string[]>()
  const [voting, setVoting] = useState(false)
  const atBottom = useRef(true)
  const [seen, setSeen] = useState(initial.length)
  const [, tick] = useState(0)
  const bottom = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => window.api.onChat(e => {
    if (e.type === 'notice') return setProblem(e.text)
    if (e.type === 'work') return setJob({ ...e, at: Date.now() })
    if (e.type === 'storm') return setRun(old => e.end ? e : e.done && old ? { ...old, done: true } : undefined)
    if (e.type === 'user') atBottom.current = true
    if (e.type === 'status') return setStatus(e)
    setItems(list => {
      if (e.type === 'user') return [...list, { id: e.id, from: 'user', text: e.text, files: e.files, time: clock(), at: Date.now() }]
      if (e.type === 'start') return [...list, { id: e.id, from: e.from, text: '', time: clock(), at: Date.now(), start: Date.now() }]
      const done = (m: Item) => m.seconds ?? Math.floor((Date.now() - m.start!) / 1000)
      if (e.type === 'end' && !e.text) return list.filter(m => m.id !== e.id)
      return list.map(m => m.id !== e.id ? m
        : { ...m, seconds: done(m), text: e.type === 'delta' ? m.text + e.text : e.text })
    })
  }), [])
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(t) }, [])
  useEffect(() => {
    if (atBottom.current) { bottom.current?.scrollIntoView(); setSeen(items.length) }
  }, [items])
  // 从搜索结果跳转：滚到那条消息并高亮
  useEffect(() => {
    const el = focus && list.current?.querySelectorAll('.msg')[focus.pos]
    if (!el) return
    atBottom.current = false
    el.scrollIntoView({ block: 'center' }); el.classList.add('hit')
    const t = setTimeout(() => el.classList.remove('hit'), 2500)
    return () => { clearTimeout(t); el.classList.remove('hit') }
  }, [focus?.n])

  const left = run && !run.done ? Math.max(0, Math.ceil((run.end - Date.now()) / 1000)) : 0
  const percent = !run ? 0 : run.done ? 100 : Math.min(99, Math.floor((Date.now() - run.start) / (run.end - run.start) * 100))
  const summing = !!run && !run.done && left <= Math.min(120, (run.end - run.start) / 2000)
  const spent = !job ? 0 : Math.floor((job.elapsed + (job.running ? Date.now() - job.at : 0)) / 1000)
  const jobPercent = job?.total ? Math.round(job.done / job.total * 100) : 0
  function toBottom() { atBottom.current = true; setSeen(items.length); bottom.current?.scrollIntoView() }

  async function add(list: FileList) {
    setProblem('')
    for (const file of Array.from(list)) {
      try {
        const item = await readFile(file)
        setFiles(old => { if (old.length < 5) return [...old, item]; setProblem('一次最多 5 个附件'); return old })
      } catch (e) { setProblem((e as Error).message) }
    }
  }

  const later = (m: Item) => items.slice(items.indexOf(m) + 1).filter(x => x.from === m.from && x.text === m.text).length

  async function redo(m: Item) {
    setRedoing(m.id); setProblem('')
    const r = await window.api.regen(m.from, m.text, mode === 'toxic' || mode === 'praise' ? mode : undefined, later(m))
    if (r.ok) { setItems(list => list.map(x => x.id === m.id ? { ...x, text: r.data, at: Date.now() } : x)); onSent() }
    else setProblem(r.error)
    setRedoing(0)
  }

  async function vote() {
    const [question, ...options] = poll!
    setVoting(true); setProblem('')
    const r = await window.api.vote(question, options)
    setVoting(false)
    if (!r.ok) return setProblem(r.error)
    setPoll(undefined); setProblem(''); atBottom.current = true
    setItems(list => [...list, { id: -r.data.time, from: 'vote', text: r.data.text, time: clock(r.data.time), at: r.data.time }])
    onSent()
  }

  function post(text: string, sent: Attachment[] = []) {
    if (mode !== 'work') setJob(undefined)
    if (mode === 'praise') setParty(Date.now())
    if (normal) { setAnswering(true); setStatus({ paused: true, reason: '' }) }
    window.api.send(text, limit ? minutes : 0, storm, mode === 'host' ? hostId : normal || mode === 'work' || mode === 'toxic' || mode === 'praise' ? mode : undefined, sent).then(r => {
      if (!r.ok) setProblem(r.error)
      setAnswering(false); onSent()
    })
  }

  function change(v: string) { setInput(v); window.api.typing(!!v.trim()) }
  const joined = MEMBERS.filter(m => m.enabled && !m.deleted && members.includes(m.id))
  const hostId = joined.some(m => m.id === host) ? host : joined[0]?.id

  // 插到光标处，插完回到输入框
  function insert(x: string) {
    const el = box.current!, start = el.selectionStart, end = el.selectionEnd
    change(input.slice(0, start) + x + input.slice(end))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + x.length, start + x.length) })
  }

  function send() {
    const text = input.trim()
    if (redoing || voting || answering || (!text && !files.length)) return
    setInput(''); setFiles([]); setProblem(''); post(text || '请看附件', files)
  }

  // 可能是 PASS 的半截内容先不显示
  const visible = (m: Item) => m.from !== 'user' && !isSolo(m.from) && 'PASS'.startsWith(m.text.trim().toUpperCase()) ? '' : m.text

  return (
    <section className="chat">
      <header>
        <h1>{title}</h1>
        <div className="faces">{!normal && joined.slice(0, 4).map(m => <span key={m.id} title={m.name}><Avatar i={m.avatar} size={28} /></span>)}{!normal && joined.length > 4 && <b>+{joined.length - 4}</b>}</div>
        <ModeMenu value={mode} onChange={setMode} />
        {normal && (
          <select aria-label="回答角色" className="solo" value={solo?.current ?? ''} onFocus={() => void loadSolo()} onChange={e => void loadSolo(e.target.value)}>
            {!solo?.options.length && <option value="">请先给角色选模型</option>}
            {solo?.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        )}
        {mode === 'host' && (
          <label>主持人<select value={hostId} onChange={e => setHost(e.target.value)}>
            {joined.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select></label>
        )}
        {mode !== 'work' && !normal && (
          <label className={limit ? 'pill timer on' : 'pill timer'}><input type="checkbox" checked={limit} onChange={e => setLimit(e.target.checked)} /><Icon n="clock" />限时
            <input type="number" min={1} max={storm ? 60 : 30} disabled={!limit} value={minutes} onChange={e => setMinutes(Number(e.target.value))} />分钟</label>
        )}
        <button className="pill" onClick={() => memo !== undefined ? setMemo(undefined) : void window.api.summary().then(r => r.ok ? setMemo(r.data) : setProblem(r.error))}><Icon n="note" />摘要</button>
        {run && !run.done && !summing && <button className="pill" onClick={() => window.api.control('finish')}>结束并汇总</button>}
      </header>
      {memo !== undefined && <pre className="memo">{memo || '本会话还没有摘要'}</pre>}
      {job?.steps && job.steps.length > 0 && <Board steps={job.steps} />}
      <div ref={list} className="messages" onScroll={e => {
        const el = e.currentTarget
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 20
        if (atBottom.current) setSeen(items.length)
      }}>
        {!items.length && (
          <div className="empty">
            <div className="hero"><Icon n="chat" /></div>
            <p>{normal ? '有什么可以帮你？' : '抛个话题，群友们就聊起来了'}</p>
            {[['🍜', '今天吃什么？'], ['🧭', '周末去哪儿玩？'], ['🎬', '推荐一部电影吧']].map(([i, t]) =>
              <button key={t} onClick={() => post(t)}>{i} {t}</button>)}
          </div>
        )}
        {items.map(m => (
          <div key={m.id} className={m.from === 'user' ? 'msg mine' : 'msg'}>
            {m.from === 'ai' ? <span className="avatar solo-face">AI</span> : <Avatar i={m.from === 'user' ? 0 : info(m.from)?.avatar} />}
            <div className="body">
              <small>{info(m.from)?.name ?? (m.from === 'vote' ? '投票' : '我')} · {m.time}</small>
              {m.start !== undefined && (
                <small className="think">{m.seconds === undefined
                  ? `思考中 ${Math.floor((Date.now() - m.start) / 1000)} 秒` : `思考了 ${m.seconds} 秒`}</small>
              )}
              {visible(m) && (m.from === 'vote' && m.text.startsWith(VOTE) ? <VoteCard text={m.text} /> : <Bubble text={visible(m)} />)}
              <Attachments files={m.files ?? []} />
              {redoing === m.id && <small>重新生成中…</small>}
              {visible(m) && <Actions key={m.text} text={m.text} at={m.at} mine={m.from === 'user' || m.from === 'vote'} busy={!!redoing} onRedo={() => void redo(m)}
                onFork={() => void window.api.fork(m.from, m.text, later(m)).then(r => r.ok ? onSent() : setProblem(r.error))} />}
              {(m.start === undefined || m.seconds !== undefined) && /```|~~~/.test(m.text) && <Files text={m.text} />}
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      {items.length > seen && <button className="unread" onClick={toBottom}>↓ {items.length - seen} 条新消息</button>}
      <p className="status" aria-live="polite">{status.reason}
        {status.auth && <button onClick={onSettings}>去设置</button>}
        {status.file && <button onClick={() => window.api.showReport()}>打开所在文件夹</button>}
        {!status.paused && input.trim() && '（你正在输入，下一条暂缓）'}</p>
      {party > 0 && (
        <div key={party} className="party" aria-hidden="true">
          {Array.from({ length: 24 }, (_, i) => <i key={i} style={{ left: `${(i * 41) % 100}%`, animationDelay: `${(i % 8) / 8}s` }}>{['🎉', '👑', '🌟', '💐', '👏', '🏆'][i % 6]}</i>)}
        </div>
      )}
      {mode === 'praise' && (
        <div className="quick">
          {['夸夸我！', '再夸我，换个花样', '夸我帅', '夸我厉害', '祝我成功'].map(t =>
            <button key={t} disabled={!!redoing} onClick={() => post(t)}>{t}</button>)}
        </div>
      )}
      <div className="composer" onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); void add(e.dataTransfer.files) }}>
        <Attachments files={files} onRemove={i => setFiles(files.filter((_, n) => n !== i))} />
        {problem && <small role="alert">{problem}</small>}
        {poll && (
          <div className="ballot">
            {poll.map((v, i) => <input key={i} value={v} disabled={voting} placeholder={i ? `方案 ${'ABCD'[i - 1]}${i > 2 ? '（可不填）' : ''}` : '投票的问题'}
              onChange={e => setPoll(poll.map((x, n) => n === i ? e.target.value : x))} />)}
            <div className="actions">
              <button disabled={voting || !poll[0].trim() || poll.slice(1).filter(x => x.trim()).length < 2} onClick={() => void vote()}>{voting ? '投票中…' : '开始投票'}</button>
              <button onClick={() => { if (voting) void window.api.control('interrupt'); else setPoll(undefined) }}>取消</button>
            </div>
          </div>
        )}
        <input ref={picker} type="file" multiple hidden onChange={e => { void add(e.target.files!).then(() => { e.target.value = '' }) }} />
        {!normal && input.endsWith('@') && (
          <div className="actions">
            {joined.map(m => <button key={m.id} onClick={() => change(input + m.name + ' ')}>{m.name}</button>)}
          </div>
        )}
        <textarea ref={box} rows={3} value={input} placeholder="说点什么… Enter 发送，Shift+Enter 换行"
          onChange={e => change(e.target.value)}
          onPaste={e => { if (e.clipboardData.files.length) { e.preventDefault(); void add(e.clipboardData.files) } }}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
          }} />
        <div className="tools">
          {!normal && <button title="指定成员" onClick={() => change(input + '@')}><Icon n="at" />提问</button>}
          <EmojiPicker onPick={insert} />
          {mode !== 'work' && !normal && <button title="发起投票" onClick={() => setPoll(poll ?? ['', '', '', '', ''])}><Icon n="vote" />投票</button>}
          <button title="上传图片、文本、PDF、Word、Excel（也可拖入、粘贴）" onClick={() => picker.current!.click()}><Icon n="clip" />附件</button>
          <span className="spacer" />
          {!normal && <button disabled={!items.length || summing} onClick={() => window.api.control(status.paused ? 'resume' : 'pause')}>
            <Icon n={status.paused ? 'play' : 'pause'} />{status.paused ? '继续' : '暂停'}</button>}
          <button disabled={summing} onClick={() => window.api.control('interrupt')}><Icon n="stop" />中断</button>
          <button disabled={!items.length} onClick={() => { if (window.confirm('清空本会话记录？')) { window.api.control('clear'); setItems([]); setJob(undefined); onSent() } }}><Icon n="trash" />清空</button>
          <button className="primary" disabled={!!redoing || voting || answering || (!input.trim() && !files.length)} onClick={send}><Icon n="send" />发送</button>
        </div>
        {run && (
          <div className="progress">
            <span>{run.done ? '讨论已完成' : `${summing ? '汇总中' : '进行中'} ${isFinite(left) ? `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}` : '（不限时）'}`}</span>
            {(run.done || isFinite(run.end)) && <><progress max={100} value={percent} /><span>{percent}%</span></>}
          </div>
        )}
        {job && (
          <div className="progress">
            <span>{!job.total ? '分配任务中' : job.done === job.total ? (job.running ? '汇总打包中' : jobPercent + '% 步骤完成') : `第 ${job.done + 1}/${job.total} 步`} {String(Math.floor(spent / 60)).padStart(2, '0')}:{String(spent % 60).padStart(2, '0')}</span>
            <progress max={100} value={jobPercent} />
            <span>{jobPercent}%</span>
          </div>
        )}
      </div>
    </section>
  )
}
