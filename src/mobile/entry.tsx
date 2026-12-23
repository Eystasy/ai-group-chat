import { installMobileApi } from './api'

async function bootstrap() {
  // 必须先注入 window.api，再加载界面
  await installMobileApi()
  localStorage.removeItem('folded')
  await import('../renderer/src/main')
  await import('./shell')
}

void bootstrap().catch(error => {
  console.error('AI群聊 iOS 初始化失败：', error)
  const root = document.getElementById('root')
  if (root) root.textContent = `启动失败：${error instanceof Error ? error.message : String(error)}`
})

