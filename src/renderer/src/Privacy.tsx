import { useEffect, useState } from 'react'

export default function Privacy() {
  const [on, setOn] = useState(true)
  const [words, setWords] = useState('')
  const [note, setNote] = useState('')
  async function load(next?: { on: boolean; words: string[] }) {
    const r = await window.api.maskConfig(next)
    if (!r.ok) return setNote(r.error)
    setOn(r.data.on); setWords(r.data.words.join('\n'))
    if (next) setNote('已保存')
  }
  useEffect(() => { void load() }, [])
  return (
    <section className="custom">
      <strong>敏感信息脱敏</strong>
      <label className="chip"><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} />发送前隐藏手机号、身份证号、邮箱、密钥</label>
      <label>自定义隐藏词（每行一个）<textarea rows={3} value={words} onChange={e => setWords(e.target.value)} /></label>
      <p>图片里的信息识别不了，文字也不能保证全部识别。</p>
      <div className="actions"><button onClick={() => load({ on, words: words.split('\n') })}>保存脱敏设置</button></div>
      <p aria-live="polite">{note}</p>
    </section>
  )
}
