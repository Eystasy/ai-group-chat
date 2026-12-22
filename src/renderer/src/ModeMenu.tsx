import { useState } from 'react'
import Icon from './Icons'

const GROUPS: [string, [string, string, string, string][]][] = [
  ['讨论机制', [['normal', '💬', '常规模式', '单个角色一问一答'], ['chat', '🗨️', '自由讨论', '成员互相接话，自由畅聊'], ['host', '🔨', '主持模式', 'AI 主持引导有序发言']]],
  ['协作场景', [['storm', '⚡', '风暴模式', '多轮脑暴，激发创意火花'], ['work', '💼', '工作模式', '专业分工，协作处理任务']]],
  ['语气风格', [['toxic', '🌶️', '毒舌模式', '辛辣点评，一针见血'], ['praise', '👍', '夸夸模式', '正向鼓励，情绪价值拉满']]],
]

export default function ModeMenu({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const now = GROUPS.flatMap(g => g[1]).find(m => m[0] === value)!
  return (
    <div className="modes" onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <button className="pill trigger" aria-label="讨论模式" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{now[1]}</span>{now[2]}<Icon n="down" /></button>
      {open && <div className="menu">{GROUPS.map(([title, list]) => <div key={title} className="group">
        <small>{title}</small>
        {list.map(([id, icon, name, desc]) => <button key={id} aria-pressed={id === value} onClick={() => { onChange(id); setOpen(false) }}>
          <i>{icon}</i><span><b>{name}</b><em>{desc}</em></span></button>)}
      </div>)}</div>}
    </div>
  )
}
