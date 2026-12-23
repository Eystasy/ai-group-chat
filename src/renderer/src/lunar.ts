const FORMAT = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { month: 'long', day: 'numeric' })
const DIGITS = '一二三四五六七八九十'
const dayName = (n: number) => n <= 10 ? '初' + DIGITS[n - 1] : n < 20 ? '十' + DIGITS[n - 11]
  : n === 20 ? '二十' : n < 30 ? '廿' + DIGITS[n - 21] : '三十'

// key 为 YYYY-MM-DD；取中午，避免时区把日期推到前后一天
export function lunar(key: string) {
  const parts = FORMAT.formatToParts(new Date(key + 'T12:00:00'))
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  return `农历${get('month')}${dayName(parseInt(get('day'), 10))}`
}
