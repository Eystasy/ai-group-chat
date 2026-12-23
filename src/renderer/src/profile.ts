import { useSyncExternalStore } from 'react'

export interface Profile { name: string; avatar: number; image: string }
function read(): Profile {
  const def = { name: '', avatar: 0, image: '' }
  try { return { ...def, ...JSON.parse(localStorage.getItem('profile') ?? '{}') } }
  catch { return def }
}
let current = read()
const listeners = new Set<() => void>()
export function saveProfile(next: Profile) {
  localStorage.setItem('profile', JSON.stringify(next))
  current = next; listeners.forEach(f => f())
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const useProfile = () => useSyncExternalStore(subscribe, () => current)
