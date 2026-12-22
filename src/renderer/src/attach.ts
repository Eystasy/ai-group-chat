import type { Attachment } from '../../shared/types'
import { docText } from './extract'

// 图片缩到最长边 1600 并转 JPEG；其他文件按文本读取（UTF-8，失败再试 GBK）
export async function readFile(file: File): Promise<Attachment> {
  const name = file.name || '截图.png'
  if (/^image\/(png|jpe?g|webp|gif|bmp)$/.test(file.type)) {
    const img = await createImageBitmap(file)
    const k = Math.min(1, 1600 / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
    return { kind: 'image', name, data: c.toDataURL('image/jpeg', 0.85) }
  }
  const ext = name.split('.').pop()!.toLowerCase()
  if (['doc', 'xls'].includes(ext)) throw new Error(`${name} 是旧格式，请另存为 ${ext}x 后再传`)
  if (['pdf', 'docx', 'xlsx'].includes(ext)) {
    if (file.size > 10_000_000) throw new Error(`${name} 超过 10MB，请拆分后再传`)
    const data = (await docText(ext, await file.arrayBuffer()).catch(() => { throw new Error(`${name} 读取失败，文件可能已损坏或加密`) })).trim()
    if (!data.replace(/^## .*$/gm, '').trim()) throw new Error(`${name} 里没有可提取的文字（扫描件请截图上传）`)
    if (data.length > 100_000) throw new Error(`${name} 提取出的文字超过 10 万字，请拆分后再传`)
    return { kind: 'text', name, data }
  }
  if (file.size > 300_000) throw new Error(`${name} 超过 300KB，请拆分后再传`)
  const bytes = await file.arrayBuffer()
  let data: string
  try { data = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { data = new TextDecoder('gbk').decode(bytes) }
  if (data.includes('\0')) throw new Error(`${name} 不是文本文件，暂不支持这种格式`)
  return { kind: 'text', name, data }
}
