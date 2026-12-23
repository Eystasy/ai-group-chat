import { useState } from 'react'
import { createPortal } from 'react-dom'
import { yuan } from './money'
import { useLive } from './live'
import { lunar } from './lunar'

export default function Calendar() {
  const [days, setDays] = useState<Record<string, { tokens: number; cost: number }>>({})
  const [tip, setTip] = useState<{ day: string; x: number; y: number }>()
  const [now, setNow] = useState(() => new Date())
  useLive(async () => { setNow(new Date()); const r = await window.api.ledger(); if (r.ok) setDays(r.data.days) })

  const [offset, setOffset] = useState(0) // 0 为本月，最早 -11，共 12 个月
  const shown = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const year = shown.getFullYear(), month = shown.getMonth()
  const go = (step: number) => { setTip(undefined); setOffset(o => Math.min(0, Math.max(-11, o + step))) }
  const blank = (new Date(year, month, 1).getDay() + 6) % 7 // 周一开头
  const keys = Array.from({ length: new Date(year, month + 1, 0).getDate() },
    (_, i) => new Date(year, month, i + 1).toLocaleDateString('sv'))
  const max = Math.max(1, ...keys.map(k => days[k]?.tokens ?? 0))
  const level = (n: number) => n ? Math.ceil(n / max * 4) : 0
  const today = now.toLocaleDateString('sv')

  return (
    <section className="cal full" aria-label="Token 用量日历">
      <div className="cal-head">
        <div className="cal-nav" title={`${year} 年 ${month + 1} 月`}>
          <button type="button" aria-label="上个月" disabled={offset <= -11} onClick={() => go(-1)}>‹</button>
          <b aria-live="polite">{month + 1} 月</b>
          <button type="button" aria-label="下个月" disabled={offset >= 0} onClick={() => go(1)}>›</button>
        </div>
        <em>用量统计</em>
        <span className="cal-legend">少{[0, 1, 2, 3, 4].map(n => <i key={n} data-level={n} />)}多</span>
      </div>
      <div className="cal-grid">
        {[...'一二三四五六日'].map(w => <small key={w}>{w}</small>)}
        {Array.from({ length: blank }, (_, i) => <span key={i} />)}
        {keys.map((k, i) => (
          <button key={k} type="button" data-level={level(days[k]?.tokens ?? 0)} className={k === today ? 'today' : k > today ? 'future' : ''}
            aria-label={`${k}，${days[k]?.tokens ?? 0} tokens，${yuan(days[k]?.cost ?? 0)}`}
            onMouseEnter={e => { const b = e.currentTarget.getBoundingClientRect(); setTip({ day: k, x: b.left + b.width / 2, y: b.top }) }}
            onMouseLeave={() => setTip(undefined)}
            onFocus={e => { const b = e.currentTarget.getBoundingClientRect(); setTip({ day: k, x: b.left + b.width / 2, y: b.top }) }}
            onBlur={() => setTip(undefined)}>{i + 1}</button>
        ))}
      </div>
      {tip && createPortal(
        <div className="cal-tip" role="tooltip" style={{ left: Math.max(80, tip.x), top: tip.y - 6 }}>
          <b>{tip.day}</b><span>{lunar(tip.day)}</span><span>用量 {(days[tip.day]?.tokens ?? 0).toLocaleString()} tokens</span><span>费用 {yuan(days[tip.day]?.cost ?? 0)}</span>
        </div>, document.body)}
    </section>
  )
}
