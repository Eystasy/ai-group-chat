import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

const projectRoot = process.cwd()

export default defineConfig({
  root: resolve(projectRoot, 'mobile-web'),
  base: './',
  plugins: [react()],
  server: { host: '0.0.0.0', port: 5173, fs: { allow: [projectRoot] } },
  build: {
    // iOS 15.5：默认构建目标偏高，必须指定
    target: 'safari15',
    cssTarget: 'safari15',
    outDir: resolve(projectRoot, 'dist/mobile'),
    emptyOutDir: true
  }
})
