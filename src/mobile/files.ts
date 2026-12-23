// 工作模式和“保存文件”写盘、打包。规则与桌面版 main/files.ts、main/index.ts 一致
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import JSZip from 'jszip'
import { isSvg, type FileBlock } from '../shared/blocks'
import type { Step } from '../main/work'
import { setShared, share } from './report'

const stamp = () => new Date().toLocaleString('sv').replace(/\D/g, '')

async function put(path: string, data: string, base64 = false) {
  const { uri } = await Filesystem.writeFile({ path, data, directory: Directory.Documents, recursive: true, ...base64 ? {} : { encoding: Encoding.UTF8 } })
  return uri
}

// SVG 画成 PNG（以图片方式加载，SVG 里的脚本不会执行），返回 base64
async function rasterize(svg: string, sizes: number[]) {
  const img = new Image()
  await new Promise((ok, fail) => {
    img.onload = ok
    img.onerror = () => fail(new Error('SVG 无法解析'))
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  })
  return sizes.map(n => {
    const c = document.createElement('canvas'); c.width = c.height = n
    const w = img.naturalWidth || n, h = img.naturalHeight || n, k = n / Math.max(w, h)
    c.getContext('2d')!.drawImage(img, (n - w * k) / 2, (n - h * k) / 2, w * k, h * k)
    return c.toDataURL('image/png').split(',')[1]
  })
}

// ICO 文件头 + 目录项，图像数据直接用 PNG
function ico(sizes: number[], pngs: string[]) {
  const images = pngs.map(p => Uint8Array.from(atob(p), c => c.charCodeAt(0)))
  const out = new Uint8Array(6 + 16 * sizes.length + images.reduce((n, x) => n + x.length, 0))
  const view = new DataView(out.buffer)
  view.setUint16(2, 1, true); view.setUint16(4, sizes.length, true)
  let offset = 6 + 16 * sizes.length
  sizes.forEach((n, i) => {
    const p = 6 + 16 * i
    out[p] = out[p + 1] = n % 256
    view.setUint16(p + 4, 1, true); view.setUint16(p + 6, 32, true)
    view.setUint32(p + 8, images[i].length, true); view.setUint32(p + 12, offset, true)
    out.set(images[i], offset)
    offset += images[i].length
  })
  let text = ''
  for (const b of out) text += String.fromCharCode(b)
  return btoa(text)
}

interface Saved { path: string; data: string; base64: boolean; uri: string }

async function writeBlock(dir: string, { path, body }: FileBlock): Promise<Saved[]> {
  const name = path.replace(/\\/g, '/')
  // 不允许写到目标目录外
  if (name.startsWith('/') || name.includes(':') || name.split('/').includes('..')) throw new Error('文件路径不安全')
  const one = async (path: string, data: string, base64 = false) => ({ path, data, base64, uri: await put(`${dir}/${path}`, data, base64) })
  const ext = name.split('.').pop()!.toLowerCase()
  if (ext !== 'png' && ext !== 'ico') return [await one(name, /^(bat|cmd)$/.test(ext) ? body.replace(/\r?\n/g, '\r\n') : body)]
  if (!isSvg(body)) throw new Error(`${path} 需要 SVG 内容才能生成`)
  const sizes = ext === 'ico' ? [16, 32, 48, 256] : [1024]
  const pngs = await rasterize(body, sizes)
  return [await one(name, ext === 'ico' ? ico(sizes, pngs) : pngs[0], true), await one(name + '.svg', body)]
}

// 当前项目：返工时同名文件覆盖
let dir = ''
let done = new Map<string, Saved>()
export const newProject = () => { dir = `AI群聊/工作-${stamp()}`; done = new Map() }

export async function writeFiles(files: FileBlock[]) {
  const at = dir, into = done, saved: string[] = []
  for (const f of files) await writeBlock(at, f)
    .then(list => { list.forEach(x => into.set(x.path, x)); saved.push(f.path) }, () => {})
  if (into.size) setShared(at, [...into.values()].map(x => x.uri))
  return { dir: at, saved }
}

export async function deliver(task: string, steps: Step[], summary: string) {
  const at = dir, files = [...done.values()]
  const doc = `# ${task}\n\n${summary}\n\n${steps.map(s => `## ${s.name}\n\n${s.out}`).join('\n\n')}\n`
  // 没有任何文件时只输出 md；有文件时连同汇报打成 zip
  if (!files.length) {
    setShared(at, [await put(at + '.md', doc)])
    return at + '.md'
  }
  const zip = new JSZip()
  for (const f of files) zip.file(f.path, f.data, { base64: f.base64 })
  zip.file('项目汇报.md', doc)
  setShared(at, [await put(at + '.zip', await zip.generateAsync({ type: 'base64' }), true)])
  return at + '.zip'
}

// 单个代码块的“保存”：写好后直接打开分享面板
export async function saveOne(path: string, body: string) {
  const [file] = await writeBlock(`AI群聊/文件/${stamp()}`, { path, body })
  await share(path, [file.uri])
  return `${file.path}（要在“文件”App 里查看，请在分享面板选“存储到文件”）`
}
