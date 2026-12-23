// 手机外壳：侧栏改为抽屉。只在手机入口加载，桌面版不受影响
import './mobile.css'

const root = document.documentElement
root.classList.add('m')

const menu = document.createElement('button')
menu.className = 'm-menu'
menu.textContent = '☰'
menu.setAttribute('aria-label', '打开菜单')
const mask = document.createElement('div')
mask.className = 'm-mask'
document.body.append(menu, mask)

const open = (value: boolean) => root.classList.toggle('m-open', value)
menu.onclick = () => open(true)
mask.onclick = () => open(false)

// 选了会话、新建、进设置之后自动收起抽屉
document.addEventListener('click', e => {
  if ((e.target as Element).closest('aside .row .name, aside .new, aside .gear, aside .hits button')) open(false)
})
