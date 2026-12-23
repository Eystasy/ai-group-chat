import { memo, useMemo, useState } from 'react'
import { isSvg, parts, type Part } from '../../shared/blocks'
import { fitSvg } from './svg'
import { highlight } from './highlight'
import Markdown from './Markdown'

const Code = memo(function Code({ p, live }: { p: Part; live: boolean }) {
  const [tab, setTab] = useState<'view' | 'code'>('view')
  const [wrap, setWrap] = useState(true)
  const [copied, setCopied] = useState(false)
  const name = p.path.replace(/^[\\/]+/, '')
  const svg = useMemo(() => !p.open && isSvg(p.text) ? fitSvg(p.text) : null, [p.open, p.text])
  const lang = p.lang || name.match(/\.(\w+)$/)?.[1] || ''
  const showImage = !!svg && tab === 'view'
  // 很长的代码在生成途中先不上色，写完再一次性高亮
  const colored = useMemo(() => p.open && p.text.length > 4000 ? p.text : highlight(p.text, lang), [p.open, p.text, lang])

  // 空代码块（模型只留了个文件名）不画黑条；还在生成就提示一下
  if (!p.text.trim()) {
    if (p.open) return <div className="code-empty">{live ? '正在生成' : '生成中断：'} {name || lang || '代码'}{live && ' …'}</div>
    return name ? <div className="code-empty">{name}（空文件）</div> : null
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(p.text); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* 剪贴板不可用就算了 */ }
  }
  return (
    <div className="code">
      <div className="code-head">
        <span className="code-name" title={name}>{name || lang || '代码'}{p.open && <em> {live ? '生成中…' : '生成中断'}</em>}</span>
        {svg && ['view', 'code'].map(t =>
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t as 'view' | 'code')}>{t === 'view' ? '预览' : '代码'}</button>)}
        {!showImage && <button aria-pressed={wrap} onClick={() => setWrap(w => !w)}>换行</button>}
        <button onClick={copy}>{copied ? '已复制' : '复制'}</button>
      </div>
      {showImage
        ? <div className="code-preview"><img alt={name || 'SVG 预览'} src={svg.src} style={{ width: Math.min(svg.w, 420) }} /></div>
        : <pre className={wrap ? 'wrap' : ''}><code>{colored}</code></pre>}
    </div>
  )
}, (a, b) => a.live === b.live && a.p.text === b.p.text && a.p.open === b.p.open && a.p.path === b.p.path && a.p.lang === b.p.lang)

export default memo(function Bubble({ text, plain = false, live = false }: { text: string; plain?: boolean; live?: boolean }) {
  return (
    <div className={plain ? 'bubble plain' : 'bubble'}>
      {parts(text).map((p, i) => p.code ? <Code key={i} p={p} live={live} /> : plain ? <div key={i}>{p.text}</div> : <Markdown key={i} text={p.text} />)}
    </div>
  )
})
