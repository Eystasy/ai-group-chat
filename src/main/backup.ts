import { app, dialog, type BrowserWindow } from 'electron'
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { importTables } from './merge'
import { checkUrl, decrypt, encrypt, load, store } from './settings'

const stamp = () => new Date().toLocaleString('sv').replace(/\D/g, '')
function seal(text: string, password: string) {
  const salt = randomBytes(16), iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', scryptSync(password, salt, 32), iv)
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return Buffer.concat([salt, iv, c.getAuthTag(), data]).toString('base64')
}
function unseal(value: string, password: string) {
  const b = Buffer.from(value, 'base64')
  const d = createDecipheriv('aes-256-gcm', scryptSync(password, b.subarray(0, 16), 32), b.subarray(16, 28))
  d.setAuthTag(b.subarray(28, 44))
  try { return Buffer.concat([d.update(b.subarray(44)), d.final()]).toString('utf8') }
  catch { throw new Error('密钥保护密码不对') }
}

export async function exportData(win: BrowserWindow, db: DatabaseSync, password: string, ui: string) {
  const r = await dialog.showSaveDialog(win, { defaultPath: join(app.getPath('documents'), `AI群聊备份-${stamp()}.db`), filters: [{ name: '数据库', extensions: ['db'] }] })
  if (!r.filePath) return ''
  await writeBackup(db, r.filePath, password, ui)
  return `已导出到：${r.filePath}${password ? '（含密钥）' : '（未填密码，不含密钥）'}`
}

export async function writeBackup(db: DatabaseSync, path: string, password: string, ui: string) {
  const s = await load()
  const key = (k?: string) => k && password ? seal(decrypt(k), password) : ''
  const settings = { ...s, key: key(s.key), custom: s.custom.map(c => ({ ...c, key: key(c.key) })) }
  await rm(path, { force: true })
  db.prepare('VACUUM INTO ?').run(path)
  const out = new DatabaseSync(path)
  out.exec('CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT)')
  const put = out.prepare('INSERT INTO meta VALUES(?,?)')
  put.run('settings', JSON.stringify(settings)); put.run('ui', ui)
  out.close()
}

export async function importData(win: BrowserWindow, db: DatabaseSync, password: string, before: () => void, chosen = '') {
  const file = chosen || (await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: '数据库', extensions: ['db'] }] })).filePaths[0]
  if (!file) return
  const src = new DatabaseSync(file, { readOnly: true })
  try {
    let meta: any[]
    try { meta = src.prepare('SELECT k,v FROM meta').all() } catch { throw new Error('这不是本软件导出的备份文件') }
    const value = (k: string) => meta.find(x => x.k === k)?.v ?? '{}'
    const { response } = await dialog.showMessageBox(win, { type: 'question', message: '怎么导入？', buttons: ['合并', '覆盖', '取消'], defaultId: 0, cancelId: 2,
      detail: '合并：保留现有内容，只添加缺少的记录和设置。\n覆盖：用备份替换现有的记录和设置（会先自动备份聊天记录）。\n正在进行的讨论会停止。' })
    if (response === 2) return
    const replace = response === 1
    const theirs = JSON.parse(value('settings')), mine = await load()
    // 密钥先全部解开、换成本机加密，密码不对就什么都不改；不填密码则跳过密钥
    const local = (k: string) => k && password ? encrypt(unseal(k, password)) : ''
    const incoming = { ...theirs, baseUrl: theirs.baseUrl ? checkUrl(theirs.baseUrl) : '', key: local(theirs.key),
      custom: (theirs.custom ?? []).map((c: any) => ({ ...c, baseUrl: checkUrl(c.baseUrl), key: local(c.key) })) }
    before()
    if (replace) db.prepare('VACUUM INTO ?').run(join(app.getPath('userData'), `导入前备份-${stamp()}.db`))
    importTables(db, src, replace)
    // 本机密钥只在接口地址相同时沿用，避免发到别的地址
    const keep = (a: any, b: any) => a.key || (b && b.baseUrl === a.baseUrl ? b.key : '')
    if (replace) {
      await store({ ...incoming, key: keep(incoming, mine), custom: incoming.custom.map((c: any) => ({ ...c, key: keep(c, mine.custom.find(x => x.id === c.id)) })) })
    } else {
      const models = { ...mine.models }
      for (const [id, m] of Object.entries(incoming.models ?? {})) models[id] ||= m as string
      const backups = { ...mine.backups }
      for (const [id, m] of Object.entries(incoming.backups ?? {})) backups[id] ||= m as string
      const extra = incoming.custom.filter((c: any) => !mine.custom.some(x => x.id === c.id))
        .map((c: any) => mine.custom.some(x => x.name === c.name) ? { ...c, name: c.name + '（导入）' } : c)
      const main = mine.key ? { baseUrl: mine.baseUrl, key: mine.key } : incoming.key ? { baseUrl: incoming.baseUrl, key: incoming.key } : {}
      await store({ ...mine, ...main, models, backups, custom: [...mine.custom.map(c => ({ ...c, key: c.key || keep(c, incoming.custom.find((x: any) => x.id === c.id)) })), ...extra] })
    }
    return { ui: value('ui'), replace }
  } finally { src.close() }
}
