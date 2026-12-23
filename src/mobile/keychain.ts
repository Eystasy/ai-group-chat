import { Capacitor, registerPlugin } from '@capacitor/core'

const SecretStore = registerPlugin<{
  set(o: { key: string; value: string }): Promise<void>
  get(o: { key: string }): Promise<{ value: string | null }>
  remove(o: { key: string }): Promise<void>
}>('SecretStore')

// 浏览器预览没有钥匙串：密钥只放内存，刷新后需要重填
const memory = new Map<string, string>()
const native = Capacitor.isNativePlatform()

export async function getSecret(key: string): Promise<string> {
  return native ? (await SecretStore.get({ key })).value ?? '' : memory.get(key) ?? ''
}
export async function setSecret(key: string, value: string) {
  if (native) await SecretStore.set({ key, value })
  else memory.set(key, value)
}
export async function removeSecret(key: string) {
  if (native) await SecretStore.remove({ key })
  else memory.delete(key)
}
