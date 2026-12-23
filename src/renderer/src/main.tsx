import Calendar from './Calendar'
import SessionTip, { type Tip } from './SessionTip'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import Chat from './Chat'
import Avatar from './Avatar'
import Icon from './Icons'
import logo from '../../../build/icon.svg?url'
import './style.css'
import { MEMBERS, type State } from '../../shared/types'

function Root() {
  const [tab, setTab] = useState<'chat' | 'settings'>('chat')
  const [state, setState] = useState<State>()
  const [error, setError] = useState('')
  const [editing, setEditing] = useState('')
  const [running, setRunning] = useState('')
  const [tip, setTip] = useState<Tip>()
  const current = useRef('') // 异步回调里也能拿到最新的当前会话
  const [showAll, setShowAll] = useState(false)
  const [closed, setClosed] = useState(() => localStorage.getItem('membersClosed') === '1')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<{ session: string; name: string; sender: string; text: string; pos: number }[]>([])
  const [focus, setFocus] = useState<{ session: string; pos: number; n: number }>()
  async function search(q: string) {
    setQuery(q)
    const r = await window.api.search(q)
    if (r.ok) setHits(r.data)
    else setError(r.error)
  }
  async function jump(h: { session: string; pos: number }) {
    setTab('chat')
    if (h.session !== state?.current && !await act('open', h.session)) return
    setFocus({ session: h.session, pos: h.pos, n: Date.now() })
  }

  const [width, setWidth] = useState(() => Number(localStorage.getItem('sideWidth')) || 240)
  const [folded, setFolded] = useState(() => localStorage.getItem('folded') === '1')
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('theme')
    return saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  })
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; void window.api.theme(dark) }, [dark])

  const [sel, setSel] = useState<string[]>([])
  const searchBox = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSel([])
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return
      e.preventDefault(); setFolded(false); requestAnimationFrame(() => searchBox.current?.focus())
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const anchor = useRef('')
  const [undo, setUndo] = useState<{ count: number }>()
  useEffect(() => {
    if (!undo) return
    const t = setTimeout(() => setUndo(undefined), 6000)
    return () => clearTimeout(t)
  }, [undo])
  async function remove(ids: string[]) {
    if (!await act('remove', ids)) return
    setSel(old => old.filter(x => !ids.includes(x))); setUndo({ count: ids.length })
  }

  // mode：新会话要用的模式，需在界面换到新会话之前记下
  async function act(action: string, value?: unknown, mode?: string) {
    const r = await window.api.store(action, value)
    setError(r.ok ? '' : r.error)
    if (r.ok && mode) localStorage.setItem('mode:' + r.data.current, mode)
    if (r.ok) { MEMBERS.splice(0, MEMBERS.length, ...r.data.members); setState(r.data) }
    // 离开会话时它已停止，顺便补上标题
    if (r.ok) {
      const previous = current.current
      current.current = r.data.current
      if (previous && previous !== r.data.current) { setRunning(''); void title(previous) }
    }
    return r.ok
  }
  async function title(id: string) {
    const r = await window.api.autoTitle(id)
    if (r.ok && r.data) void act('get')
  }
  useEffect(() => { void act('get') }, [])
  if (!state) return <p>{error || '正在读取…'}</p>
  const session = state.sessions.find(s => s.id === state.current)!

  // 默认只显示最近 3 个；当前会话不在其中时也保留显示
  const shownSessions = showAll ? state.sessions
    : state.sessions.filter((s, i) => i < 3 || s.id === state.current)
  const hiddenCount = state.sessions.length - shownSessions.length
  const selected = sel.filter(id => state.sessions.some(s => s.id === id))
  const toggleSel = (id: string) => { anchor.current = id; setSel(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]) }
  function selectRange(id: string) {
    const ids = shownSessions.map(s => s.id)
    const to = ids.indexOf(id), from = ids.indexOf(anchor.current || state!.current)
    const a = from < 0 ? to : from
    setSel(ids.slice(Math.min(a, to), Math.max(a, to) + 1))
  }

  return (
    <><div className="titlebar" />
    <div className="shell">
      <aside className={folded ? 'folded' : ''} style={{ width: folded ? 64 : width }}>
        <button className="fold" aria-label={folded ? '展开侧栏' : '收起侧栏'} aria-expanded={!folded}
          onClick={() => { localStorage.setItem('folded', folded ? '0' : '1'); setFolded(!folded) }}>{folded ? '›' : '‹'}</button>
        {!folded && <div className="resizer" title="拖动调整宽度"
          onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            const w = Math.min(420, Math.max(190, e.clientX))
            setWidth(w); localStorage.setItem('sideWidth', String(w))
          }} />}
        <div className="side">
        <h2><img className="logo" src={logo} alt="" /><span className="full">AI 群聊</span></h2>
        <button className="new" onClick={() => { void act('new'); setTab('chat') }}title="新建会话"><Icon n="plus" /><span className="full">新建会话</span></button>
        {folded && <button title="聊天" aria-pressed={tab === 'chat'} onClick={() => setTab('chat')}>🗨</button>}
        <div className="full">
        <div className="search"><Icon n="search" /><input ref={searchBox} type="search" aria-label="搜索全部会话" placeholder="搜索" value={query} onChange={e => void search(e.target.value)} />{!query && <kbd>Ctrl K</kbd>}</div>
        {query.trim() && <div className="hits">
          {!hits.length && <p>没有找到</p>}
          {hits.map((h, i) => {
            const at = Math.max(0, h.text.toLowerCase().indexOf(query.trim().toLowerCase()) - 12)
            return <button key={i} onClick={() => void jump(h)}><small>{h.name}</small>{h.text.slice(at, at + 40)}</button>
          })}
        </div>}
        <div className="list-head">
          <h3>会话</h3>
          {selected.length > 0 && <>
            <span>已选 {selected.length}</span>
            <button onClick={() => { setShowAll(true); setSel(state.sessions.map(s => s.id)) }}>全选</button>
            <button className="danger" title="删除所选会话" onClick={() => void remove(selected)}>清除</button>
            <button title="取消选择（Esc）" aria-label="取消选择" onClick={() => setSel([])}><Icon n="x" /></button>
          </>}
        </div>
        {shownSessions.map(s => editing === s.id ? (
          <input key={s.id} autoFocus defaultValue={s.name}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
            onBlur={e => { setEditing(''); void act('rename', { id: s.id, name: e.target.value }) }} />
        ) : (
          <div key={s.id} className={'row' + (selected.length ? ' picking' : '') + (selected.includes(s.id) ? ' selected' : '')}>
            <input type="checkbox" aria-label={`选择 ${s.name}`} checked={selected.includes(s.id)}
              onChange={e => (e.nativeEvent as MouseEvent).shiftKey ? selectRange(s.id) : toggleSel(s.id)} />
            <button className="name" aria-pressed={s.id === state.current}
              onMouseEnter={e => setTip({ id: s.id, top: e.currentTarget.getBoundingClientRect().top, left: e.currentTarget.closest('aside')!.getBoundingClientRect().right + 8 })}
              onMouseLeave={() => setTip(undefined)}
              onClick={e => {
                setTip(undefined)
                if (e.shiftKey) return selectRange(s.id)
                if (e.ctrlKey || e.metaKey) return toggleSel(s.id)
                anchor.current = s.id; setSel([]); setTab('chat')
                if (s.id !== state.current) void act('open', s.id)
              }}>{s.id === running && s.name === '新会话' ? '正在会话...' : s.name}</button>
            {!selected.length && <span className="row-tools">
              <button title="重命名" aria-label="重命名" onClick={() => setEditing(s.id)}><Icon n="edit" /></button>
              <button className="danger" title="直接删除该会话" onClick={() => void remove([s.id])}>清除</button>
            </span>}
          </div>
        ))}
        {(showAll ? state.sessions.length > 3 : hiddenCount > 0) && (
          <button className="more" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
            {showAll ? '收起' : `更多会话（${hiddenCount}）`}</button>
        )}
        <button className="disclosure members" aria-expanded={!closed}
          onClick={() => { localStorage.setItem('membersClosed', closed ? '0' : '1'); setClosed(!closed) }}><Icon n="down" />本会话成员</button>
        {!closed && state.members.filter(m => m.enabled && !m.deleted).map(m => (
          <label key={m.id} className="chip"><input type="checkbox" checked={session.members.includes(m.id)}
            onChange={() => void act('toggle', m.id)} /><Avatar i={m.avatar} size={28} /><span>{m.name}</span><em>AI</em></label>
        ))}
        <SessionTip tip={tip} sessions={state.sessions} running={running} />
        <Calendar />
        {undo && <div className="undo" role="status">已删除 {undo.count} 个会话
          <button onClick={() => { setUndo(undefined); void act('undo') }}>撤销</button></div>}
        <p role="alert">{error}</p>
        </div>
        <div className="foot">
        <button title={dark ? '切换到浅色' : '切换到暗黑'} onClick={() => { localStorage.setItem('theme', dark ? 'light' : 'dark'); setDark(!dark) }}>
          <Icon n={dark ? 'sun' : 'moon'} /><span className="full">{dark ? '浅色' : '暗黑'}</span></button>
        <button className="gear" title="设置" aria-label="设置" aria-pressed={tab === 'settings'} onClick={() => setTab('settings')}>
          <Icon n="gear" /><span className="full">设置</span></button>
        </div>
        </div>
      </aside>
      <div className="pane" hidden={tab !== 'chat'}>
        <Chat key={state.current} visible={tab === 'chat'} onBusy={busy => {
          const id = state.current
          setRunning(busy ? id : '')
          if (!busy) void title(id)
        }} onNewMode={mode => void act('new', undefined, mode)} session={state.current} focus={focus?.session === state.current ? focus : undefined} title={session.name} members={session.members} initial={state.messages} onSent={() => void act('get')} onSettings={() => setTab('settings')} />
      </div>
      <div className="pane scroll" hidden={tab !== 'settings'}>
        <App members={state.members} visible={tab === 'settings'} onBack={() => setTab('chat')} onMember={async m => {
          const r = await window.api.store('member', m)
          if (!r.ok) return r.error
          await act('get'); return ''
        }} />
      </div>
    </div></>
  )
}
createRoot(document.getElementById('root')!).render(<Root />)
