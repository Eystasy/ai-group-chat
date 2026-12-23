import { app } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { addLedger } from './ledger'

interface Data { limit: number; day: string; used: Record<string, { tokens: number; estimated: boolean }>; models?: Record<string, number>; warned?: boolean }
const file = () => join(app.getPath('userData'), 'usage.json')
function load(): Data {
  const day = new Date().toLocaleDateString('sv')
  let d: Data = { limit: 0, day, used: {} }
  try { d = JSON.parse(readFileSync(file(), 'utf8')) } catch { /* 首次使用 */ }
  return d.day === day ? d : { limit: d.limit, day, used: {} }
}
const save = (d: Data) => writeFileSync(file(), JSON.stringify(d))
const sum = (d: Data) => Object.values(d.used).reduce((n, x) => n + x.tokens, 0)
export const usage = (limit?: number) => {
  const d = load()
  if (limit !== undefined) { d.limit = Math.max(0, Math.floor(limit) || 0); d.warned = false; save(d) }
  return { limit: d.limit, total: sum(d), used: d.used, models: d.models ?? {} }
}
export const overLimit = () => { const d = load(); return !!d.limit && sum(d) >= d.limit }
// 记录用量；首次达到上限的 80% 时返回提醒
export function record(id: string, tokens: number, estimated: boolean, model: string) {
  const d = load(), old = d.used[id] ?? { tokens: 0, estimated: false }
  d.used[id] = { tokens: old.tokens + tokens, estimated: old.estimated || estimated }
  if (model) d.models = { ...d.models, [model]: (d.models?.[model] ?? 0) + tokens }
  const warn = !!d.limit && !d.warned && sum(d) >= d.limit * 0.8
  if (warn) d.warned = true
  save(d)
  addLedger(model || '未知模型', tokens)
  return warn ? '今日用量已超过上限的 80%' : ''
}
// all：今日用量从零开始；bill：只清今日费用，用量保留
export function resetToday(kind: 'all' | 'bill') {
  const d = load()
  d.models = {}
  if (kind === 'all') { d.used = {}; d.warned = false }
  save(d)
}
export const estimate = (s: string) => { const ascii = s.replace(/[^\x00-\x7f]/g, '').length; return Math.ceil(ascii / 4) + s.length - ascii }
