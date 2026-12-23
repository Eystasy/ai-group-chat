import { useState } from 'react'
import Card from './Card'
import { yuan } from './money'
import { reset, useLive } from './live'
import type { Member } from '../../shared/types'

export default function Usage({ members, visible }: { members: Member[]; visible: boolean }) {
  const [data, setData] = useState<{ limit: number; total: number; used: Record<string, { tokens: number; estimated: boolean }>; cost: number; unpriced: number }>()
  const [limit, setLimit] = useState('')
  async function load(next?: number) {
    const r = await window.api.usage(next)
    if (r.ok) { setData(r.data); if (next !== undefined || !data) setLimit(String(r.data.limit || '')) }
  }
  useLive(() => load(), visible)
  return (
    <Card title={<>今日 Token 用量：{data?.total ?? 0}<em>约 {yuan(data?.cost ?? 0)}</em></>}>
      <ul>{Object.entries(data?.used ?? {}).map(([id, x]) => (
        <li key={id}><span>{members.find(m => m.id === id)?.name ?? (id === 'summary' ? '摘要与标题' : '已删除')}</span>{x.tokens}{x.estimated && '（含估算）'}</li>
      ))}</ul>
      {!!data?.unpriced && <p>有 {data.unpriced} tokens 没有单价，未计入金额。</p>}
      <label>每日上限（留空不限）<input type="number" min={0} value={limit} onChange={e => setLimit(e.target.value)} /></label>
      <div className="actions">
        <button onClick={() => load(Number(limit))}>保存上限</button>
        <button onClick={() => load()}>刷新</button>
        <button className="danger" onClick={() => void reset('today')}>重置</button>
      </div>
    </Card>
  )
}
