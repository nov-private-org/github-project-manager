const guidePattern=/^一句话结论\n([^\n]+)\n\nS · 背景\n([^\n]+)\n\nT · 目标\n([^\n]+)\n\nA · 做法\n((?:\d+\. [^\n]+\n)+)\nR · 结果\n([^\n]+)$/

export function parseNote(summary:string){
  const text=summary.replace(/\r\n/g,'\n').trim()
  const marker='\n\n要点与原文\n\n'
  const index=text.indexOf(marker)
  const lead=index<0?text:text.slice(0,index)
  const match=lead.match(guidePattern)
  const guide=match?{lead,overview:match[1],s:match[2],t:match[3],
    actions:match[4].trim().split('\n').map(line=>line.replace(/^\d+\. /,'')),r:match[5]}:null
  const body=guide&&index>=0?text.slice(index+marker.length):guide?'':text
  // Only fold complete, numbered citations. Keep unrecognised older notes intact.
  const blocks=body.split(/\n\n(?=\d+\. |第 \d+ 段 · )/).filter(Boolean).map(block=>{
    const split=block.indexOf('\n原文「')
    return /^\d+\. /.test(block)&&split>0&&block.endsWith('」')
      ?{detail:block.slice(0,split),quote:block.slice(split+4,-1)}
      :{detail:block,quote:''}
  })
  return {guide,blocks}
}
