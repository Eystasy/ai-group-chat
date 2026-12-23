import { memo, type ReactNode } from 'react'

// 轻量 Markdown：标题、列表、引用、表格、分割线、粗体/斜体/删除线/行内代码/链接。
// 全部生成 React 元素，不用 innerHTML，所以不会执行模型输出里的 HTML。
const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*|__[^_\n]+?__)|(\*[^*\s][^*\n]*?\*|_[^_\s][^_\n]*?_(?![\w]))|(~~[^~\n]+?~~)|(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))|(https?:\/\/[^\s<>()，。！？、）]+)/g

function inline(text: string, key = ''): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0, n = 0
  // iOS 15.5 不支持正则后行断言，改为匹配后检查前一个字符
  const re = new RegExp(INLINE)
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[3]?.startsWith('_') && /\w/.test(text[m.index - 1] ?? '')) { re.lastIndex = m.index + 1; continue }
    const i = m.index!, k = key + n++
    if (i > last) out.push(text.slice(last, i))
    const t = m[0]
    if (m[1]) out.push(<code key={k}>{t.slice(1, -1)}</code>)
    else if (m[2]) out.push(<strong key={k}>{inline(t.slice(2, -2), k + '.')}</strong>)
    else if (m[3]) out.push(<em key={k}>{inline(t.slice(1, -1), k + '.')}</em>)
    else if (m[4]) out.push(<del key={k}>{inline(t.slice(2, -2), k + '.')}</del>)
    else if (m[5]) { const j = t.indexOf(']('); out.push(<a key={k} href={t.slice(j + 2, -1)} target="_blank" rel="noreferrer">{t.slice(1, j)}</a>) }
    else out.push(<a key={k} href={t} target="_blank" rel="noreferrer">{t}</a>)
    last = i + t.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const lines = (s: string, key: string) => s.split('\n').flatMap((l, i) => i ? [<br key={key + 'b' + i} />, ...inline(l, key + i + '.')] : inline(l, key + '0.'))
const SPECIAL = /^\s*(#{1,6}\s|>|([-*+]|\d+[.)])\s|([-*_])(\s*\3){2,}\s*$|\|)/
const SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())

function Markdown({ text }: { text: string }) {
  const src = text.replace(/\r/g, '').split('\n'), out: ReactNode[] = []
  let i = 0
  while (i < src.length) {
    const l = src[i], key = 'm' + i
    if (!l.trim()) { i++; continue }
    let m: RegExpMatchArray | null
    if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) {
      const H = ('h' + Math.min(m[1].length + 1, 6)) as 'h2'  // 气泡里标题不用 h1，字号由样式控制
      out.push(<H key={key}>{inline(m[2], key + '.')}</H>); i++
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push(<hr key={key} />); i++ }
    else if (/^\s*>/.test(l)) {
      const q: string[] = []
      while (i < src.length && /^\s*>/.test(src[i])) q.push(src[i++].replace(/^\s*>\s?/, ''))
      out.push(<blockquote key={key}><Markdown text={q.join('\n')} /></blockquote>)
    } else if (l.includes('|') && i + 1 < src.length && SEP.test(src[i + 1]) && src[i + 1].includes('-')) {
      const head = cells(l), rows: string[][] = []
      i += 2
      while (i < src.length && src[i].includes('|') && src[i].trim()) rows.push(cells(src[i++]))
      out.push(
        <table key={key}>
          <thead><tr>{head.map((c, j) => <th key={j}>{inline(c, key + 'h' + j + '.')}</th>)}</tr></thead>
          <tbody>{rows.map((r, a) => <tr key={a}>{head.map((_, j) => <td key={j}>{inline(r[j] ?? '', key + a + '.' + j + '.')}</td>)}</tr>)}</tbody>
        </table>)
    } else if ((m = l.match(/^(\s*)([-*+]|\d+[.)])\s+/))) {
      const ordered = /\d/.test(m[2]), items: { depth: number; text: string }[] = []
      while (i < src.length && (m = src[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/))) { items.push({ depth: Math.min(Math.floor(m[1].replace(/\t/g, '  ').length / 2), 4), text: m[3] }); i++ }
      const Tag = ordered ? 'ol' : 'ul'
      out.push(<Tag key={key}>{items.map((it, j) => <li key={j} style={it.depth ? { marginLeft: it.depth * 18 } : undefined}>{inline(it.text, key + j + '.')}</li>)}</Tag>)
    } else {
      const p: string[] = []
      while (i < src.length && src[i].trim() && (!p.length || !SPECIAL.test(src[i]))) p.push(src[i++])
      out.push(<p key={key}>{lines(p.join('\n'), key + '.')}</p>)
    }
  }
  return <div className="md">{out}</div>
}

export default memo(Markdown)
