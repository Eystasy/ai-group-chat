import { createPortal } from 'react-dom'

export interface Tip { id: string; top: number; left: number }

function ago(time: number) {
  const min = Math.floor((Date.now() - time) / 60_000)
  return min < 1 ? '刚刚' : min < 60 ? `${min} 分钟前` : min < 1440 ? `${Math.floor(min / 60)} 小时前` : `${Math.floor(min / 1440)} 天前`
}

export default function SessionTip({ tip, sessions, running }: { tip?: Tip; sessions: { id: string; name: string; time: number }[]; running: string }) {
  const s = sessions.find(x => x.id === tip?.id)
  if (!tip || !s) return null
  return createPortal(
    <div className="session-tip" role="tooltip" style={{ top: Math.min(tip.top, window.innerHeight - 100), left: tip.left }}>
      <small><span>{new Date(s.time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
        <span>{s.id === running ? '正在会话' : ago(s.time)}</span></small>
      <b>{s.name}</b>
    </div>, document.body)
}
