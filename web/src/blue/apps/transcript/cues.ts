export type Cue = { start: number | null; end: number | null; text: string; source: string; done: boolean }
export const blank = (text = ''): Cue => ({ start: null, end: null, text, source:text, done: false })
const pad = (n: number) => String(n).padStart(2, '0')
export function stamp(ms: number, full = true) {
  const h = Math.floor(ms / 3600000)
  return (full || h ? pad(h) + ':' : '') + pad(Math.floor(ms / 60000) % 60) + ':' +
    pad(Math.floor(ms / 1000) % 60) + (full ? '.' + String(ms % 1000).padStart(3, '0') : '')
}

export function millis(raw: string) {
  const match = raw.trim().match(/^(?:(\d{1,6}):)?([0-5]?\d):([0-5]?\d)(?:[.,](\d{1,3}))?$/)
  if (!match) throw Error('时间格式应为 00:00:00.000 或 00:00')
  return ((Number(match[1] || 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 +
    Number((match[4] || '').padEnd(3, '0'))
}

export function parse(source: string, extension = ''): Cue[] {
  const raw = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  if (!raw || raw.includes('\0')) throw Error('文件为空或编码不支持，请使用 UTF-8')
  const timed = ['vtt', 'srt'].includes(extension) || raw.includes('-->') || /^WEBVTT\b/.test(raw)
  const cues: Cue[] = []
  if (!timed) {
    for (const line of raw.split('\n')) if (line.trim()) cues.push(blank(line.trim()))
  } else {
    for (const block of raw.split(/\n(?:[ \t]*\n)+/)) {
      if (/^(NOTE|STYLE|REGION)(\s|$)/.test(block)) continue
      if (/^WEBVTT\b/.test(block) && !block.includes('-->')) continue
      const lines = block.split('\n')
      if (!lines[0].includes('-->')) lines.shift()
      const times = lines.shift()?.trim().match(/^(\S+)\s*-->\s*(\S+)(?:\s+.*)?$/)
      const text = lines.join('\n').trim()
      if (!times || !text || text.includes('-->')) throw Error('请检查字幕块和空行，第 ' + (cues.length + 1) + ' 段无法读取')
      const start = millis(times[1]), end = millis(times[2])
      if (end <= start) throw Error('第 ' + (cues.length + 1) + ' 段结束时间须晚于开始时间')
      cues.push({ ...blank(text), start, end })
    }
  }
  if (!cues.length || cues.length > 5000) throw Error('请导入 1 至 5000 段内容')
  return cues
}

export function issue(rows: Cue[], i: number, duration: number) {
  const { start, end, text } = rows[i]
  if (!text.trim()) return '正文为空'
  if (start === null || end === null) return '未定时'
  if (end <= start) return '时间倒置'
  if (start < (rows[i-1]?.end ?? 0)) return '与上段重叠或乱序'
  if (duration && end > duration) return '超出媒体'
  if (/\n\s*\n|-->/.test(text.trim())) return '含空行或箭头'
  return ''
}

export function render(rows: Cue[], format: string) {
  const time = (n: number) => format === 'srt' ? stamp(n).replace('.', ',') : stamp(n)
  return (format === 'vtt' ? 'WEBVTT\n\n' : '') + rows.map(({start,end,text},i) => {
    if (format === 'txt') return text.trim()
    if (format === 'log') return (start == null || end == null ? '[未定时]' :
      '[' + stamp(start) + ' – ' + stamp(end) + ']') + ' ' + text.trim()
    if (issue(rows,i,0)) throw Error('字幕时间或正文无效')
    return (format === 'srt' ? (i+1) + '\n' : '') + time(start!) + ' --> ' + time(end!) + '\n' + text.trim()
  }).join('\n\n') + '\n'
}
