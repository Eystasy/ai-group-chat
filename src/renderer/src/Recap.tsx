import { useEffect, useState } from 'react'

export default function Recap({ options, label }: { options: string[]; label: (v: string) => string }) {
  const [cfg, setCfg] = useState<{ on: boolean; limit: number; model: string }>()
  const [note, setNote] = useState('')
  useEffect(() => { void window.api.summaryConfig().then(r => r.ok ? setCfg(r.data) : setNote(r.error)) }, [])
  if (!cfg) return <p>{note}</p>
  return (
    <section className="custom">
      <strong>上下文滚动摘要</strong>
      <label className="chip"><input type="checkbox" checked={cfg.on} onChange={e => setCfg({ ...cfg, on: e.target.checked })} />启用</label>
      <label>未摘要消息超过多少条时压缩
        <input type="number" min={11} value={cfg.limit} onChange={e => setCfg({ ...cfg, limit: Number(e.target.value) })} /></label>
      <label>生成摘要的模型
        <select value={cfg.model} onChange={e => setCfg({ ...cfg, model: e.target.value })}>
          <option value="">跟随当前发言成员</option>
          {[...new Set([cfg.model, ...options].filter(Boolean))].map(m => <option key={m} value={m}>{label(m)}</option>)}
        </select></label>
      <div className="actions"><button onClick={() => void window.api.summaryConfig(cfg).then(r => {
        if (r.ok) setCfg(r.data)
        setNote(r.ok ? '已保存' : r.error)
      })}>保存摘要设置</button></div>
      <p aria-live="polite">{note}</p>
    </section>
  )
}
