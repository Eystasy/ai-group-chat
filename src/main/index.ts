import { app, BrowserWindow, ipcMain, Menu, nativeTheme, net, shell } from 'electron'
import { exportData, importData } from './backup'
import { autoBackup, folder, listBackups } from './autobackup'
import { recap } from './summary'
import { openDb } from './db'
import { join, dirname, isAbsolute } from 'node:path'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { MEMBERS, speakerName, type Attachment, type Settings } from '../shared/types'
import { writeBlock } from './files'
import { createWork } from './work'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createScheduler } from './scheduler'
import { getSettings, saveSettings, saveCustom, deleteCustom, load, store, addOllama } from './settings'
import { mask } from './mask'
import * as ballot from '../shared/vote'
import { listModels, testModels } from './llm'
import { hooks, sendChat, stopChat } from './chat'
import { usage } from './usage'
import appIcon from '../../build/icon.png?asset'

let win: BrowserWindow

function handle(channel: string, fn: (...args: any[]) => Promise<unknown>) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (event.senderFrame !== win.webContents.mainFrame) return { ok: false, error: '来源无效' }
    try { return { ok: true, data: await fn(...args) } }
    catch (e) { return { ok: false, error: (e as Error).message } }
  })
}

// 标题栏颜色跟随软件主题
const overlay = (dark: boolean) => ({ color: dark ? '#111726' : '#f7f8fa', symbolColor: dark ? '#e6e6e6' : '#1d2a26', height: 31 })

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 680, autoHideMenuBar: true, icon: appIcon,
    titleBarStyle: 'hidden', titleBarOverlay: overlay(nativeTheme.shouldUseDarkColors),
    webPreferences: { preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault()
  })
  win.webContents.on('context-menu', (_, p) => {
    const item = (role: 'cut' | 'copy' | 'paste' | 'selectAll', label: string) => ({ role, label })
    const menu = p.isEditable ? [item('cut', '剪切'), item('copy', '复制'), item('paste', '粘贴'), item('selectAll', '全选')]
      : p.selectionText.trim() ? [item('copy', '复制')] : []
    if (menu.length) Menu.buildFromTemplate(menu).popup({ window: win })
  })
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && dev) win.loadURL(dev)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  handle('app:theme', async dark => {
    nativeTheme.themeSource = dark ? 'dark' : 'light'
    if (process.platform !== 'darwin') win.setTitleBarOverlay(overlay(!!dark))
  })
  handle('settings:get', getSettings)
  handle('settings:save', (s: Settings, key?: string) => saveSettings(s, key))
  handle('custom:save', saveCustom)
  handle('custom:delete', deleteCustom)
  handle('settings:models', listModels)
  handle('settings:test', () =>
    testModels(p => { if (!win.isDestroyed()) win.webContents.send('settings:test-progress', p) }))
  const db = openDb(join(app.getPath('userData'), 'chat.db'))
  let loaded = ''
  let lastReport = ''
  const chat = createScheduler({
    search: async q => {
      const { mask: hide } = await load()
      const res = await net.fetch('https://www.bing.com/search?format=rss&q=' + encodeURIComponent(hide?.on === false ? q : mask(q, hide?.words)), { signal: AbortSignal.timeout(8_000) })
      return [...(await res.text()).matchAll(/<item><title>(.*?)<\/title>.*?<description>(.*?)<\/description>/gs)]
        .slice(0, 5).map(m => `- ${m[1]}：${m[2]}`).join('\n').slice(0, 2000)
    },
    report: async (topic, body, log, label) => {
      const dir = join(app.getPath('documents'), 'AI群聊')
      await mkdir(dir, { recursive: true })
      const path = join(dir, `${label}汇报-${new Date().toLocaleString('sv').replace(/\D/g, '')}.md`)
      const lines = log.map(m => `**${m.from === 'user' ? '我' : speakerName(m.from)}**：${m.text}${m.files?.length ? `（附件：${m.files.map(x => x.name).join('、')}）` : ''}`).join('\n\n')
      await writeFile(path, `# ${label}：${topic}\n\n${body}\n\n---\n\n## 完整讨论记录\n\n${lines}\n`, 'utf8')
      return (lastReport = path)
    },
    save: db.add,
    speak: sendChat,
    abort: stopChat,
    members: async () => {
      const { models } = await getSettings()
      return db.active().filter(id => models[id])
    },
    emit: e => { if (!win.isDestroyed()) win.webContents.send('chat:event', e) }
  })
  let voting: { cancel: boolean } | undefined
  const notVoting = () => { if (voting) throw new Error('投票进行中，请稍候') }
  handle('chat:vote', async (q: string, list: string[]) => {
    notVoting()
    if (work.active() || chat.storming()) throw new Error('讨论或任务进行中，结束后再投票')
    const line = (s: string) => String(s).replace(/\s+/g, ' ').trim()
    const question = line(q), options = list.map(line).filter(Boolean)
    if (!question || options.length < 2 || options.length > 4) throw new Error('请填写问题和 2～4 个方案')
    const job = voting = { cancel: false }, session = db.session()
    try {
      chat.control('interrupt')
      await new Promise(r => setTimeout(r, 300)) // 等被中断的回复收尾
      const history = db.state().messages.map(({ from, text, files }) => ({ from, text, files }))
      const { models } = await getSettings()
      const ids = db.active().filter(id => models[id])
      if (!ids.length) throw new Error('还没有成员选择模型')
      const ballots: ballot.Ballot[] = []
      for (const id of ids) {
        if (job.cancel || db.session() !== session) break
        const name = MEMBERS.find(m => m.id === id)!.name
        hooks.notice(`${name}正在投票…（${ballots.length + 1}/${ids.length}）`)
        try { ballots.push(ballot.read(name, await sendChat(id, history, () => {}, ballot.ask(question, options), 'turn'), options)) }
        catch (e) { ballots.push({ name, reason: (e as Error).message.slice(0, 60) }) }
      }
      if (job.cancel || db.session() !== session) throw new Error('投票已取消')
      if (!ballots.some(b => b.pick !== undefined)) throw new Error(`没有收到有效投票：${ballots[0]?.reason ?? ''}`)
      const text = ballot.format(question, options, ballots)
      db.add('vote', text)
      chat.load(db.state().messages)
      return { text, time: Date.now() }
    } finally { voting = undefined }
  })
  // 常规模式：一问一答，不经过群聊调度
  let soloRun: Promise<void> | undefined, soloId = 2_000_000
  const stopSolo = async () => { if (soloRun) { await stopChat(); await soloRun.catch(() => {}) } }
  async function answer(text: string, files: Attachment[]) {
    const { current: role } = await soloRoles()
    if (!role) throw new Error('还没有角色选择模型，请到设置页选择并保存')
    const who = 'ai:' + role
    const session = db.session()
    db.add('user', text, files)
    const history = db.state().messages.map(m => ({ from: m.from, text: m.text, files: m.files }))
    const emit = (e: object) => { if (!win.isDestroyed()) win.webContents.send('chat:event', e) }
    emit({ type: 'user', id: ++soloId, text, files })
    const id = ++soloId
    emit({ type: 'start', id, from: who })
    let reply = ''
    try { reply = await sendChat(who, history, t => emit({ type: 'delta', id, text: t })) }
    finally {
      emit({ type: 'end', id, text: reply })
      if (reply) db.add(who, reply, [], session)
      if (db.session() === session) chat.load(db.state().messages)
    }
  }
  // 可选的回答角色：启用中且已选模型
  async function soloRoles() {
    const { models, solo } = await load()
    const list = MEMBERS.filter(m => m.enabled && !m.deleted && models[m.id])
    return { current: list.some(m => m.id === solo) ? solo! : list[0]?.id ?? '', options: list.map(m => ({ value: m.id, label: m.name })) }
  }
  handle('solo:models', async (pick?: string) => {
    if (pick !== undefined) await store({ ...await load(), solo: String(pick) })
    return soloRoles()
  })
  handle('chat:send', async (text, minutes, storm, host, files) => {
    notVoting()
    if (host === 'normal') {
      if (chat.storming()) throw new Error('讨论进行中，结束后再用常规模式')
      if (work.active()) work.control('interrupt')
      await stopSolo()
      chat.control('interrupt')
      work.reset()
      await new Promise(r => setTimeout(r, 200)) // 等被中断的回复收尾
      soloRun = answer(String(text), files ?? []).finally(() => { soloRun = undefined })
      return void await soloRun
    }
    await stopSolo()
    // host 为 'work' 表示工作模式
    if (host === 'work') { chat.control('pause'); return void work.send(String(text), files) }
    work.reset()
    const style = host === 'toxic' || host === 'praise' ? host : undefined
    chat.send(String(text), minutes, !!storm, host && !style ? String(host) : undefined, files, style)
  })
  let projectDir = ''
  const work = createWork({
    project: () => { projectDir = join(app.getPath('documents'), 'AI群聊', `工作-${new Date().toLocaleString('sv').replace(/\D/g, '')}`) },
    write: async files => {
      const saved: string[] = []
      for (const f of files) await writeBlock(projectDir, f).then(() => saved.push(f.path), () => {})
      return { dir: (lastReport = projectDir), saved }
    },
    speak: sendChat, abort: stopChat, save: db.add,
    members: async () => { const { models } = await getSettings(); return db.active().filter(id => models[id]) },
    emit: e => { if (!win.isDestroyed()) win.webContents.send('chat:event', e) },
    deliver: async (task, steps, summary) => {
      const dir = projectDir
      const doc = `# ${task}\n\n${summary}\n\n${steps.map(s => `## ${s.name}\n\n${s.out}`).join('\n\n')}\n`
      // 文件已在各步骤中即时保存；没有任何文件时只输出 md
      const has = await readdir(dir).then(x => x.length > 0, () => false)
      if (!has) { await mkdir(dirname(dir), { recursive: true }); await writeFile(dir + '.md', doc, 'utf8'); return (lastReport = dir + '.md') }
      await writeFile(join(dir, '项目汇报.md'), doc, 'utf8')
      const q = (s: string) => `'${s.replace(/'/g, "''")}'`
      await promisify(execFile)('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path ${q(dir + '\\*')} -DestinationPath ${q(dir + '.zip')} -Force`])
      return (lastReport = dir + '.zip')
    }
  })
  handle('file:save', async (path: string, body: string) => {
    const dir = join(app.getPath('documents'), 'AI群聊', '文件', new Date().toLocaleString('sv').replace(/\D/g, ''))
    const file = await writeBlock(dir, { path: String(path), body: String(body) })
    shell.showItemInFolder(file)
    return file
  })
  handle('chat:regen', async (from: string, old: string, style?: 'toxic' | 'praise', later = 0) => {
    notVoting()
    if (work.active() || chat.storming()) throw new Error('讨论或任务进行中，结束后再重新生成')
    chat.control('pause')
    const target = db.find(from, old, later)
    if (!target) throw new Error('找不到这条消息')
    if (style && target.before.length) target.before[target.before.length - 1].style = style
    redoing = true
    const text = await sendChat(from, target.before, () => {}, '请重新回答，换个角度，不要和上次重复。').finally(() => { redoing = false })
    if (!text) throw new Error('没有生成内容')
    db.update(target.id, text); db.dropSummary(); chat.replace(from, old, text, later)
    return text
  })
  handle('chat:report', async () => { if (lastReport) shell.showItemInFolder(lastReport) })
  handle('chat:control', async cmd => {
    if (soloRun && (cmd === 'interrupt' || cmd === 'clear')) { await stopSolo(); if (cmd === 'interrupt') return }
    if (voting) {
      if (cmd === 'resume') return
      if (cmd === 'interrupt' || cmd === 'clear') { voting.cancel = true; stopChat() }
    }
    if (work.active() && cmd !== 'clear') return work.control(cmd)
    if (cmd === 'clear') { work.reset(); stopChat(); db.clear() }
    chat.control(cmd)
  })
  handle('data:export', async (password, ui) => exportData(win, db.raw, String(password), String(ui)))
  handle('data:import', async (password, name?: string) => {
    // 只接受备份目录里列出的文件名
    if (name && !listBackups().includes(name)) throw new Error('找不到这份备份')
    const r = await importData(win, db.raw, String(password), () => { work.reset(); stopChat(); chat.control('clear') }, name ? join(folder(), name) : '')
    if (r) { db.refresh(); loaded = '' }
    return r
  })
  hooks.notice = text => { if (!win.isDestroyed()) win.webContents.send('chat:event', { type: 'notice', text }) }
  // 只有普通聊天会用到摘要；重新生成时历史较短，不改已有摘要
  let redoing = false
  hooks.recap = async (history, model, signal) => redoing ? undefined : recap(db, history, model, signal, hooks.notice)
  handle('summary:config', async v => {
    const s = await load()
    if (v) await store({ ...s, summary: { on: !!v.on, limit: Math.max(11, Math.floor(v.limit) || 30), model: String(v.model) } })
    return (await load()).summary ?? { on: true, limit: 30, model: '' }
  })
  handle('summary:get', async () => db.summary(db.session())?.text ?? '')
  handle('search', async q => db.search(String(q)))
  handle('backup:auto', async every => {
    if (every) {
      await store({ ...await load(), auto: every === 'day' || every === 'week' ? every : 'off' })
      await autoBackup(db.raw)
    }
    return { every: (await load()).auto ?? 'off', list: listBackups() }
  })
  const backup = () => void autoBackup(db.raw).catch(e => hooks.notice(`自动备份失败：${(e as Error).message}`))
  backup(); setInterval(backup, 3_600_000)
  handle('ollama:add', addOllama)
  handle('mask:config', async v => {
    if (v) await store({ ...await load(), mask: { on: !!v.on, words: [...new Set<string>(v.words.map((w: string) => String(w).trim()).filter((w: string) => w.length > 1))] } })
    return (await load()).mask ?? { on: true, words: [] }
  })
  handle('app:usage', async limit => usage(limit))
  handle('chat:fork', async (from: string, text: string, later: number) => {
    if (work.active() || chat.storming()) throw new Error('讨论或任务进行中，结束后再分叉')
    db.fork(from, text, later)
  })
  handle('store', async (action: string, v: any) => {
    if (action === 'new') db.create()
    else if (action === 'open') db.open(v)
    else if (action === 'rename') db.rename(v.id, String(v.name))
    else if (action === 'remove') db.remove(v)
    else if (action === 'toggle') db.toggle(v)
    else if (action === 'member') db.saveMember(v)
    const state = db.state()
    // 只有切换会话时才重置调度器
    if (state.current !== loaded) { loaded = state.current; work.reset(); stopChat(); chat.load(state.messages) }
    return state
  })
  handle('chat:typing', async v => chat.setTyping(!!v))
  createWindow()
})
app.on('window-all-closed', () => app.quit())
