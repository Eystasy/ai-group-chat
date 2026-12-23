import { useState } from 'react'
import Card from './Card'
import { reset, useLive } from './live'
import type { PriceRow } from '../../shared/types'

export default function Pricing({ visible }: { visible: boolean }) {
  const [rows, setRows] = useState<PriceRow[]>([])
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [note, setNote] = useState('')
  async function load(next?: Record<string, number | null>) {
    const r = await window.api.prices(next)
    if (!r.ok) return setNote(r.error)
    setRows(r.data)
    if (next) { setDraft({}); setNote('已保存') }
  }
  useLive(() => load(), visible)
  async function restore() {
    if (await reset('prices')) { setDraft({}); setNote('已恢复默认单价') }
  }
  async function clearBill() {
    if (await reset('bill')) setNote('今日计费已归零')
  }
  const missing = rows.filter(r => r.price === null && r.base === null).length
  function save() {
    const next: Record<string, number | null> = {}
    for (const [model, v] of Object.entries(draft)) {
      if (v.trim() && !(Number(v) >= 0)) return setNote(`${model} 的单价需要是不小于 0 的数字`)
      next[model] = v.trim() ? Number(v) : null
    }
    void load(next)
  }
  return (
    <Card title={<>Token 计费设置{missing > 0 && <em className="warn">{missing} 个模型需设置单价</em>}</>}>
      <p>单位：元 / 百万 token（混合价）。留空则使用默认价。</p>
      {!rows.length && <p>还没有在用的模型，请先给角色选择模型。</p>}
      <ul>{rows.map(r => (
        <li key={r.model}>
          <span>{r.model}<small>{r.used}</small></span>
          <small className={r.price === null && r.base === null ? 'warn' : ''}>{r.price !== null ? '自定义' : r.base !== null ? '默认价' : '未匹配，请自定义'}</small>
          <input type="number" min={0} step="any" aria-label={`${r.model} 单价`} placeholder={r.base !== null ? String(r.base) : '填写单价'}
            value={draft[r.model] ?? (r.price !== null ? String(r.price) : '')}
            onChange={e => { setDraft({ ...draft, [r.model]: e.target.value }); setNote('') }} />
        </li>
      ))}</ul>
      <div className="actions"><button onClick={save}>保存单价</button>
        <button className="danger" onClick={() => void restore()}>恢复默认设置</button>
        <button className="danger" onClick={() => void clearBill()}>重置计费数据</button></div>
      <p aria-live="polite">{note}</p>
    </Card>
  )
}
