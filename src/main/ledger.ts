import type { DatabaseSync } from 'node:sqlite'
import { defaultPrice } from '../shared/prices'

// 按“日期 + 模型”记账，保留一年。只有当天的费用会随单价调整，往日金额固定
let db: DatabaseSync
let prices: Record<string, number> = {}
const today = () => new Date().toLocaleDateString('sv')
const priceOf = (model: string) => prices[model] ?? defaultPrice(model) ?? 0

export function openLedger(database: DatabaseSync, seed: Record<string, number>) {
  db = database
  db.exec('CREATE TABLE IF NOT EXISTS daily(day TEXT, model TEXT, tokens INTEGER, cost REAL, PRIMARY KEY(day, model))')
  // 升级当天把已经产生的用量补记一次
  if (!db.prepare('SELECT 1 FROM daily WHERE day=?').get(today())) for (const [m, n] of Object.entries(seed)) addLedger(m, n)
}
export function addLedger(model: string, tokens: number) {
  db.prepare(`INSERT INTO daily VALUES(?,?,?,?)
    ON CONFLICT(day, model) DO UPDATE SET tokens=tokens+excluded.tokens, cost=cost+excluded.cost`)
    .run(today(), model, tokens, tokens * priceOf(model) / 1e6)
  const old = new Date(); old.setFullYear(old.getFullYear() - 1)
  db.prepare('DELETE FROM daily WHERE day<?').run(old.toLocaleDateString('sv'))
}
export function setPrices(next: Record<string, number> = {}) {
  prices = next
  for (const r of db.prepare('SELECT model,tokens FROM daily WHERE day=?').all(today()) as any[])
    db.prepare('UPDATE daily SET cost=? WHERE day=? AND model=?').run(r.tokens * priceOf(r.model) / 1e6, today(), r.model)
}
export function readLedger() {
  const rows = db.prepare('SELECT day, SUM(tokens) AS tokens, SUM(cost) AS cost FROM daily GROUP BY day ORDER BY day').all() as unknown as { day: string; tokens: number; cost: number }[]
  return {
    days: Object.fromEntries(rows.map(r => [r.day, { tokens: r.tokens, cost: r.cost }])),
    total: { tokens: rows.reduce((n, r) => n + r.tokens, 0), cost: rows.reduce((n, r) => n + r.cost, 0), count: rows.length, since: rows[0]?.day ?? '' }
  }
}
export const clearLedger = () => void db.exec('DELETE FROM daily')
