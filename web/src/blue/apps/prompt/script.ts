export const sample = {
  title: '让好想法被听见',
  text: `大家好，今天我想和大家分享，如何让一个好想法被听见。

先从一个小故事说起。上周，我和一位朋友在咖啡馆里聊起他的第一个产品。

他用了整整十分钟解释技术原理。我听得很认真，却始终没弄明白，这个产品能帮到谁。

于是我问他，如果只有一句话，你会怎么说？

他想了想，说：“我想让奶奶也能一键拍出清晰的全家福。”那一刻，我终于听懂了。

从那以后，每次准备演讲，我都会先写下那一句最想让人记住的话。

今天回去后，也请你试一试。把你的想法讲给一个熟悉的人听，从一句话开始。谢谢大家！`
}
export function parse(text: string) {
  const parts = text.split(/\r\n?|\n/).map(p => p.trim()).filter(Boolean)
  let total = 0
  const rows = parts.map(body => {
    const start = total
    const length = Array.from(body.replace(/\s/g, '')).length
    total += length
    const cue = body.match(/^[\s\S]*?(?:[。！？!?]|\.(?=\s|$))[”’」』"]*/)?.[0] || body
    return { body, cue, length, start }
  })
  return { rows, total }
}
export function clock(s: number) {
  return [Math.floor(s / 60), Math.floor(s % 60)].map(n => String(n).padStart(2, '0')).join(':')
}
export function validate(text: string) {
  if (!text.trim()) return '请填写至少一段文字'
  if (text.includes('\0') || text.includes('\ufffd')) return '无法识别文稿，请使用 UTF-8 文本'
  if (text.length > 30000) return '文稿过长，请分批导入，每次最多 30000 个字符'
  if (parse(text).rows.length > 500) return '最多支持 500 段，请分批导入'
  return ''
}
