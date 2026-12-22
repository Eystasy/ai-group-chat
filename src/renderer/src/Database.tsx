import { useEffect, useState } from 'react'

export default function Database() {
  const [password, setPassword] = useState('')
  const [note, setNote] = useState('')
  async function save() {
    const r = await window.api.exportData(password, JSON.stringify({ ...localStorage }))
    setNote(r.ok ? r.data : r.error)
  }
  const [auto, setAuto] = useState<{ every: string; list: string[] }>({ every: 'off', list: [] })
  async function schedule(every?: string) {
    const r = await window.api.autoBackup(every)
    if (r.ok) setAuto(r.data)
    else setNote(r.error)
  }
  useEffect(() => { void schedule() }, [])
  async function restore(name?: string) {
    const r = await window.api.importData(password, name)
    if (!r.ok) return setNote(r.error)
    if (!r.data) return
    // 界面设置：覆盖时全部替换，合并时只补缺少的
    for (const [k, v] of Object.entries(JSON.parse(r.data.ui)))
      if (r.data.replace || localStorage.getItem(k) === null) localStorage.setItem(k, String(v))
    location.reload()
  }
  return (
    <section className="custom">
      <strong>数据库</strong>
      <p>导出聊天记录、角色、模型、API Key 和相关设置为 .db 文件。</p>
      <label>密钥保护密码（不填则不导出、不导入密钥）
        <input type="password" value={password} onChange={e => setPassword(e.target.value)} />
      </label>
      <div className="actions">
        <button onClick={save}>导出</button>
        <button onClick={() => restore()}>导入</button>
      </div>
      <label>自动备份（保留最近 5 份，不含 API Key）
        <select value={auto.every} onChange={e => void schedule(e.target.value)}>
          <option value="off">关闭</option><option value="day">每天</option><option value="week">每周</option>
        </select></label>
      <ul>{auto.list.map(f => <li key={f}><span>{f}</span><button onClick={() => restore(f)}>导入</button></li>)}</ul>
      <p aria-live="polite">{note}</p>
    </section>
  )
}
