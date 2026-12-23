import Icon from './Icons'
import ModeMenu from './ModeMenu'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Message, { type Item } from './Message'
import Board from './Board'
import { VOTE } from '../../shared/vote'
import { ago } from './Actions'
import Attachments from './Attachments'
import { readFile } from './attach'
import Avatar from './Avatar'
import EmojiPicker from './EmojiPicker'
import { yuan } from './money'
import ViewSettings, { loadView, viewStyle } from './ViewSettings'
import { MEMBERS, isSolo, type Attachment, type MemberId, type Link, type State, type StepView } from '../../shared/types'

const clock = (t = Date.now()) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

type Props = { session: string; title: string; members: MemberId[]; initial: State['messages']; onSent: () => void; onSettings: () => void; focus?: { pos: number; n: number }; visible: boolean; onBusy: (busy: boolean) => void; onNewMode: (mode: string) => void }

export default function Chat({ session, title, members, initial, onSent, onSettings, focus, visible, onNewMode, onBusy }: Props) {
  const [view, setView] = useState(loadView)
  const [viewing, setViewing] = useState(false)
  const [link, setLink] = useState<Link | { state: 'checking'; detail: string }>({ state: 'checking', detail: '' })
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
  async function check() {
    setLink({ state: 'checking', detail: '' })
    const r = await window.api.linkCheck(normal)
    setLink(r.ok ? r.data : { state: 'fail', detail: r.error })
  }
  // 打开会话、从设置页返回、换模式或换回答角色时重新检测
  useEffect(() => { if (visible) void check() }, [visible, normal, solo?.current, members.join()])
  const storm = mode === 'storm' || mode === 'host'
  const [limit, setLimit] = useState(true)
  const [run, setRun] = useState<{ start: number; end: number; done?: boolean }>()
  const [job, setJob] = useState<{ elapsed: number; running: boolean; done: number; total: number; at: number; steps?: StepView[] }>()
  const [poll, setPoll] = useState<string[]>()
  const [voting, setVoting] = useState(false)
  const atBottom = useRef(true)
  const lastTop = useRef(0)
  const [seen, setSeen] = useState(initial.length)
  const [, tick] = useState(0)
  const bottom = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    // 流式文字先攒着，每 50 毫秒刷一次界面，避免每个字都重绘
    let pending = new Map<number, string>()
    let timer: ReturnType<typeof setTimeout> | undefined
    const done = (m: Item) => m.seconds ?? Math.floor((Date.now() - m.start!) / 1000)
    const flush = () => {
      clearTimeout(timer); timer = undefined
      if (!pending.size) return
      const batch = pending; pending = new Map()
      setItems(list => list.map(m => batch.has(m.id) ? { ...m, seconds: done(m), text: m.text + batch.get(m.id) } : m))
    }
    const off = window.api.onChat(e => {
      if (e.type === 'delta') {
        pending.set(e.id, (pending.get(e.id) ?? '') + e.text)
        timer ??= setTimeout(flush, 50)
        return
      }
      flush() // 其他事件之前先把攒着的文字写进去，保证顺序
      if (e.type === 'notice') return setProblem(e.text)
      if (e.type === 'link') return setLink({ state: e.ok ? 'ok' : 'fail', detail: e.detail })
      if (e.type === 'work') return setJob({ ...e, at: Date.now() })
      if (e.type === 'storm') return setRun(old => e.end ? e : e.done && old ? { ...old, done: true } : undefined)
      if (e.type === 'user') atBottom.current = true
      if (e.type === 'status') return setStatus(e)
      setItems(list => {
        if (e.type === 'user') return [...list, { id: e.id, from: 'user', text: e.text, files: e.files, time: clock(), at: Date.now() }]
        if (e.type === 'start') return [...list, { id: e.id, from: e.from, text: '', time: clock(), at: Date.now(), start: Date.now(), live: true }]
        if (e.type === 'end' && !e.text) return list.filter(m => m.id !== e.id)
        return list.map(m => m.id !== e.id ? m : { ...m, seconds: done(m), text: e.text, live: false })
      })
    })
    return () => { clearTimeout(timer); off() }
  }, [])
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(t) }, [])
  // 在画面绘制前滚到底，避免先闪一帧再跳
  useLayoutEffect(() => {
    if (atBottom.current) { bottom.current?.scrollIntoView(); setSeen(items.length) }
  }, [items])
  // 输入框增高或窗口变化时，原本在底部的继续停在底部
  useEffect(() => {
    const watch = new ResizeObserver(() => { if (atBottom.current) bottom.current?.scrollIntoView() })
    watch.observe(list.current!)
    return () => watch.disconnect()
  }, [])
  // 今日用量和费用：回复结束、回到会话页时刷新
  const [spend, setSpend] = useState<{ total: number; cost: number; unpriced: number }>()
  const live = items.some(m => m.live)
  useEffect(() => { if (visible) void window.api.usage().then(r => r.ok && setSpend(r.data)) }, [visible, live, answering, voting, items.length])
  // 群聊、工作、单答、投票任一进行中都算“正在会话”
  const busy = !status.paused || answering || voting || live || !!job?.running
  const wasBusy = useRef(false)
  useEffect(() => {
    if (busy !== wasBusy.current) { wasBusy.current = busy; onBusy(busy) }
  }, [busy])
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

  function fork(m: Item) {
    void window.api.fork(m.from, m.text, later(m)).then(r => r.ok ? onSent() : setProblem(r.error))
  }
  // 传给消息的回调保持不变，缓存才有效；实际执行时用最新的函数
  const actions = useRef({ redo, fork })
  actions.current = { redo, fork }
  const onRedo = useCallback((m: Item) => void actions.current.redo(m), [])
  const onFork = useCallback((m: Item) => actions.current.fork(m), [])

  // 当前会话有内容时，切换模式另开新会话；空会话直接换
  function changeMode(v: string) {
    if (v === mode) return
    if (items.length) onNewMode(v)
    else setMode(v)
  }
  const replying = answering || items.some(m => m.live)
  const linkText = { checking: '正在检测 AI 连接…', none: '未配置 AI', ok: 'AI 连接正常', fail: 'AI 连接失败', ready: '已配置 AI' }[link.state]

  return (
    <section className="chat">
      <header>
        <h1>{title}</h1>
        <div className="faces">{!normal && joined.slice(0, 4).map(m => <span key={m.id} title={m.name}><Avatar i={m.avatar} size={28} /></span>)}{!normal && joined.length > 4 && <b>+{joined.length - 4}</b>}</div>
        <ModeMenu value={mode} onChange={changeMode} />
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
        <button className="pill" onClick={() => setViewing(true)}><Icon n="view" />视图</button>
        <button className="pill" onClick={() => memo !== undefined ? setMemo(undefined) : void window.api.summary().then(r => r.ok ? setMemo(r.data) : setProblem(r.error))}><Icon n="note" />摘要</button>
        {run && !run.done && !summing && <button className="pill" onClick={() => window.api.control('finish')}>结束并汇总</button>}
      </header>
      {viewing && <ViewSettings value={view} onChange={setView} onClose={() => setViewing(false)} />}
      {memo !== undefined && <pre className="memo">{memo || '本会话还没有摘要'}</pre>}
      {job?.steps && job.steps.length > 0 && <Board steps={job.steps} />}
      <div ref={list} className={view.bg === 'default' || view.bg === 'image' && !view.image ? 'messages' : 'messages custom-bg'} style={viewStyle(view)} onScroll={e => {
        const el = e.currentTarget
        // 只有往上翻才停止跟随；新文字撑高页面不算，回到底部再继续
        const gap = el.scrollHeight - el.scrollTop - el.clientHeight
        if (el.scrollTop < lastTop.current && gap >= 2) atBottom.current = false
        else if (gap < 20) atBottom.current = true
        lastTop.current = el.scrollTop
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
          <Message key={m.id} m={m} when={ago(m.at)} busy={!!redoing} redoing={redoing === m.id} onRedo={onRedo} onFork={onFork}
            thinking={m.start === undefined ? '' : m.seconds === undefined
              ? `思考中 ${Math.floor((Date.now() - m.start) / 1000)} 秒` : `思考了 ${m.seconds} 秒`} />
        ))}
        <div ref={bottom} />
      </div>
      {items.length > seen && <button className="unread" onClick={toBottom}>↓ {items.length - seen} 条新消息</button>}
      <p className="status" aria-live="polite">{status.reason}
        {status.auth && <button onClick={onSettings}>去设置</button>}
        {status.file && <button onClick={() => window.api.showReport()}>{/iPhone|iPad/.test(navigator.userAgent) ? '分享文件' : '打开所在文件夹'}</button>}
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
        <textarea ref={box} rows={1} value={input} placeholder={matchMedia('(pointer: coarse)').matches ? '说点什么…' : '说点什么… Enter 发送，Shift+Enter 换行'}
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
      </div>
      <footer className="statusbar">
        {run && (
          <div className="progress">
            <span>{run.done ? '讨论已完成' : `${summing ? '汇总中' : '进行中'} ${isFinite(left) ? `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}` : '（不限时）'}`}</span>
            {(run.done || isFinite(run.end)) && <><progress max={100} value={percent} /><span>{percent}%</span></>}
          </div>
        )}
        {!run && job && (
          <div className="progress">
            <span>{!job.total ? '分配任务中' : job.done === job.total ? (job.running ? '汇总打包中' : jobPercent + '% 步骤完成') : `第 ${job.done + 1}/${job.total} 步`} {String(Math.floor(spent / 60)).padStart(2, '0')}:{String(spent % 60).padStart(2, '0')}</span>
            <progress max={100} value={jobPercent} />
            <span>{jobPercent}%</span>
          </div>
        )}
        {!run && !job && (
          <div className="link" role="status">
            <button title={link.detail ? `${link.detail}（点击重新检测）` : '点击重新检测'} onClick={() => void check()}>
              <i className={replying ? 'busy' : link.state} />状态：{replying ? 'AI 正在回复…' : linkText}</button>
            {!replying && link.state === 'fail' && <span>{link.detail}</span>}
            {!replying && (link.state === 'none' || link.state === 'fail') && <button className="go" onClick={onSettings}>去设置</button>}
          </div>
        )}
        {spend && (
          <button className="spend" title="按软件估算，仅供参考；点击查看单价设置" onClick={onSettings}>
            今日预估 {spend.total.toLocaleString()} tokens，{spend.total > 0 && spend.unpriced >= spend.total ? '费用待设置单价'
              : `约 ${yuan(spend.cost)}${spend.unpriced > 0 ? '（部分未设单价）' : ''}`}
          </button>
        )}
      </footer>
    </section>
  )
}
