import { useEffect, useRef, useState } from 'react';
import { Button, Input, Select } from 'antd';
import { download, fullText, problem, share, type Copy, type Cover } from './model';

const colors=[
  ['#f2ecdf','#173b32','#ad4122'],
  ['#142c40','#edf7fe','#85ddd1'],
  ['#452b5c','#fff2eb','#ffb48e'],
];
function defaultCover(value:Copy):Cover {
  const title=value.title.trim()||value.body.trim().split(/[\n。！？]/)[0]||value.body;
  return {h:[...title].slice(0,28).join(''),sub:'',tone:0};
}
function draw(canvas:HTMLCanvasElement,cover:Cover,day:string) {
  const pen=canvas.getContext('2d');
  if(!pen)return;
  const [bg,ink,accent]=colors[cover.tone]||colors[0];
  function wrap(ctx:CanvasRenderingContext2D,text:string,width:number) {
    const lines:string[]=[];
    let row='';
    for(const ch of [...text.trim()]) {
      if(row && ctx.measureText(row+ch).width>width) {
        if(/^[，。！？、：）】》,.!?]$/.test(ch)&&[...row].length>1){
          const chars=[...row],last=chars.pop()!;
          lines.push(chars.join(''));row=last;
        } else {lines.push(row);row='';}
      }
      row+=ch;
    }
    if(row.trim())lines.push(row);
    return lines;
  }
  const font=(w:number,s:number)=>{pen.font=w+' '+s+'px system-ui,"PingFang SC","Noto Sans CJK SC",sans-serif';};
  pen.fillStyle=bg;pen.fillRect(0,0,1080,1440);
  pen.fillStyle=ink;font(650,36);pen.fillText('随 手 记',80,141);
  pen.fillRect(80,190,920,3);pen.fillRect(80,1291,920,3);
  font(500,31);pen.fillText(day.replaceAll('-','  /  '),80,1365);
  pen.fillStyle=accent;
  for(let i=0;i<3;i++){pen.beginPath();pen.arc(897+46*i,126,13-i*2,0,Math.PI*2);pen.fill();}
  pen.fillRect(82,1017,103,12);
  const h=[...cover.h].slice(0,28).join('');
  let size=124,lines:string[];
  do{
    font(780,size);lines=wrap(pen,h,916);
    if(lines.length<=4 && (lines.length<=1 || pen.measureText(lines.at(-1)!).width>size*2.7) || size<=86)break;
    size-=4;
  }while(size>76);
  if(lines.length>1) {
    const width=Math.min(916,Math.ceil(pen.measureText(h).width/lines.length/size)*size+3);
    const balanced=wrap(pen,h,width);
    if(balanced.length===lines.length)lines=balanced;
    if(lines.length===2) {
      const point=h.search(/[，、。！？]/)+1;
      const parts=[h.slice(0,point),h.slice(point)];
      if(point>2 && parts.every(s=>s.length>2 && pen.measureText(s).width<=916))lines=parts;
    }
  }
  pen.fillStyle=ink;
  lines.forEach((line,i)=>pen.fillText(line,77,625+(i-(lines.length-1)/2)*size*1.3,923));
  font(500,44);
  wrap(pen,[...cover.sub].slice(0,36).join(''),910).forEach((v,i)=>pen.fillText(v,80,1118+62*i,915));
}

export default function CoverEditor({value,day,change,save,busy}:{
  value:Copy;day:string;change:(c:Cover)=>void;save:(files:File[])=>void;busy:boolean
}) {
  const cover=value.cover||defaultCover(value);
  const canvas=useRef<HTMLCanvasElement>(null);
  const [note,setNote]=useState('');
  const {h,sub,tone}=cover;
  useEffect(()=>{if(canvas.current)draw(canvas.current,{h,sub,tone},day);},[h,sub,tone,day]);
  function act(kind:'download'|'share'|'upload') {
    const node=canvas.current;
    if(!node||!h.trim())return;
    setNote('');
    node.toBlob(blob=>{
      if (!blob) {setNote('请检查浏览器的制图权限');return;}
      const file=new File([blob],'随手记-'+day+'.png',{type:'image/png'});
      if(kind==='download')download(file);
      else if(kind==='upload')save([file]);
      else void share(fullText(value),[file]).then(setNote).catch(e=>setNote(problem(e)));
    },'image/png');
  }
  return <div className="qw-cover">
    <div className="qw-cover-fields">
      <label>封面标题<Input maxLength={28} value={h} onChange={e=>change({...cover,h:e.target.value})}/></label>
      <label>补充一句<Input maxLength={36} value={sub} onChange={e=>change({...cover,sub:e.target.value})}/></label>
      <div className="qw-row">
        <Select aria-label="封面配色" value={tone} onChange={tone=>change({...cover,tone})}
          options={['米白与松绿','深蓝与薄荷','紫藤与杏色'].map((label,value)=>({label,value}))}/>
        <Button type="text" onClick={()=>change({...defaultCover(value),tone})}>取用文案标题</Button>
      </div>
    </div>
    <canvas ref={canvas} width={1080} height={1440} aria-label="封面预览，1080 × 1440"/>
    <div className="qw-row qw-cover-actions">
      <Button disabled={!h.trim()||busy} onClick={()=>act('upload')}>存入素材库</Button>
      <Button disabled={!h.trim()} onClick={()=>act('download')}>下载封面</Button>
      <Button disabled={!h.trim()} onClick={()=>act('share')}>分享图文</Button>
    </div>
    {note&&<p role="status">{note}</p>}
  </div>;
}
