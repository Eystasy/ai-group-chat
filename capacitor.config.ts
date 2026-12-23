import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.aigroupchat.app',
  appName: 'AI群聊',
  webDir: 'dist/mobile',
  ios: {
    // 允许调试正式构建的 WebView
    webContentsDebuggingEnabled: true
  },
  plugins: {
    Keyboard: { resize: 'native' as never },
    CapacitorSQLite: { iosIsEncryption: false }
  }
}

export default config
