import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

// 只在打包时加 CSP，开发时热更新需要内联脚本
const csp: Plugin = {
  name: 'csp', apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', injectTo: 'head-prepend', attrs: {
    'http-equiv': 'Content-Security-Policy',
    content: "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'" } }]
}

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()] },
  preload: { plugins: [externalizeDepsPlugin()] },
  renderer: { plugins: [react(), csp] }
})
