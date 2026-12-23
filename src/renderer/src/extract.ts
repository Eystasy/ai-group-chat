import JSZip from 'jszip'

const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()])
const texts = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => decode(m[1])).join('')
const attr = (tag: string, name: string) => decode(tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '')

// 按工作表输出制表符分隔的文字；日期和公式只取存下来的数值
export async function xlsxText(data: ArrayBuffer) {
  const zip = await JSZip.loadAsync(data)
  const read = async (p: string) => await zip.file(p)?.async('string') ?? ''
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]))
  const rels = new Map([...(await read('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b[^>]*>/g)].map(m => [attr(m[0], 'Id'), attr(m[0], 'Target')]))
  const out: string[] = []
  for (const [tag] of (await read('xl/workbook.xml')).matchAll(/<sheet\b[^>]*>/g)) {
    const target = rels.get(attr(tag, 'r:id')) ?? ''
    const xml = await read(target.startsWith('/') ? target.slice(1) : 'xl/' + target)
    const rows: string[] = []
    for (const [, row] of xml.matchAll(/<row\b(?:[^>]*[^>\/])?>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = []
      for (const [, head, body = ''] of row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const col = [...(attr(head, 'r').match(/^[A-Z]+/)?.[0] ?? '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)
        const type = attr(head, 't'), v = decode(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '')
        cells[col ? col - 1 : cells.length] = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? texts(body) : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v
      }
      if (cells.some(Boolean)) rows.push(Array.from(cells, c => c ?? '').join('\t'))
    }
    out.push(`## ${attr(tag, 'name')}\n${rows.join('\n')}`)
  }
  return out.join('\n\n')
}

export async function docText(ext: string, data: ArrayBuffer): Promise<string> {
  if (ext === 'xlsx') return xlsxText(data)
  if (ext === 'docx') {
    const mammoth = (await import('mammoth')).default
    return (await mammoth.extractRawText({ arrayBuffer: data })).value
  }
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
  pdf.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url')).default
  const task = pdf.getDocument({ data: new Uint8Array(data), isEvalSupported: false })
  try {
    const doc = await task.promise, pages: string[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const { items } = await (await doc.getPage(i)).getTextContent()
      pages.push(items.map(x => 'str' in x ? x.str + (x.hasEOL ? '\n' : '') : '').join(''))
    }
    return pages.join('\n\n')
  } finally { await task.destroy() }
}
