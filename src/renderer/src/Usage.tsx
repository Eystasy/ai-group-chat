import { useEffect, useState } from 'react'
import type { Member } from '../../shared/types'

export default function Usage({ members }: { members: Member[] }) {
  const [data, setData] = useState<{ limit: number; total: number; used: Record<string, { tokens: number; estimated: boolean }> }>()
  const [limit, setLimit] = useState('')
  async function load(next?: number) {
    const r = await window.api.usage(next)
    if (r.ok) { setData(r.data); setLimit(String(r.data.limit || '')) }
  }
  useEffect(() => { void load() }, [])
  return (
    <section className="custom">
      <strong>今日 Token 用量：{data?.total ?? 0}</strong>
      <ul>{Object.entries(data?.used ?? {}).map(([id, x]) => (
        <li key={id}><span>{members.find(m => m.id === id)?.name ?? (id === 'summary' ? '摘要' : '已删除')}</span>{x.tokens}{x.estimated && '（含估算）'}</li>
      ))}</ul>
      <label>每日上限（留空不限）<input type="number" min={0} value={limit} onChange={e => setLimit(e.target.value)} /></label>
      <div className="actions">
        <button onClick={() => load(Number(limit))}>保存上限</button>
        <button onClick={() => load()}>刷新</button>
      </div>
    </section>
  )
}
