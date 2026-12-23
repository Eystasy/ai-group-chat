import { useState } from 'react'
import Card from './Card'
import type { Custom, Result, SettingsView } from '../../shared/types'

const EMPTY: Custom = { id: '', name: '', baseUrl: '', model: '' }

export default function CustomModels({ items, onChange }: { items: Custom[]; onChange: (c: Custom[]) => void }) {
  const [draft, setDraft] = useState<Custom>(EMPTY)
  const [key, setKey] = useState('')
  const [show, setShow] = useState(false)
  const [message, setMessage] = useState('')
  const [open, setOpen] = useState(false)

  const edit = (c: Custom) => { setDraft(c); setKey(''); setShow(false); setMessage('') }
  function done(r: Result<SettingsView>, text: string) {
    if (!r.ok) return setMessage(r.error)
    onChange(r.data.custom); edit(EMPTY); setOpen(false); setMessage(text)
  }
  const field = (title: string, k: 'name' | 'baseUrl' | 'model', hint: string) => (
    <label>{title}
      <input value={draft[k]} placeholder={hint} onChange={e => setDraft({ ...draft, [k]: e.target.value })} />
    </label>
  )

  return (
    <Card title={`自定义模型${items.length ? `（已添加 ${items.length}）` : ''}`}>
      {items.length > 0 && <ul>
        {items.map(c => (
          <li key={c.id}><span>{c.name}（{c.model}）</span>
            <button onClick={() => { edit(c); setOpen(true) }}>编辑</button>
            <button onClick={async () => {
              if (window.confirm(`删除“${c.name}”？`)) done(await window.api.deleteCustom(c.id), '已删除')
            }}>删除</button></li>
        ))}
      </ul>}
      <button type="button" onClick={async () => {
        const r = await window.api.addOllama()
        if (!r.ok) return setMessage(r.error)
        onChange(r.data.custom); setMessage(`本机有 ${r.data.total} 个模型，新添加 ${r.data.added} 个`)
      }}>检测本机模型（Ollama）</button>
      <button type="button" aria-expanded={open} onClick={() => { if (open) edit(EMPTY); setOpen(!open) }}>{open ? '收起表单' : '＋ 添加模型'}</button>
      {open && <>
      {field('自定义名称', 'name', '例如：AMD Qwen')}
      {field('Base URL', 'baseUrl', 'https://…/v1')}
      {field('Model', 'model', '模型名')}
      <label>API Key
        <input type={show ? 'text' : 'password'} value={key} onChange={e => setKey(e.target.value)}
          placeholder={draft.id ? '留空则不修改' : '粘贴密钥（本机地址可不填）'} />
      </label>
      <div className="actions">
        <button onClick={() => setShow(!show)}>{show ? '隐藏密钥' : '显示密钥'}</button>
        <button onClick={async () => done(await window.api.saveCustom(draft, key), '已保存，可在下面给成员选择')}>
          {draft.id ? '保存修改' : '添加'}</button>
        {draft.id && <button onClick={() => { edit(EMPTY); setOpen(false) }}>取消</button>}
      </div>
      </>}
      <p aria-live="polite">{message}</p>
    </Card>
  )
}
