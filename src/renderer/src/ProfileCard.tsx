import { useState } from 'react'
import Avatar, { AVATARS } from './Avatar'
import Card from './Card'
import { saveProfile, useProfile, type Profile } from './profile'

export function Me({ size }: { size?: number }) {
  const p = useProfile()
  return p.image ? <img className="avatar me" src={p.image} width={size ?? 40} height={size ?? 40} alt="我的头像" /> : <Avatar i={p.avatar} size={size} />
}

// 居中裁成正方形并缩小后保存
async function square(file: File) {
  const img = await createImageBitmap(file), side = Math.min(img.width, img.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  canvas.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 128, 128)
  return canvas.toDataURL('image/png')
}

export default function ProfileCard() {
  const saved = useProfile()
  const [draft, setDraft] = useState<Profile>(saved)
  const [note, setNote] = useState('')
  const change = (patch: Partial<Profile>) => { setDraft({ ...draft, ...patch }); setNote('') }
  return (
    <Card title="个人资料">
      <label>昵称<input value={draft.name} maxLength={20} placeholder="我" onChange={e => change({ name: e.target.value })} /></label>
      <div>头像
        <div className="avatars">
          {draft.image && <button aria-pressed="true" title="自定义头像"><img src={draft.image} width={34} height={34} alt="自定义头像" /></button>}
          {AVATARS.map((a, i) => <button key={i} title={a[0]} aria-pressed={!draft.image && draft.avatar === i}
            onClick={() => change({ avatar: i, image: '' })}><Avatar i={i} size={34} /></button>)}
        </div>
      </div>
      <label className="upload">上传自己的头像图片
        <input type="file" accept="image/*" onChange={e => {
          const file = e.target.files?.[0]; e.target.value = ''
          if (file) square(file).then(image => change({ image }), () => setNote('这张图片无法读取'))
        }} /></label>
      <div className="actions"><button onClick={() => {
        try { saveProfile({ ...draft, name: draft.name.trim() }); setNote('已保存') }
        catch { setNote('存储空间不足，未保存') }
      }}>保存个人资料</button></div>
      <p aria-live="polite">{note}</p>
    </Card>
  )
}
