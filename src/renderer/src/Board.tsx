import type { StepView } from '../../shared/types'

const COLUMNS = ['待做', '进行中', '返工', '完成'] as const

export default function Board({ steps }: { steps: StepView[] }) {
  return (
    <div className="board">
      {COLUMNS.map(c => (
        <div key={c}>
          <strong>{c}（{steps.filter(s => s.status === c).length}）</strong>
          {steps.map((s, i) => s.status === c && <p key={i}>{i + 1}. {s.name}<small>{s.owner}</small></p>)}
        </div>
      ))}
    </div>
  )
}
