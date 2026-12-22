import { useState } from 'react'
import Avatar, { AVATARS } from './Avatar'
import ModelPicker from './ModelPicker'
import type { Member } from '../../shared/types'

interface Props {
  members: Member[]; models: Record<string, string>; backups: Record<string, string>; options: string[]; label: (v: string) => string
  onSave: (m: Member, model: string, spare: string) => Promise<string>
}

export default function Roles({ members, models, backups, options, label, onSave }: Props) {
  const [draft, setDraft] = useState<Member>()
  const [model, setModel] = useState('')
  const [spare, setSpare] = useState('')
  const [message, setMessage] = useState('')
  const [code, setCode] = useState('')
  const living = members.filter(m => !m.deleted)

  // 分享码只含名称、头像、性格
  function share(m: Member) {
    const bytes = new TextEncoder().encode(JSON.stringify({ name: m.name, avatar: m.avatar, persona: m.persona }))
    const text = 'AIROLE1:' + btoa(String.fromCharCode(...bytes))
    setCode(text)
    void navigator.clipboard.writeText(text).then(() => setMessage('分享码已复制'), () => setMessage('请手动复制下面的分享码'))
  }
  function load() {
    try {
      const raw = code.trim()
      if (!raw.startsWith('AIROLE1:')) throw new Error()
      const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw.slice(8).replace(/\s/g, '')), c => c.charCodeAt(0))))
      const name = String(d.name ?? '').trim().slice(0, 30)
      if (!name) throw new Error()
      const used = living.map(x => x.avatar)
      const ok = Number.isInteger(d.avatar) && d.avatar > 0 && d.avatar < AVATARS.length && !used.includes(d.avatar)
      edit()
      setDraft(x => x && { ...x, name: living.some(m => m.name === name) ? name + '（导入）' : name, persona: String(d.persona ?? '').slice(0, 2000), avatar: ok ? d.avatar : x.avatar })
      setCode(''); setMessage('已读入，选好模型后点“保存角色”')
    } catch { setMessage('分享码无效') }
  }
  const taken = living.filter(m => m.id !== draft?.id).map(m => m.avatar)

  function edit(m?: Member) {
    const free = AVATARS.map((_, i) => i).filter(i => i && !living.some(x => x.avatar === i))
    setDraft(m ?? { id: crypto.randomUUID(), name: '', color: '#666666', persona: '', enabled: true,
      avatar: free[Math.floor(Math.random() * free.length)] ?? 1 })
    setModel(m ? models[m.id] ?? '' : ''); setSpare(m ? backups[m.id] ?? '' : ''); setMessage('')
  }
  async function save(m: Member) {
    const error = await onSave(m, m.deleted ? '' : model, m.deleted ? '' : spare)
    setMessage(error || (m.deleted ? '已删除' : '已保存'))
    if (!error) setDraft(undefined)
  }

  return (
    <section className="custom">
      <strong>自定义角色</strong>
      <ul>{living.map(m => (
        <li key={m.id}><Avatar i={m.avatar} size={32} />
          <span>{m.name}{m.enabled ? '' : '（已停用）'} · {models[m.id] ? label(models[m.id]) : '未选模型'}</span>
          <button onClick={() => edit(m)}>编辑</button>
          <button onClick={() => share(m)}>分享</button>
          <button onClick={() => { if (window.confirm(`删除角色“${m.name}”？`)) void save({ ...m, enabled: false, deleted: true }) }}>删除</button></li>
      ))}</ul>
      {!draft ? <button onClick={() => edit()}>＋ 添加角色</button> : <>
        <label>角色名称<input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
        <div>头像（灰色的已被使用）
          <div className="avatars">{AVATARS.map((a, i) => i > 0 && (
            <button key={i} title={a[0]} aria-pressed={draft.avatar === i} disabled={taken.includes(i)}
              onClick={() => setDraft({ ...draft, avatar: i })}><Avatar i={i} size={34} /></button>
          ))}</div>
        </div>
        <div>模型<ModelPicker value={model} models={options} label={label} onChange={setModel} /></div>
        <div>备用模型（限流或超时时使用）<ModelPicker value={spare} models={options} label={label} onChange={setSpare} />
          {spare && <button onClick={() => setSpare('')}>清除备用</button>}</div>
        <label>特点（性格与说话风格）<textarea rows={3} value={draft.persona}
          onChange={e => setDraft({ ...draft, persona: e.target.value })} /></label>
        <label className="chip"><input type="checkbox" checked={draft.enabled}
          onChange={e => setDraft({ ...draft, enabled: e.target.checked })} />启用</label>
        <div className="actions">
          <button onClick={() => save(draft)}>保存角色</button>
          <button onClick={() => setDraft(undefined)}>取消</button>
        </div>
      </>}
      <label>角色分享码<textarea rows={2} value={code} placeholder="粘贴分享码后点导入" onChange={e => setCode(e.target.value)} /></label>
      <button disabled={!code.trim()} onClick={load}>导入分享码</button>
      <p aria-live="polite">{message}</p>
    </section>
  )
}
