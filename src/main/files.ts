import { BrowserWindow } from 'electron'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { isSvg, type FileBlock } from '../shared/blocks'

// 在隐藏窗口里把 SVG 画成 PNG（以图片方式加载，SVG 内的脚本不会执行）
async function rasterize(svg: string, sizes: number[]): Promise<Buffer[]> {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  try {
    await win.loadURL('about:blank')
    const src = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
    const urls: string[] = await win.webContents.executeJavaScript(`new Promise((ok, fail) => {
      const img = new Image()
      img.onload = () => ok(${JSON.stringify(sizes)}.map(n => {
        const c = document.createElement('canvas'); c.width = c.height = n
        const w = img.naturalWidth || n, h = img.naturalHeight || n, k = n / Math.max(w, h)
        c.getContext('2d').drawImage(img, (n - w * k) / 2, (n - h * k) / 2, w * k, h * k)
        return c.toDataURL('image/png')
      }))
      img.onerror = () => fail(new Error('SVG 无法解析'))
      img.src = ${JSON.stringify(src)}
    })`)
    return urls.map(u => Buffer.from(u.split(',')[1], 'base64'))
  } finally { win.destroy() }
}

// ICO 文件头 + 目录项，图像数据直接用 PNG
function ico(sizes: number[], pngs: Buffer[]) {
  const head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4)
  let offset = head.length
  sizes.forEach((n, i) => {
    const p = 6 + 16 * i
    head[p] = head[p + 1] = n % 256
    head.writeUInt16LE(1, p + 4); head.writeUInt16LE(32, p + 6)
    head.writeUInt32LE(pngs[i].length, p + 8); head.writeUInt32LE(offset, p + 12)
    offset += pngs[i].length
  })
  return Buffer.concat([head, ...pngs])
}

export async function writeBlock(dir: string, { path, body }: FileBlock): Promise<string> {
  // 不允许写到目标目录外
  if (isAbsolute(path) || path.includes(':') || path.split(/[\\/]/).includes('..')) throw new Error('文件路径不安全')
  const file = join(dir, path)
  await mkdir(dirname(file), { recursive: true })
  const type = path.toLowerCase().match(/\.(ico|png)$/)?.[1]
  if (!type) { await writeFile(file, /^(bat|cmd)$/i.test(path.split('.').pop()!) ? body.replace(/\r?\n/g, '\r\n') : body, 'utf8'); return file }
  if (!isSvg(body)) throw new Error(`${path} 需要 SVG 内容才能生成`)
  const sizes = type === 'ico' ? [16, 32, 48, 256] : [1024]
  const pngs = await rasterize(body, sizes)
  await writeFile(file, type === 'ico' ? ico(sizes, pngs) : pngs[0])
  await writeFile(file + '.svg', body, 'utf8')
  return file
}
