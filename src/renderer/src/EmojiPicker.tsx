import Icon from './Icons'
import { useState } from 'react'

const GROUPS = [
  ['😀', '表情', '🙂 😀 😄 😁 😆 😅 🤣 😂 😊 😇 🥰 😍 🤩 😘 😗 😚 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🫢 🫣 🤫 🤔 🫡 🤐 🤨 😐 😑 😶 🫠 😏 😒 🙄 😬 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 🙁 😮 😲 😳 🥺 🥹 😧 😨 😰 😥 😢 😭 😱 😖 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 💀 🤡'],
  ['👍', '手势', '👍 👎 👌 🤌 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 👋 👏 🙌 🫶 👐 🤲 🤝 🙏 ✍️ 💪 👀 🫵 🤷 🤦 🙆 🙅 💁 🙋'],
  ['❤️', '爱心与庆祝', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 💕 💖 💯 💢 💥 💦 💤 🔥 ✨ ⭐ 🌟 🎉 🎊 🎁 🎂 🏆 ✅ ❌ ❓ ❗'],
  ['🐱', '动物与食物', '🐱 🐶 🐰 🐻 🐼 🐨 🐸 🐥 🐧 🦊 🐷 🐵 🐯 🌹 🌞 🌙 🌧️ ☕ 🍵 🍺 🥤 🍎 🍉 🍓 🥔 🌶️ 🥬 🍚 🍜 🍲 🥟 🍗 🍔 🍕 🍰']
]
const load = (): string[] => {
  try { return JSON.parse(localStorage.getItem('recentEmoji') ?? '[]') } catch { return [] }
}

export default function EmojiPicker({ onPick }: { onPick: (e: string) => void }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState(0)
  const [recent, setRecent] = useState(load)

  function pick(e: string) {
    const next = [e, ...recent.filter(x => x !== e)].slice(0, 10)
    setRecent(next); localStorage.setItem('recentEmoji', JSON.stringify(next))
    setOpen(false); onPick(e)
  }
  const grid = (list: string[]) => (
    <div className="grid">{list.map(e => <button key={e} onClick={() => pick(e)}>{e}</button>)}</div>
  )

  return (
    <div className="emoji" onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <button title="表情" aria-expanded={open} onClick={() => setOpen(!open)}><Icon n="smile" />表情</button>
      {open && (
        <div className="panel" tabIndex={-1}>
          <div className="scroller" key={tab}>
            {recent.length > 0 && <><small>最近使用</small>{grid(recent)}</>}
            <small>{GROUPS[tab][1]}</small>
            {grid(GROUPS[tab][2].split(' '))}
          </div>
          <div className="tabs">{GROUPS.map(([icon, name], i) =>
            <button key={name} title={name} aria-pressed={i === tab} onClick={() => setTab(i)}>{icon}</button>)}</div>
        </div>
      )}
    </div>
  )
}
