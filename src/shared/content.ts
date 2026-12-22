import type { Attachment } from './types'

// 文本附件拼进文字；图片按 OpenAI 兼容的多模态格式发送，看不了图的模型只告知文件名
export function content(text: string, files: Attachment[], vision: boolean) {
  const docs = files.filter(f => f.kind === 'text').map(f => `\n\n【附件 ${f.name}】\n${f.data}\n【附件结束】`).join('')
  const images = files.filter(f => f.kind === 'image')
  if (!images.length) return text + docs
  const names = images.map(f => f.name).join('、')
  if (!vision) return `${text}${docs}\n（附有图片：${names}。你无法查看图片，不要猜测图片内容。）`
  return [{ type: 'text', text: `${text}${docs}\n（图片：${names}）` },
    ...images.map(f => ({ type: 'image_url', image_url: { url: f.data } }))]
}
