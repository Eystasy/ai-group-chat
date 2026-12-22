import { app } from 'electron'
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { writeBackup } from './backup'
import { load } from './settings'

export const folder = () => join(app.getPath('userData'), '自动备份')
export function listBackups() {
  try { return readdirSync(folder()).filter(f => /^自动备份-\d+\.db$/.test(f)).sort().reverse() } catch { return [] }
}
// 到期才备份，保留最近 5 份；不传密码，所以不含 API Key
export async function autoBackup(db: DatabaseSync) {
  const every = (await load()).auto ?? 'off'
  if (every === 'off') return
  const last = listBackups()[0]
  const gap = (every === 'day' ? 1 : 7) * 86_400_000
  if (last && Date.now() - statSync(join(folder(), last)).mtimeMs < gap) return
  mkdirSync(folder(), { recursive: true })
  await writeBackup(db, join(folder(), `自动备份-${new Date().toLocaleString('sv').replace(/\D/g, '')}.db`), '', '{}')
  for (const old of listBackups().slice(5)) rmSync(join(folder(), old), { force: true })
}
