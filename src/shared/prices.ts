// 默认混合价（元/百万 token，0.7×输入+0.3×输出）。来源：《大模型Token单价对比》2026-12-23 快照
// 同一模型多平台或分档时取原厂、低档价；DeepSeek 取闲时价
const TABLE = `gpt-6.3-astra 118.096, gpt-6.2-astra 118.096, gpt-6.2-sol 29.524, gpt-6.1-terra 14.762, gpt-6-luna 1.4762,
gpt-5.6-sol 83.875, gpt-5.5 83.875, gpt-5.4-mini 12.5813, gpt-5.5-pro 503.25, gpt-5.4-pro 503.25,
claude-fable-5.2 118.096, claude-opus-5.6 59.048, claude-opus-5.5 59.048, claude-sonnet-5.6 29.524, claude-sonnet-5.5 29.524,
claude-haiku-5.5 1.4762, claude-sonnet-4.6 44.286, claude-haiku-4.5 14.762,
gemini-4-carbon 59.048, gemini-4-neon 44.286, gemini-helium 22.143, gemini-4-hydrogen 22.143, gemini-3.8-flash 11.0715,
gemini-3.5-flash-lite 6.4416, gemini-3.1-flash-lite 4.1937, gemini-2.5-flash-lite 1.2749, gemini-3.1-pro 33.55,
grok-4.7 21.472, grok-4.6 21.472, grok-4.5 21.472, grok-4.3 10.9037, grok-4.20 10.9037,
mistral-large-4 7.5152, mistral-5-flash 2.1942, mistral-small-4 1.9123, mistral-5-nano 1.0971, ministral-3b 0.671, ministral-3-3b 0.671,
command-a-plus 0, command-a 31.8725, command-r-plus 31.8725, command-r 1.9123, command-r7b 0.4781, sonar 6.2067,
jamba-large-1.7 25.498, jamba2-mini 1.7446, muse-wonder-1.0 59.048, muse-spark-1.3 14.4265, muse-ember-1.1 1.0333,
llama-4-maverick 3.0799, llama-4-scout 1.0736, nova-premier 36.905, nova-2-pro 26.0012, nova-pro 10.1992, nova-2-lite 6.4416, nova-lite 0.7649,
deepseek-flash 1.9, deepseek-v4.1-flash 1.9, deepseek-v4-flash 1.9, deepseek-v4-pro 7.2,
qwen4-max 16, qwen3.8-max 19.2, qwen3.7-max 19.2, qwen3.8-plus 5.12, qwen3.7-plus 3.8, qwen3.8-flash 1.37, qwen3.7-flash 0.38,
qwen-flash 0.555, qwen-long 0.95, qwen3-vl-plus 3.7, qwen3-coder-flash 1.9, qwen4-35b-a3b 1, qwen3.5-9b 1.55, qwen-3.8-27b 7.6494,
glm-5.4 14, glm-5.3 14, glm-5.3-flashx 3.5, glm-5.3-flash 1.4, glm-5.1 11.4, glm-4.7 3.8, glm-4.7-flashx 1.25, glm-4-long 1, glm-4-flashx 0.1,
glm-4.7-flash 0, glm-4-flash 0, glm-z1-flash 0, glm-4.6v-flash 0,
kimi-k3.1-pro 29.5, kimi-k3.1-pro-highspeed 59, kimi-k3 44,
doubao-seed-2.1-pro 13.2, doubao-seed-evolving 6.6, doubao-seed-2.2-turbo 6.6, doubao-seed-2.1-turbo 6.6, doubao-seed-2.1-lite 1.37,
doubao-seed-2.0-mini 0.74, doubao-seed-2.0-lite 1.5,
ernie-light-dt-1.0 14, ernie-5.1 8.2, ernie-5.5-flash 0.95, hy4 4.8, hy3 1.9, hy4-flash 0.95,
minimax-m4 9.5, minimax-m4-highspeed 19, minimax-m3.1-flash 1.9, minimax-m3 3.99,
step-5 10.9, step-3.7-flash 3.375, step-3.5-flash 1.12,
sensenova-6.9-flash 1.9, sensenova-v6.5-pro 4.8, sensenova-v6.5-turbo 2.4, sensechat-turbo 0.39,
spark-x2.6 1.71, spark-x2.5 2.92, spark-x2-flash 1.3, spark-lite 0, openpangu-2.1-pro 1.52, yi-lightning 0.99,
gpt-oss-120b 1.9123, gpt-oss-20b 1.5232, nemotron-3.5-lightning-30b 0.6375, llama-3.1-8b-instruct 0.9844`

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const list = TABLE.split(',').map(x => { const [name, price] = x.trim().split(' '); return [norm(name), Number(price)] as const })

// 忽略服务商前缀和版本日期；匹配不上返回 undefined，不做猜测
export function defaultPrice(model: string): number | undefined {
  if (/:free$/i.test(model)) return 0
  const id = norm(model.split('/').pop()!.split(':')[0])
  const hit = list.find(([n]) => n === id)
    ?? list.find(([n]) => id.startsWith(n) && /^(latest|preview|thinking|exp)?(\d{4}|\d{6}|\d{8})?(latest|preview)?$/.test(id.slice(n.length)))
  return hit?.[1]
}
