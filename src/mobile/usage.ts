// 用量和费用。规则与桌面版 main/usage.ts、main/ledger.ts 一致
import { defaultPrice } from '../shared/prices'
import { MEMBERS, type PriceRow } from '../shared/types'
import type { Driver } from './driver'
import { getSettings, readJson, writeJson } from './settings'

interface Today { limit: number; day: string; used: Record<string, { tokens: number; estimated: boolean }>; models: Record<string, number>; warned?: boolean }
export const hooks = { notice: (_: string) => {} }

const today = () => new Date().toLocaleDateString('sv')
const sum = (d: Today) => Object.values(d.used).reduce((n, x) => n + x.tokens, 0)
let db: Driver
let prices: Record<string, number> = {}
const priceOf = (model: string) => prices[model] ?? defaultPrice(model)

async function load(): Promise<Today> {
  const d = await readJson<Today>('usage', { limit: 0, day: today(), used: {}, models: {} })
  // 过了 0 点从零开始，上限保留
  return d.day === today() ? d : { limit: d.limit, day: today(), used: {}, models: {} }
}
const save = (d: Today) => writeJson('usage', d)
// 读改写逐个执行，避免互相覆盖
let queue: Promise<unknown> = Promise.resolve()
const locked = <T>(work: () => Promise<T>) => {
  const next = queue.then(work, work)
  queue = next.catch(() => {})
  return next
}

export async function openUsage(driver: Driver) {
  db = driver
  await db.run('CREATE TABLE IF NOT EXISTS daily(day TEXT, model TEXT, tokens INTEGER, cost REAL, PRIMARY KEY(day, model))')
  prices = await readJson('prices', {} as Record<string, number>)
}

export const estimate = (s: string) => { const ascii = s.replace(/[^\x00-\x7f]/g, '').length; return Math.ceil(ascii / 4) + s.length - ascii }
export const overLimit = async () => { const d = await load(); return !!d.limit && sum(d) >= d.limit }

// 记账失败不能影响回复
export const record = (id: string, tokens: number, estimated: boolean, model: string) => locked(async () => {
  const d = await load(), old = d.used[id] ?? { tokens: 0, estimated: false }
  d.used[id] = { tokens: old.tokens + tokens, estimated: old.estimated || estimated }
  d.models[model] = (d.models[model] ?? 0) + tokens
  const warn = !!d.limit && !d.warned && sum(d) >= d.limit * 0.8
  if (warn) d.warned = true
  await save(d)
  await db.run('INSERT INTO daily VALUES(?,?,?,?) ON CONFLICT(day, model) DO UPDATE SET tokens=tokens+excluded.tokens, cost=cost+excluded.cost',
    [today(), model, tokens, tokens * (priceOf(model) ?? 0) / 1e6])
  const year = new Date(); year.setFullYear(year.getFullYear() - 1)
  await db.run('DELETE FROM daily WHERE day<?', [year.toLocaleDateString('sv')])
  if (warn) hooks.notice('今日用量已超过上限的 80%')
}).catch(e => hooks.notice(`用量记录失败：${(e as Error).message}`))

export const usage = (limit?: number) => locked(async () => {
  const d = await load()
  if (limit !== undefined) { d.limit = Math.max(0, Math.floor(limit) || 0); d.warned = false; await save(d) }
  let cost = 0, unpriced = 0
  for (const [model, tokens] of Object.entries(d.models)) {
    const price = priceOf(model)
    if (price !== undefined) cost += tokens * price / 1e6
    else unpriced += tokens
  }
  return { limit: d.limit, total: sum(d), used: d.used, cost, unpriced }
})

// 只有当天的费用随单价调整，往日金额固定
async function setPrices(next: Record<string, number>) {
  await writeJson('prices', next)
  prices = next
  for (const r of await db.all('SELECT model,tokens FROM daily WHERE day=?', [today()]))
    await db.run('UPDATE daily SET cost=? WHERE day=? AND model=?', [r.tokens * (priceOf(r.model) ?? 0) / 1e6, today(), r.model])
}

// 在用的模型和单价；传入 null 表示恢复默认价
export const priceConfig = (next?: Record<string, number | null>) => locked(async (): Promise<PriceRow[]> => {
  if (next) {
    const changed = { ...prices }
    for (const [model, v] of Object.entries(next)) {
      if (v === null) delete changed[model]
      else if (Number.isFinite(v) && v >= 0) changed[model] = v
    }
    await setPrices(changed)
  }
  const s = await getSettings()
  const use = new Map<string, Set<string>>()
  const add = (ref: string | undefined, who: string) => {
    if (!ref) return
    const model = ref.startsWith('custom:') ? s.custom.find(c => 'custom:' + c.id === ref)?.model : ref
    if (model) use.set(model, (use.get(model) ?? new Set()).add(who))
  }
  for (const m of MEMBERS.filter(m => m.enabled && !m.deleted)) { add(s.models[m.id], m.name); add(s.backups?.[m.id], m.name + '（备用）') }
  add((s as { summary?: { model: string } }).summary?.model, '摘要')
  for (const model of Object.keys((await load()).models)) if (!use.has(model)) use.set(model, new Set(['今日用过']))
  return [...use].map(([model, who]) => ({ model, used: [...who].join('、'), price: prices[model] ?? null, base: defaultPrice(model) ?? null }))
})

export async function readLedger() {
  const rows = await db.all('SELECT day, SUM(tokens) AS tokens, SUM(cost) AS cost FROM daily GROUP BY day ORDER BY day') as { day: string; tokens: number; cost: number }[]
  return {
    days: Object.fromEntries(rows.map(r => [r.day, { tokens: r.tokens, cost: r.cost }])),
    total: { tokens: rows.reduce((n, r) => n + r.tokens, 0), cost: rows.reduce((n, r) => n + r.cost, 0), count: rows.length, since: rows[0]?.day ?? '' }
  }
}

const CONFIRM = {
  today: '重置今日 Token 统计？\n今日用量和费用归零，每日上限重新计数。日历和累计记录不受影响。',
  bill: '重置今日计费数据？\n今日费用归零，Token 用量保留。日历和累计记录不受影响。',
  prices: '恢复默认计费设置？\n所有自定义单价将被清除。',
  total: '重置累计记录？\n一年内每天的用量和费用将被永久删除，无法撤销。'
}
export async function reset(kind: keyof typeof CONFIRM) {
  if (!window.confirm(CONFIRM[kind])) return false
  await locked(async () => {
    if (kind === 'total') return db.run('DELETE FROM daily')
    if (kind === 'prices') return setPrices({})
    const d = await load()
    d.models = {}
    if (kind === 'today') { d.used = {}; d.warned = false }
    await save(d)
  })
  return true
}
