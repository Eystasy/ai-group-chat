import { VOTE } from '../../shared/vote'

// 存的是纯文字，这里把选项行画成条形图
export default function VoteCard({ text }: { text: string }) {
  const [title, ...lines] = text.split('\n')
  const rows = lines.map(l => ({ line: l, m: l.match(/^([A-D])\. (.*)：(\d+) 票$/) }))
  const max = Math.max(1, ...rows.map(r => Number(r.m?.[3] ?? 0)))
  return (
    <div className="bubble vote">
      <strong>🗳 {title.slice(VOTE.length)}</strong>
      {rows.map(({ line, m }, i) => m ? (
        <div key={i}><span>{m[1]}. {m[2]} · {m[3]} 票</span><i style={{ width: `${Number(m[3]) / max * 100}%` }} /></div>
      ) : <p key={i}>{line}</p>)}
    </div>
  )
}
