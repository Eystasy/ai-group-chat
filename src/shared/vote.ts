export const VOTE = '【投票结果】'
const L = 'ABCD'
export interface Ballot { name: string; pick?: number; reason: string }

export function ask(question: string, options: string[]) {
  return `现在投票：${question}\n${options.map((o, i) => `${L[i]}. ${o}`).join('\n')}\n只投一个，按你的性格给理由。只回复两行，不要别的内容：\n选择：字母\n理由：一句话`
}
export function read(name: string, reply: string, options: string[]): Ballot {
  const letter = reply.match(/选择\s*\**\s*[:：]\s*\**\s*[[【(（]?\s*([A-Da-d])(?![A-Za-z])/)?.[1] ?? reply.trim().match(/^([A-D])(?![A-Za-z])/)?.[1]
  const pick = letter ? L.indexOf(letter.toUpperCase()) : -1
  const reason = (reply.match(/理由\s*\**\s*[:：]\s*(.+)/)?.[1] ?? '').replace(/\*/g, '').trim().slice(0, 120)
  return pick >= 0 && pick < options.length ? { name, pick, reason: reason || '（未说明）' } : { name, reason: '回复格式不对，未计票' }
}
export function format(question: string, options: string[], ballots: Ballot[]) {
  return [VOTE + question,
    ...options.map((o, i) => `${L[i]}. ${o}：${ballots.filter(b => b.pick === i).length} 票`),
    ...ballots.map(b => b.pick === undefined ? `${b.name} 未投票：${b.reason}` : `${b.name} 投 ${L[b.pick]}：${b.reason}`)].join('\n')
}
