import type { ReactNode } from 'react'

// 轻量语法高亮：不引入第三方库，只覆盖注释、字符串、数字、关键字和标签。认不出的语言原样显示。
const HASH = new Set(['py', 'python', 'sh', 'bash', 'shell', 'zsh', 'yaml', 'yml', 'toml', 'ini', 'ps1', 'powershell', 'rb', 'ruby', 'r'])
const SLASH = new Set(['js', 'jsx', 'mjs', 'javascript', 'ts', 'tsx', 'typescript', 'java', 'c', 'h', 'cpp', 'go', 'rust', 'rs', 'css', 'scss', 'json', 'kotlin', 'swift', 'cs', 'csharp', 'php'])
const MARK = new Set(['html', 'xml', 'svg', 'vue'])
const KW = new Set(('def class return if elif else for while in not and or is import from as with try except finally raise pass break continue lambda yield None True False self ' +
  'const let var function async await new this null undefined true false export default type interface extends implements public private static void int float double char string bool ' +
  'fn pub mut use struct enum impl match func package go defer switch case do throw catch typeof instanceof').split(' '))

const MARKUP = /(<!--[\s\S]*?(?:-->|$))|(<\/?[\w:-]+|\/?>)|("[^"]*"?|'[^']*'?)|([\w:-]+)(?==)/g
const comment = (lang: string) => HASH.has(lang) ? String.raw`#[^\n]*` : String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`

export function highlight(text: string, lang: string): ReactNode {
  lang = lang.toLowerCase()
  if (text.length > 30000) return text
  const mark = MARK.has(lang)
  if (!mark && !HASH.has(lang) && !SLASH.has(lang)) return text
  const re = mark ? MARKUP : new RegExp(`(${comment(lang)})|("(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'?|\`(?:\\\\.|[^\`\\\\])*\`?)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_]\\w*)`, 'g')
  const out: ReactNode[] = []
  let last = 0, k = 0
  for (const m of text.matchAll(re)) {
    const i = m.index!
    if (i > last) out.push(text.slice(last, i))
    let cls = ''
    if (mark) cls = m[1] ? 'c' : m[2] ? 't' : m[3] ? 's' : 'a'
    else cls = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : KW.has(m[4]) ? 'k' : ''
    out.push(cls ? <span key={k++} className={'tk-' + cls}>{m[0]}</span> : m[0])
    last = i + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
