import { memo } from 'react'
import Actions from './Actions'
import Attachments from './Attachments'
import Avatar from './Avatar'
import Bubble from './Bubble'
import VoteCard from './VoteCard'
import { Me } from './ProfileCard'
import { useProfile } from './profile'
import { VOTE } from '../../shared/vote'
import { isSolo, memberOf, type Attachment, type MemberId } from '../../shared/types'

export interface Item { id: number; from: MemberId | 'user'; text: string; files?: Attachment[]; time: string; at: number; start?: number; seconds?: number; live?: boolean }
const info = (id: string): { name: string; avatar?: number } | undefined => id === 'ai' ? { name: 'AI 助手' } : memberOf(id)

type Props = { m: Item; thinking: string; when: string; busy: boolean; redoing: boolean; onRedo: (m: Item) => void; onFork: (m: Item) => void }

// memo：只有自己的内容变了才重新渲染，别的消息在输出、你在打字时都不动
export default memo(function Message({ m, thinking, when, busy, redoing, onRedo, onFork }: Props) {
  const profile = useProfile()
  // 可能是 PASS 的半截内容先不显示
  const text = m.from !== 'user' && !isSolo(m.from) && 'PASS'.startsWith(m.text.trim().toUpperCase()) ? '' : m.text
  return (
    <div className={m.from === 'user' ? 'msg mine' : 'msg'}>
      {m.from === 'ai' ? <span className="avatar solo-face">AI</span> : m.from === 'user' ? <Me /> : <Avatar i={info(m.from)?.avatar} />}
      <div className="body">
        <small>{info(m.from)?.name ?? (m.from === 'vote' ? '投票' : profile.name || '我')} · {m.time}</small>
        {thinking && <small className="think">{thinking}</small>}
        {text && (m.from === 'vote' && m.text.startsWith(VOTE) ? <VoteCard text={m.text} /> : <Bubble text={text} plain={m.from === 'user'} live={m.live || redoing} />)}
        <Attachments files={m.files ?? []} />
        {redoing && <small>重新生成中…</small>}
        {text && <Actions text={m.text} when={when} mine={m.from === 'user' || m.from === 'vote'} busy={busy}
          onRedo={() => onRedo(m)} onFork={() => onFork(m)} />}
      </div>
    </div>
  )
})
