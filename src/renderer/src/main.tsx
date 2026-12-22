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

  const searchBox = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return
      e.preventDefault(); setFolded(false); requestAnimationFrame(() => searchBox.current?.focus())
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  async function act(action: string, value?: unknown) {
    const r = await window.api.store(action, value)
    setError(r.ok ? '' : r.error)
    if (r.ok) { MEMBERS.splice(0, MEMBERS.length, ...r.data.members); setState(r.data) }
    return r.ok
  }
  useEffect(() => { void act('get') }, [])
  if (!state) return <p>{error || '正在读取…'}</p>
  const session = state.sessions.find(s => s.id === state.current)!

  // 默认只显示最近 3 个；当前会话不在其中时也保留显示
  const shownSessions = showAll ? state.sessions
    : state.sessions.filter((s, i) => i < 3 || s.id === state.current)
  const hiddenCount = state.sessions.length - shownSessions.length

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
        <h2><img className="logo" src={logo} alt="" /><span className="full">AI 群聊</span><em className="full">V2.0</em></h2>
        <button className="new" onClick={() => { void act('new'); setTab('chat') }}title="新建会话"><Icon n="plus" /><span className="full">新建会话</span></button>
        {folded && <button title="聊天" aria-pressed={tab === 'chat'} onClick={() => setTab('chat')}>🗨</button>}
        <div className="full">
        <div className="search"><Icon n="search" /><input ref={searchBox} type="search" aria-label="搜索全部会话" placeholder="搜索全部会话" value={query} onChange={e => void search(e.target.value)} />{!query && <kbd>Ctrl K</kbd>}</div>
        {query.trim() && <div className="hits">
          {!hits.length && <p>没有找到</p>}
          {hits.map((h, i) => {
            const at = Math.max(0, h.text.toLowerCase().indexOf(query.trim().toLowerCase()) - 12)
            return <button key={i} onClick={() => void jump(h)}><small>{h.name}</small>{h.text.slice(at, at + 40)}</button>
          })}
        </div>}
        <h3>会话</h3>
        {shownSessions.map(s => editing === s.id ? (
          <input key={s.id} autoFocus defaultValue={s.name}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
            onBlur={e => { setEditing(''); void act('rename', { id: s.id, name: e.target.value }) }} />
        ) : (
          <div key={s.id} className="row">
            <button aria-pressed={s.id === state.current}
              onClick={() => { setTab('chat'); if (s.id !== state.current) void act('open', s.id) }}>{s.name}</button>
            <button title="重命名" onClick={() => setEditing(s.id)}><Icon n="edit" /></button>
            <button title="删除" onClick={() => { if (window.confirm(`删除“${s.name}”和其中的记录？`)) void act('remove', s.id) }}><Icon n="x" /></button>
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
        <Chat key={state.current} session={state.current} focus={focus?.session === state.current ? focus : undefined} title={session.name} members={session.members} initial={state.messages} onSent={() => void act('get')} onSettings={() => setTab('settings')} />
      </div>
      <div className="pane scroll" hidden={tab !== 'settings'}>
        <App members={state.members} onMember={async m => {
          const r = await window.api.store('member', m)
          if (!r.ok) return r.error
          await act('get'); return ''
        }} />
      </div>
    </div></>
  )
}
createRoot(document.getElementById('root')!).render(<Root />)
