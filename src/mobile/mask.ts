// 由 main/mask.ts 改写：iOS 16.4 以前不支持正则后行断言，改用捕获前一个字符
const RULES: [string, RegExp][] = [
  ['密钥', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----|\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|xox[baprs]-[\w-]{10,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})/g],
  ['邮箱', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ['证件号', /(^|\D)(\d{17}[\dXx])(?!\d)/g],
  ['手机号', /(^|\D)(1[3-9]\d{9})(?!\d)/g]
]
const tokens = new Map<string, string>(), values = new Map<string, string>()

function token(kind: string, value: string) {
  let t = tokens.get(value)
  if (!t) { t = `〔${kind}${tokens.size + 1}〕`; tokens.set(value, t); values.set(t, value) }
  return t
}
export const found = () => tokens.size
export function mask(text: string, words: string[] = []) {
  // 自定义词先换，长的优先
  for (const w of [...words].filter(Boolean).sort((a, b) => b.length - a.length))
    if (text.includes(w)) text = text.split(w).join(token('隐藏词', w))
  for (const [kind, re] of RULES) text = text.replace(re, (v: string, ...g: unknown[]) =>
    typeof g[0] === 'string' ? g[0] + token(kind, g[1] as string) : token(kind, v))
  return text
}
export const unmask = (text: string) => text.replace(/〔[^〔〕]{2,12}〕/g, t => values.get(t) ?? t)

// 流式输出时占位符可能被拆成几段，没闭合的先扣住
export function unmasker(emit: (t: string) => void) {
  let held = ''
  return {
    push(t: string) {
      held += t
      const open = held.lastIndexOf('〔')
      const cut = open >= 0 && !held.includes('〕', open) && held.length - open < 14 ? open : held.length
      if (cut) emit(unmask(held.slice(0, cut)))
      held = held.slice(cut)
    },
    flush() { if (held) emit(unmask(held)); held = '' }
  }
}
