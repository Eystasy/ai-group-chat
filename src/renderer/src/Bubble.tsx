import { parts } from '../../shared/blocks'

export default function Bubble({ text }: { text: string }) {
  return (
    <div className="bubble">
      {parts(text).map((p, i) => !p.code ? <div key={i}>{p.text}</div> : (
        <div key={i} className="code">
          <div><span>{p.path || p.lang || '代码'}</span><button onClick={() => navigator.clipboard.writeText(p.text)}>复制代码</button></div>
          <pre><code>{p.text}</code></pre>
        </div>
      ))}
    </div>
  )
}
