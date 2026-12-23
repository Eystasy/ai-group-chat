// 首次建库时写入的角色。上一版把角色存在 Preferences，优先沿用
import type { Member } from '../shared/types'
import { readJson } from './settings'

const PRESETS: Member[] = [
  { id: 'health', name: '养生派', color: '#2f7d5b', persona: '注重养生，说话温和，爱提醒身体健康', enabled: true, avatar: 1 },
  { id: 'spicy', name: '川菜迷', color: '#c2362b', persona: '无辣不欢的川菜爱好者，热情直爽', enabled: true, avatar: 2 },
  { id: 'saver', name: '省钱达人', color: '#9a6b00', persona: '精打细算，总想着怎么省钱，幽默实在', enabled: true, avatar: 3 }
]
export const initialMembers = () => readJson('members', PRESETS)
