// 角色先存 Preferences（接入数据库时再迁移）。预设 id 与桌面版一致
import { MEMBERS, type Member } from '../shared/types'
import { readJson, writeJson } from './settings'

const PRESETS: Member[] = [
  { id: 'health', name: '养生派', color: '#2f7d5b', persona: '注重养生，说话温和，爱提醒身体健康', enabled: true, avatar: 1 },
  { id: 'spicy', name: '川菜迷', color: '#c2362b', persona: '无辣不欢的川菜爱好者，热情直爽', enabled: true, avatar: 2 },
  { id: 'saver', name: '省钱达人', color: '#9a6b00', persona: '精打细算，总想着怎么省钱，幽默实在', enabled: true, avatar: 3 }
]

export async function loadMembers() {
  MEMBERS.splice(0, MEMBERS.length, ...await readJson('members', PRESETS))
}

export async function saveMember(m: Member) {
  const name = String(m.name).trim()
  if (!name) throw new Error('请填写成员名称')
  if (MEMBERS.some(x => !x.deleted && x.name === name && x.id !== m.id)) throw new Error('成员名称重复')
  const item = { ...m, id: m.id || crypto.randomUUID(), name }
  const next = MEMBERS.some(x => x.id === item.id) ? MEMBERS.map(x => x.id === item.id ? item : x) : [...MEMBERS, item]
  await writeJson('members', next)
  MEMBERS.splice(0, MEMBERS.length, ...next)
}
