import { useState, type ReactNode } from 'react'

// 设置页卡片：默认折叠；内容只是隐藏，不会丢掉填了一半的表单
export default function Card({ title, children }: { title: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="custom">
      <button type="button" className="disclosure" aria-expanded={open} onClick={() => setOpen(!open)}><i>›</i>{title}</button>
      <div className="card-body" hidden={!open}>{children}</div>
    </section>
  )
}
