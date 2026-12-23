import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = 'dist/mobile/assets'
let bad = 0
for (const f of readdirSync(dir).filter(f => /\.m?js$/.test(f))) {
  // iOS 16.4 以前不支持正则后行断言，会导致白屏
  const hit = readFileSync(join(dir, f), 'utf8').match(/.{0,60}\(\?<[=!].{0,60}/)
  if (hit) { bad++; console.error(`${f}: ${hit[0]}`) }
}
if (bad) process.exit(1)
console.log('未发现正则后行断言')
