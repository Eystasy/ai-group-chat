// 生成中的回复先存草稿：App 在后台被系统关掉后，下次启动能找回已经收到的文字
import { readJson, writeJson } from './settings'
import type { openDb } from './db'

export const CUT = '（回复中断，可重新生成）'
// 发给模型时去掉标记
export const uncut = (t: string) => t.endsWith('\n\n' + CUT) ? t.slice(0, -CUT.length - 2) : t

interface Draft { session: string; from: string; text: string }
let now: Draft | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let chain: Promise<unknown> = Promise.resolve()
// 写入按顺序进行，避免删除之后又被旧内容盖回去
const write = (d: Draft | null) => chain = chain.then(() => writeJson('draft', d)).catch(() => {})

export const draft = {
  track(session: string, from: string, onDelta: (t: string) => void) {
    const mine: Draft = now = { session, from, text: '' }
    return (t: string) => {
      onDelta(t)
      if (now !== mine) return
      mine.text += t
      timer ??= setTimeout(() => { timer = undefined; if (now) void write({ ...now }) }, 1000)
    }
  },
  flush: () => now?.text ? write({ ...now }) : chain,
  drop() {
    clearTimeout(timer)
    timer = now = undefined
    return write(null)
  }
}

export async function recover(db: Awaited<ReturnType<typeof openDb>>) {
  const d = await readJson<Draft | null>('draft', null)
  if (!d?.text) return
  // 存库后还没来得及删草稿就被关掉时，不重复添加
  const saved = (await db.messages(d.session)).some(m => m.from === d.from && m.text.startsWith(d.text))
  if (!saved) await db.add(d.from, d.text + '\n\n' + CUT, [], d.session)
  await write(null)
}
