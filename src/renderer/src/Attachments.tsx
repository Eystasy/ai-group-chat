import type { Attachment } from '../../shared/types'

export default function Attachments({ files, onRemove }: { files: Attachment[]; onRemove?: (i: number) => void }) {
  if (!files.length) return null
  return (
    <div className="attachments">
      {files.map((f, i) => (
        <span key={i} title={f.name}>
          {f.kind === 'image' ? <img src={f.data} alt={f.name} /> : <>📄 {f.name}</>}
          {onRemove && <button aria-label={`移除 ${f.name}`} onClick={() => onRemove(i)}>✕</button>}
        </span>
      ))}
    </div>
  )
}
