import { useEffect, useRef } from 'react'

const EVENT = 'usage-changed'
export async function reset(kind: 'today' | 'bill' | 'prices' | 'total') {
  const r = await window.api.reset(kind)
  if (r.ok && r.data) window.dispatchEvent(new Event(EVENT))
  return r.ok && r.data
}
// 可见时定时刷新（跨过 00:00 会自动归零），重置后立即刷新
export function useLive(load: () => unknown, visible = true) {
  const latest = useRef(load)
  latest.current = load
  useEffect(() => {
    if (!visible) return
    const run = () => void latest.current()
    run()
    const timer = setInterval(run, 10_000)
    window.addEventListener(EVENT, run)
    return () => { clearInterval(timer); window.removeEventListener(EVENT, run) }
  }, [visible])
}
