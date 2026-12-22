import { useState } from 'react'
import { fileBlocks, isSvg } from '../../shared/blocks'

export default function Files({ text }: { text: string }) {
  const [note, setNote] = useState('')
  async function save(path: string, body: string) {
    setNote('正在保存…')
    const r = await window.api.saveFile(path, body)
    setNote(r.ok ? `已保存到：${r.data}` : `保存失败：${r.error}`)
  }
  return (
    <div className="files">
      {fileBlocks(text).map(({ path, body }, n) => {
        const name = path.split(/[\\/]/).pop()!
        const stem = name.replace(/\.[^.]+$/, '')
        return (
          <div key={n}>
            {isSvg(body) && <img alt={name} width={96} height={96} src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(body)} />}
            <button onClick={() => save(name, body)}>保存 {name}</button>
            {isSvg(body) && ['png', 'ico'].filter(t => !name.endsWith('.' + t)).map(t =>
              <button key={t} onClick={() => save(`${stem}.${t}`, body)}>存为 {t.toUpperCase()}</button>)}
          </div>
        )
      })}
      {note && <small>{note}</small>}
    </div>
  )
}
