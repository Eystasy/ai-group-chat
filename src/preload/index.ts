import { contextBridge, ipcRenderer } from 'electron'
import type { Api } from '../shared/types'

const api: Api = {
  prices: next => ipcRenderer.invoke('price:config', next),
  linkCheck: normal => ipcRenderer.invoke('link:check', normal),
  store: (action, value) => ipcRenderer.invoke('store', action, value),
  saveCustom: (c, key) => ipcRenderer.invoke('custom:save', c, key),
  deleteCustom: id => ipcRenderer.invoke('custom:delete', id),
  send: (text, minutes, storm, host, files) => ipcRenderer.invoke('chat:send', text, minutes, storm, host, files),
  regen: (from, text, toxic, later) => ipcRenderer.invoke('chat:regen', from, text, toxic, later),
  summaryConfig: v => ipcRenderer.invoke('summary:config', v),
  summary: () => ipcRenderer.invoke('summary:get'),
  search: q => ipcRenderer.invoke('search', q),
  autoBackup: every => ipcRenderer.invoke('backup:auto', every),
  theme: (dark, dim) => ipcRenderer.invoke('app:theme', dark, dim),
  exportData: (password, ui) => ipcRenderer.invoke('data:export', password, ui),
  importData: (password, name) => ipcRenderer.invoke('data:import', password, name),
  addOllama: () => ipcRenderer.invoke('ollama:add'),
  maskConfig: v => ipcRenderer.invoke('mask:config', v),
  vote: (q, options) => ipcRenderer.invoke('chat:vote', q, options),
  soloModels: pick => ipcRenderer.invoke('solo:models', pick),
  autoTitle: id => ipcRenderer.invoke('chat:title', id),
  ledger: () => ipcRenderer.invoke('ledger:get'),
  reset: kind => ipcRenderer.invoke('usage:reset', kind),
  usage: limit => ipcRenderer.invoke('app:usage', limit),
  fork: (from, text, later) => ipcRenderer.invoke('chat:fork', from, text, later),
  saveFile: (path, body) => ipcRenderer.invoke('file:save', path, body),
  showReport: () => ipcRenderer.invoke('chat:report'),
  control: cmd => ipcRenderer.invoke('chat:control', cmd),
  typing: value => ipcRenderer.invoke('chat:typing', value),
  onChat: cb => {
    const listener = (_: unknown, e: Parameters<typeof cb>[0]) => cb(e)
    ipcRenderer.on('chat:event', listener)
    return () => { ipcRenderer.removeListener('chat:event', listener) }
  },
  get: () => ipcRenderer.invoke('settings:get'),
  save: (s, key) => ipcRenderer.invoke('settings:save', s, key),
  listModels: () => ipcRenderer.invoke('settings:models'),
  test: () => ipcRenderer.invoke('settings:test'),
  onTestProgress: cb => {
    const listener = (_: unknown, p: Parameters<typeof cb>[0]) => cb(p)
    ipcRenderer.on('settings:test-progress', listener)
    return () => { ipcRenderer.removeListener('settings:test-progress', listener) }
  }
}
contextBridge.exposeInMainWorld('api', api)
