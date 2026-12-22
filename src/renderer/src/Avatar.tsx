// 原创卡通动物头像：[名称, 背景色, 脸色, 耳朵]
const LIST = `橘猫,ffd9a0,f4a340,p 灰猫,cfe3ff,9aa4b2,p 柴犬,d8f3c4,e0a866,p 垂耳狗,ffe3ec,b98a63,d
白兔,c9ecff,ffffff,l 粉兔,e8dcff,ffc1d0,l 棕熊,ffe9b0,a9744f,r 熊猫,bfe8c8,ffffff,b
考拉,ffd6c9,a7adb8,r 老鼠,fff0b8,c4c4cc,r 青蛙,fdf3d0,7cc96b,e 小鸡,bfe3ff,ffd83d,n
企鹅,ffdede,4a5568,n 狐狸,d9f0ff,ee7b3c,p 小猪,d6f5e3,ffadb9,p 猴子,e3f2b5,b57f52,r
老虎,cde7ff,ffb52e,r 绵羊,d5d0ff,f7f1e3,d 独角兽,ffe0f4,ffffff,u 外星人,2f3b6b,8ee6c2,a`
export const AVATARS = LIST.split(/\s+/).map(s => s.split(','))

export default function Avatar({ i = 0, size = 40 }: { i?: number; size?: number }) {
  const [name, bg, face, ear] = AVATARS[i] ?? AVATARS[0]
  const c = '#' + face, earColor = ear === 'b' ? '#333' : c
  return (
    <svg className="avatar" width={size} height={size} viewBox="0 0 40 40" role="img" aria-label={name}>
      <rect width="40" height="40" rx="7" fill={'#' + bg} />
      <g fill={earColor}>
        {ear === 'p' && <path d="M8 22L9 6l11 9zM32 22L31 6l-11 9z" />}
        {ear === 'l' && <><ellipse cx="14" cy="11" rx="4" ry="9" /><ellipse cx="26" cy="11" rx="4" ry="9" /></>}
        {(ear === 'r' || ear === 'b') && <><circle cx="10" cy="14" r="6" /><circle cx="30" cy="14" r="6" /></>}
        {ear === 'e' && <><circle cx="13" cy="13" r="6" /><circle cx="27" cy="13" r="6" /></>}
      </g>
      {ear === 'u' && <path d="M17 13L20 2l3 11z" fill="#f5b942" />}
      {ear === 'a' && <path d="M14 14L10 5M26 14l4-9" stroke={c} strokeWidth="2" />}
      <ellipse cx="20" cy="24" rx="14" ry="12" fill={c} />
      {ear === 'd' && <><ellipse cx="7" cy="23" rx="4" ry="9" fill="#8a6248" /><ellipse cx="33" cy="23" rx="4" ry="9" fill="#8a6248" /></>}
      {ear === 'b' && <><circle cx="14" cy="22" r="4.5" fill="#333" /><circle cx="26" cy="22" r="4.5" fill="#333" /></>}
      <circle cx="14" cy="22" r="2" fill="#222" stroke="#fff" strokeWidth=".8" />
      <circle cx="26" cy="22" r="2" fill="#222" stroke="#fff" strokeWidth=".8" />
      {ear === 'n' ? <path d="M16 26h8l-4 5z" fill="#f08a24" />
        : <path d="M16 28q4 4 8 0" fill="none" stroke="#333" strokeWidth="1.5" strokeLinecap="round" />}
    </svg>
  )
}
