// 把模型写的 SVG 变成“能完整显示”的安全图片：
// 1) 用 HTML 解析器读取（容忍缺 xmlns、未转义的 & 等小毛病）；
// 2) 删掉脚本、foreignObject、on* 事件、javascript: 链接；
// 3) 量出内容真实范围，viewBox 不够大就自动撑开，避免文字/图形被裁掉；
// 4) 序列化后用 <img> 显示（<img> 里的 SVG 本身也不会执行脚本）。
export interface SvgPreview { src: string; w: number; h: number }

const BAD = 'script,foreignObject,iframe,object,embed,audio,video'
const num = (v: string | null) => { const n = parseFloat(v ?? ''); return Number.isFinite(n) && n > 0 ? n : 0 }

export function fitSvg(body: string): SvgPreview | null {
  try {
    const found = new DOMParser().parseFromString(body, 'text/html').querySelector('svg')
    if (!found) return null
    const svg = document.importNode(found, true) as unknown as SVGSVGElement
    svg.querySelectorAll(BAD).forEach(n => n.remove())
    for (const el of [svg, ...Array.from(svg.querySelectorAll('*'))]) {
      for (const a of Array.from(el.attributes)) {
        if (/^on/i.test(a.name) || (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name)
      }
    }
    const vbAttr = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
    let [x, y, w, h] = vbAttr?.length === 4 && vbAttr.every(Number.isFinite) && vbAttr[2] > 0 && vbAttr[3] > 0
      ? vbAttr : [0, 0, num(svg.getAttribute('width')) || 300, num(svg.getAttribute('height')) || 150]
    // 内容范围要挂到真实 DOM 里才能量
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;left:-99999px;top:0;width:0;height:0;overflow:hidden;visibility:hidden'
    host.append(svg); document.body.append(host)
    try {
      const b = svg.getBBox(), pad = 8
      if (b.width > 0 || b.height > 0) {
        const x0 = Math.min(x, b.x - pad), y0 = Math.min(y, b.y - pad)
        const x1 = Math.max(x + w, b.x + b.width + pad), y1 = Math.max(y + h, b.y + b.height + pad)
        ;[x, y, w, h] = [x0, y0, x1 - x0, y1 - y0]
      }
    } catch { /* 量不出范围就沿用原尺寸 */ } finally { host.remove() }
    svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`)
    svg.setAttribute('width', String(Math.round(w))); svg.setAttribute('height', String(Math.round(h)))
    const xml = new XMLSerializer().serializeToString(svg)
    return { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml), w, h }
  } catch { return null }
}
