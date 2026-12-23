import { useState } from 'react'
import Card from './Card'
import { yuan } from './money'
import { reset, useLive } from './live'

export default function Totals({ visible }: { visible: boolean }) {
  const [total, setTotal] = useState({ tokens: 0, cost: 0, count: 0, since: '' })
  useLive(async () => { const r = await window.api.ledger(); if (r.ok) setTotal(r.data.total) }, visible)
  return (
    <Card title="Token 用量累计">
      <dl className="totals">
        <div><dt>总用量（tokens）</dt><dd>{total.tokens.toLocaleString()}</dd></div>
        <div><dt>总费用</dt><dd>{yuan(total.cost)}</dd></div>
      </dl>
      <p>{total.since ? `自 ${total.since} 起，共 ${total.count} 天有记录，最长保留一年。` : '还没有记录，发起对话后开始累计。'}</p>
      <div className="actions"><button className="danger" onClick={() => void reset('total')}>重置</button></div>
    </Card>
  )
}
