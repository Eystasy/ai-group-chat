// 搜索、汇报文件和分享。汇报内容和格式与桌面版 main/index.ts 一致
import { CapacitorHttp } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { speakerName, type ChatMessage } from '../shared/types'
import { maskSettings } from './chat'
import { mask } from './mask'

export async function search(q: string) {
  const hide = await maskSettings()
  // 用原生请求，网页里直接访问会被跨域限制挡住
  const res = await CapacitorHttp.get({
    url: 'https://www.bing.com/search?format=rss&q=' + encodeURIComponent(hide.on ? mask(q, hide.words) : q),
    responseType: 'text', connectTimeout: 8_000, readTimeout: 8_000
  })
  return [...String(res.data).matchAll(/<item><title>(.*?)<\/title>.*?<description>(.*?)<\/description>/gs)]
    .slice(0, 5).map(m => `- ${m[1]}：${m[2]}`).join('\n').slice(0, 2000)
}

let last: { title: string; files: string[] } | undefined
export const setShared = (title: string, files: string[]) => { last = { title, files } }

export async function writeReport(topic: string, body: string, log: ChatMessage[], label: string) {
  const title = `${label}汇报-${new Date().toLocaleString('sv').replace(/\D/g, '')}`
  const path = `AI群聊/${title}.md`
  const lines = log.map(m => `**${m.from === 'user' ? '我' : speakerName(m.from)}**：${m.text}${m.files?.length ? `（附件：${m.files.map(x => x.name).join('、')}）` : ''}`).join('\n\n')
  const { uri } = await Filesystem.writeFile({
    path, data: `# ${label}：${topic}\n\n${body}\n\n---\n\n## 完整讨论记录\n\n${lines}\n`,
    directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true
  })
  setShared(title, [uri])
  return path
}

// 打开系统分享面板，可以存到“文件”或发给别的 App
export async function share(title: string, files: string[]) {
  try { await Share.share({ title, files }) }
  catch (e) { if (!/cancel/i.test((e as Error).message)) throw e }
}
export async function shareReport() {
  if (!last) throw new Error('还没有可分享的文件')
  await share(last.title, last.files)
}
