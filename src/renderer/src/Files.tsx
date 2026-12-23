import { useState } from 'react'
import { fileBlocks, isSvg } from '../../shared/blocks'

// 图标栏里的保存按钮：只有一个可保存项时点了直接存，多个时弹出小菜单
export default function SaveButton({ text }: { text: string }) {
  const [note, setNote] = useState('')
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState(false)
  if (!/```|~~~/.test(text)) return null
  const items = fileBlocks(text).flatMap(({ path, body }) => {
    const name = path.split(/[\\/]/).pop()!
    const stem = name.replace(/\.[^.]+$/, '')
    const extra = isSvg(body) ? ['png', 'ico'].filter(t => !name.endsWith('.' + t)) : []
    return [{ label: `保存 ${name}`, file: name, body }, ...extra.map(t => ({ label: `存为 ${t.toUpperCase()}（${stem}）`, file: `${stem}.${t}`, body }))]
  })
  if (!items.length) return null

  async function save(file: string, body: string) {
    setOpen(false); setNote('正在保存…')
    const r = await window.api.saveFile(file, body)
    setNote(r.ok ? `已保存到：${r.data}` : `保存失败：${r.error}`)
    if (r.ok) { setDone(true); setTimeout(() => setDone(false), 1500) }
  }
  const single = items.length === 1 ? items[0] : undefined
  const label = single ? single.label : '保存文件'
  return (
    <>
      <span className="save" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}>
        <button title={label} aria-label={label} aria-expanded={single ? undefined : open}
          onClick={() => single ? void save(single.file, single.body) : setOpen(o => !o)}>
          <svg viewBox="0 0 24 24"><path d={done ? 'M5 12l5 5 9-10' : 'M12 4v11M7 10l5 5 5-5M5 20h14'} /></svg>
        </button>
        {open && (
          <span className="save-menu">
            {items.map((x, i) => <button key={i} onClick={() => void save(x.file, x.body)}>{x.label}</button>)}
          </span>
        )}
      </span>
      {note && <small className="save-note">{note}</small>}
    </>
  )
}
