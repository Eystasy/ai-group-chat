import { useState } from 'react'

// FCC 可能在模型名前加网关前缀，取真正的服务商段
export function providerOf(id: string): string {
  const p = id.split('/')
  const wrapped = ['anthropic', 'claude-3-freecc-no-thinking'].includes(p[0]) && p.length > 2
  return p.length > 1 ? p[wrapped ? 1 : 0] : '其他'
}

export default function ModelPicker({ value, models, onChange, label = m => m }:
  { label?: (m: string) => string; value: string; models: string[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const list = models.filter(m => words.every(w => label(m).toLowerCase().includes(w)))

  return (
    <div className="picker" onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
    }}>
      <input value={open ? query : label(value)} placeholder={label(value) || '输入关键词搜索，或填完整模型名'}
        onFocus={() => { setQuery(''); setOpen(true) }}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape') setOpen(false)
          if (e.key === 'Enter' && query.trim()) { onChange(query.trim()); e.currentTarget.blur() }
        }} />
      {open && (
        <ul tabIndex={-1}>
          {query.trim() && !models.includes(query.trim()) && (
            <li><button type="button" onClick={() => { onChange(query.trim()); setOpen(false) }}>
              直接使用“{query.trim()}”</button></li>
          )}
          {list.map(m => (
            <li key={m}><button type="button" aria-current={m === value}
              onClick={() => { onChange(m); setOpen(false) }}>{label(m)}</button></li>
          ))}
        </ul>
      )}
    </div>
  )
}
