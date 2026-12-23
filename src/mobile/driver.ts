// 数据库底层：手机上用原生 SQLite；开发模式的浏览器预览用内存库（刷新即清空）
import { Capacitor } from '@capacitor/core'
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite'

export type Statement = [sql: string, values: (string | number)[]]
export interface Driver {
  // 同一个事务里执行，任何一条出错就全部撤销
  batch(list: Statement[]): Promise<void>
  run(sql: string, values?: (string | number)[]): Promise<void>
  all(sql: string, values?: (string | number)[]): Promise<any[]>
}

async function native(): Promise<Driver> {
  const sqlite = new SQLiteConnection(CapacitorSQLite)
  const name = 'ai_group_chat'
  // 页面重新加载时，原生侧的连接可能还在
  await sqlite.checkConnectionsConsistency().catch(() => {})
  const db = (await sqlite.isConnection(name, false)).result
    ? await sqlite.retrieveConnection(name, false)
    : await sqlite.createConnection(name, false, 'no-encryption', 1, false)
  await db.open()
  return {
    batch: async list => { if (list.length) await db.executeSet(list.map(([statement, values]) => ({ statement, values })), true) },
    run: async (sql, values = []) => { await db.run(sql, values) },
    all: async (sql, values = []) => (await db.query(sql, values)).values ?? []
  }
}

async function preview(): Promise<Driver> {
  const [{ default: init }, { default: wasm }] = await Promise.all([import('sql.js'), import('sql.js/dist/sql-wasm.wasm?url')])
  const db = new (await init({ locateFile: () => wasm })).Database()
  return {
    batch: async list => {
      db.run('BEGIN')
      try { for (const [sql, values] of list) db.run(sql, values); db.run('COMMIT') }
      catch (e) { db.run('ROLLBACK'); throw e }
    },
    run: async (sql, values = []) => { db.run(sql, values) },
    all: async (sql, values = []) => {
      const st = db.prepare(sql, values), rows: any[] = []
      while (st.step()) rows.push(st.getAsObject())
      st.free()
      return rows
    }
  }
}

export async function openDriver(): Promise<Driver> {
  if (Capacitor.isNativePlatform()) return native()
  if (import.meta.env.DEV) return preview()
  throw new Error('正式构建只能在手机上运行')
}
