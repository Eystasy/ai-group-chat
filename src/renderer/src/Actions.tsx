import { useState } from 'react'
import SaveButton from './Files'

const ICONS = {
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  speak: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',
  up: 'M7 11v9H4v-9zM7 11l4-8c2 0 3 1 2.5 3L13 9h5c1.500 0 2.300 1 2 2.500l-1.500 7c-.3 1-1 1.500-2 1.500H7',
  down: 'M7 13V4H4v9zM7 13l4 8c2 0 3-1 2.500-3L13 15h5c1.500 0 2.300-1 2-2.500l-1.500-7C18.200 4.500 17.500 4 16.500 4H7',
  redo: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
  fork: 'M6 3v12M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6M18 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6M18 9c0 5-6 6-12 6',
  done: 'M5 12l5 5 9-10'
}
export const ago = (t: number) => {
  const m = Math.floor((Date.now() - t) / 60000)
  return m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : `${Math.floor(m / 1440)} 天前`
}

export default function Actions({ text, when, mine, busy, onRedo, onFork }: { text: string; when: string; mine: boolean; busy: boolean; onRedo: () => void; onFork: () => void }) {
  const key = 'vote:' + text.length + ':' + text.slice(0, 60)
  const [, setVotes] = useState(0)
  const vote = localStorage.getItem(key)
  const [copied, setCopied] = useState(false)
  const button = (icon: keyof typeof ICONS, label: string, run: () => void, on = false, off = false) => (
    <button title={label} aria-label={label} aria-pressed={on} disabled={off} onClick={run}>
      <svg viewBox="0 0 24 24"><path d={ICONS[icon]} /></svg>
    </button>
  )
  const rate = (v: string) => {
    const next = vote === v ? null : v
    if (next) localStorage.setItem(key, next); else localStorage.removeItem(key)
    setVotes(n => n + 1)
  }
  return (
    <div className="bar">
      {button(copied ? 'done' : 'copy', '复制', () => { void navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500) })}
      {!mine && <>
        {button('speak', '朗读（再点停止）', () => {
          if (speechSynthesis.speaking) return speechSynthesis.cancel()
          const u = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, '（代码略）'))
          u.lang = 'zh-CN'; speechSynthesis.speak(u)
        })}
        {button('up', '赞', () => rate('up'), vote === 'up')}
        {button('down', '踩', () => rate('down'), vote === 'down')}
        {button('redo', '重新生成', onRedo, false, busy)}
      </>}
      {button('fork', '从此分叉', onFork, false, busy)}
      <SaveButton text={text} />
      <small>{when}</small>
    </div>
  )
}
