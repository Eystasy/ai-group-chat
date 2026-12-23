import { useEffect, useRef, useState, type CSSProperties } from 'react'

export interface View { font: string; size: number; bg: 'default' | 'color' | 'image'; color: string; image: string }
// 手机上默认字号大一些
const DEFAULT: View = { font: '', size: 'Capacitor' in window ? 16 : 14, bg: 'default', color: '#f3ead7', image: '' }
const FONTS = [['默认', ''], ['微软雅黑', '"Microsoft YaHei", "PingFang SC"'], ['宋体', 'SimSun, "Songti SC", serif'],
  ['黑体', 'SimHei, "Heiti SC"'], ['楷体', 'KaiTi, "Kaiti SC", serif'], ['仿宋', 'FangSong, STFangsong, serif'],
  ['等线', 'DengXian, "PingFang SC"'], ['等宽', 'Consolas, "Cascadia Mono", monospace']]
const COLORS = ['#ffffff', '#f3ead7', '#e3f0e3', '#e4eef8', '#f8e8ec', '#2b2f36', '#14202b']

export function loadView(): View {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem('chatView') ?? '{}') } }
  catch { return DEFAULT }
}
// 只返回聊天消息区域用的样式
export function viewStyle(v: View): CSSProperties {
  const s: Record<string, string> = { '--chat-size': v.size + 'px' }
  if (v.font) s.fontFamily = v.font
  if (v.bg === 'color') s.background = v.color
  if (v.bg === 'image' && v.image) s.background = `url("${v.image}") center / cover no-repeat`
  return s
}

// 大图先缩小再保存，避免超出本地存储上限
async function shrink(file: File) {
  const img = await createImageBitmap(file)
  const k = Math.min(1, 1920 / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * k); canvas.height = Math.round(img.height * k)
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height)
  g.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.85)
}

export default function ViewSettings({ value, onChange, onClose }: { value: View; onChange: (v: View) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    dialog.current!.showModal()
    const dark = document.documentElement.dataset.theme === 'dark'
    void window.api.theme(dark, true)
    return () => { void window.api.theme(dark, false) }
  }, [])
  function set(patch: Partial<View>) {
    const next = { ...value, ...patch }
    onChange(next)
    try { localStorage.setItem('chatView', JSON.stringify(next)); setError('') }
    catch { setError('存储空间不足，本次设置重启后不会保留') }
  }
  return (
    <dialog ref={dialog} className="view-card" aria-label="视图设置" onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
      <div>
        <h2>视图设置</h2>
        <label>字体
          <select value={value.font} onChange={e => set({ font: e.target.value })}>
            {FONTS.map(([name, v]) => <option key={name} value={v}>{name}</option>)}
          </select></label>
        <label>字号：{value.size}px
          <input type="range" min={12} max={22} value={value.size} onChange={e => set({ size: Number(e.target.value) })} /></label>
        <p className="sample" style={{ fontFamily: value.font || undefined, fontSize: value.size }}>预览：今天吃什么？Hello 123</p>
        <p>对话背景</p>
        <div className="seg">
          {([['default', '默认'], ['color', '纯色'], ['image', '图片']] as const).map(([id, name]) =>
            <button key={id} aria-pressed={value.bg === id} onClick={() => set({ bg: id })}>{name}</button>)}
        </div>
        {value.bg === 'color' && <div className="swatches">
          {COLORS.map(c => <button key={c} title={c} aria-pressed={value.color === c} style={{ background: c }} onClick={() => set({ color: c })} />)}
          <input type="color" title="自定义颜色" value={value.color} onChange={e => set({ color: e.target.value })} />
        </div>}
        {value.bg === 'image' && <>
          <label className="import">{value.image ? '更换图片' : '导入图片'}
            <input type="file" accept="image/*" onChange={e => {
              const file = e.target.files?.[0]; e.target.value = ''
              if (file) shrink(file).then(image => set({ image }), () => setError('这张图片无法读取'))
            }} /></label>
          {value.image && <img className="thumb" src={value.image} alt="当前背景图" />}
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="foot-actions">
          <button onClick={() => set(DEFAULT)}>恢复默认</button>
          <button className="primary" onClick={() => dialog.current!.close()}>完成</button>
        </div>
      </div>
    </dialog>
  )
}
