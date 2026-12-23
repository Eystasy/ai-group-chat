import { useEffect, useState } from 'react'
import { providerOf } from './ModelPicker'
import Roles from './Roles'
import Card from './Card'
import ProfileCard from './ProfileCard'
import Pricing from './Pricing'
import Database from './Database'
import Usage from './Usage'
import Totals from './Totals'
import Recap from './Recap'
import Privacy from './Privacy'
import CustomModels from './CustomModels'
import { MEMBERS, type Custom, type Member, type Api, type Settings } from '../../shared/types'

declare global { interface Window { api: Api } }

export default function App({ members, onMember, visible, onBack }: { members: Member[]; onMember: (m: Member) => Promise<string>; visible: boolean; onBack: () => void }) {
  const [form, setForm] = useState<Settings>()
  const [hasKey, setHasKey] = useState(false)
  const [key, setKey] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [log, setLog] = useState('')
  const [picked, setPicked] = useState<string[]>(() => JSON.parse(localStorage.getItem('providers') ?? '[]'))
  const [busy, setBusy] = useState(false)
  const [custom, setCustom] = useState<Custom[]>([])
  const [percent, setPercent] = useState<number>()
  const [lines, setLines] = useState<string[]>([])

  useEffect(() => window.api.onTestProgress(p => {
    setPercent(p.percent)
    setLines(old => [...old, `[${new Date().toLocaleTimeString()}] ${p.line}`])
  }), [])

  useEffect(() => {
    window.api.get().then(r => {
      if (!r.ok) return setLog(r.error)
      setForm(r.data); setHasKey(r.data.hasKey); setCustom(r.data.custom)
    })
  }, [])

  const providers = [...new Set(models.map(providerOf))].sort()
  const active = picked.filter(p => providers.includes(p))
  const shown = models.filter(m => !active.length || active.includes(providerOf(m))).sort()
  function toggle(p: string) {
    const next = picked.includes(p) ? picked.filter(x => x !== p) : [...picked, p]
    setPicked(next); localStorage.setItem('providers', JSON.stringify(next))
  }

  const label = (v: string) => {
    if (!v.startsWith('custom:')) return v
    const c = custom.find(x => 'custom:' + x.id === v)
    return c ? `自定义 · ${c.name}（${c.model}）` : '（已删除）'
  }

  if (!form) return <main>{log || '正在读取设置…'}</main>

  // 每个操作都先保存当前表单，避免测试到旧配置
  async function run(action: 'save' | 'models' | 'test') {
    setBusy(true); setLog('处理中…'); setLines([])
    setPercent(action === 'test' ? 0 : undefined)
    try {
      const saved = await window.api.save({ baseUrl: form!.baseUrl, models: form!.models }, key || undefined)
      if (!saved.ok) return setLog(saved.error)
      setForm(saved.data); setHasKey(saved.data.hasKey); setKey('')
      if (action === 'save') return setLog('已保存')
      if (action === 'models') {
        const r = await window.api.listModels()
        if (!r.ok) return setLog(r.error)
        setModels(r.data); return setLog(`拉取到 ${r.data.length} 个模型，勾选服务商后点模型框选择`)
      }
      setLog('正在测试…')
      const r = await window.api.test()
      setLog(r.ok ? r.data.join('\n') : r.error)
    } finally { setBusy(false) }
  }

  return (
    <main className="settings">
      <div className="settings-head">
        <button onClick={onBack}>← 返回会话</button>
        <h1>设置</h1>
      </div>
      <ProfileCard />
      <Card title="默认接口">
      <label>接口地址
        <input value={form.baseUrl} onChange={e => setForm({ ...form, baseUrl: e.target.value })} />
      </label>
      <label>密钥
        <input type="password" value={key} onChange={e => setKey(e.target.value)}
          placeholder={hasKey ? '已设置，留空则不修改' : '粘贴你的密钥'} />
      </label>
      <div className="actions">
        <button className="primary" disabled={busy} onClick={() => run('save')}>保存</button>
        <button disabled={busy} onClick={() => run('models')}>拉取模型</button>
        <button disabled={busy} onClick={() => run('test')}>测试连接</button>
      </div>
      {percent !== undefined && (
        <div className="progress">
          <progress max={100} value={percent} aria-label="测试进度" />
          <span>{percent}%</span>
        </div>
      )}
      <pre aria-live="polite">{log}</pre>
      {lines.length > 0 && <pre className="log">{lines.join('\n')}</pre>}
      </Card>
      {providers.length > 0 && (
        <Card title="只看这些服务商（不勾选则全部显示）"><div className="providers">
          {providers.map(p => (
            <label key={p} className="chip"><input type="checkbox" checked={picked.includes(p)}
              onChange={() => toggle(p)} />{p}</label>
          ))}
        </div></Card>
      )}
      <CustomModels items={custom} onChange={(next) => {
        setCustom(next)
        // 删掉的模型从成员选择里清除
        const models = { ...form.models }
        for (const m of MEMBERS)
          if (models[m.id]?.startsWith('custom:') && !next.some(c => 'custom:' + c.id === models[m.id])) models[m.id] = ''
        const backups = { ...form.backups }
        for (const id of Object.keys(backups))
          if (backups[id]?.startsWith('custom:') && !next.some(c => 'custom:' + c.id === backups[id])) backups[id] = ''
        setForm({ ...form, models, backups })
      }} />
      <Roles members={members} models={form.models} label={label}
        options={[...custom.map(c => 'custom:' + c.id), ...shown]}
        backups={form.backups ?? {}}
        onSave={async (m, model, spare) => {
          const error = await onMember(m)
          if (error) return error
          const r = await window.api.save({ baseUrl: form.baseUrl, models: { ...form.models, [m.id]: model }, backups: { [m.id]: spare } }, key || undefined)
          if (!r.ok) return r.error
          setForm(r.data); setHasKey(r.data.hasKey); setKey('')
          return ''
        }} />
      <Usage members={members} visible={visible} />
      <Pricing visible={visible} />
      <Totals visible={visible} />
      <Recap options={[...custom.map(c => 'custom:' + c.id), ...shown]} label={label} />
      <Privacy />
      <Database />
    </main>
  )
}
