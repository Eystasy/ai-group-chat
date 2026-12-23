export interface FileBlock { path: string; body: string; guessed?: boolean }
export interface Part { code: boolean; text: string; lang: string; path: string; guessed: boolean; open: boolean }

const EXT: Record<string, string> = { python: 'py', py: 'py', javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', html: 'html', css: 'css', java: 'java', c: 'c', cpp: 'cpp', go: 'go', rust: 'rs', svg: 'svg' }
const NAME = /[\w\u4e00-\u9fa5.\/\\-]+\.(?:pyw?|m?js|tsx?|jsx|html|css|json|bat|cmd|ps1|sh|md|txt|svg|ico|png|java|cpp|c|h|go|rs|toml|ya?ml|ini|spec)(?![\w])/

// 逐行解析，容忍缺少 path=、波浪线围栏和未闭合的代码块
export function parts(source: string): Part[] {
  const out: Part[] = [], lines = source.replace(/\r/g, '').split('\n')
  let buf: string[] = [], fence = '', info = '', used = 0
  const flush = (open = false) => {
    const text = buf.join('\n'); buf = []
    if (!fence) { if (text.trim()) out.push({ code: false, text, lang: '', path: '', guessed: false, open: false }); return }
    const lang = info.match(/^[\w+-]*/)![0].toLowerCase()
    const prev = out.at(-1)?.code === false ? out.at(-1)!.text.trim().split('\n').at(-1)!.trim() : ''
    let path = info.match(/(?:path|file|filename)\s*[=:]\s*["']?([^\s"'`]+)/)?.[1]
      ?? info.slice(lang.length).match(NAME)?.[0]
      ?? text.split('\n')[0].match(/^\s*(?:#|\/\/|<!--|\/\*|::|REM )\s*(?:文件名?[:：]\s*)?(\S+)/i)?.[1]?.match(NAME)?.[0]
      ?? (prev.length < 60 && /^(#|\*\*|`|文件)/.test(prev) ? prev.match(NAME)?.[0] : undefined)
    const guessed = !path && !!EXT[lang] && text.split('\n').length > 3
    if (guessed) path = `main${++used > 1 ? '-' + used : ''}.${EXT[lang]}`
    out.push({ code: true, text, lang, path: path ?? '', guessed, open })
  }
  for (const line of lines) {
    const m = line.match(/^\s*(`{3,}|~{3,})(.*)$/)
    if (m && !fence) { flush(); fence = m[1]; info = m[2].trim() }
    else if (m && m[1].startsWith(fence) && !m[2].trim()) { flush(); fence = '' }
    else buf.push(line)
  }
  flush(!!fence) // 围栏没闭合：多半是还在流式生成
  return out
}
export const fileBlocks = (text: string): FileBlock[] =>
  parts(text).filter(p => p.code && p.path && !p.open && p.text.trim()).map(p => ({ path: p.path, body: p.text, guessed: p.guessed }))
export const isSvg = (body: string) => /^\s*(<\?xml[^>]*>\s*)?(<!doctype[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(body)
