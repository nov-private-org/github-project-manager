export const themes = [
  {name:'山海日落', paper:'#fff9ed', ink:'#193f43', accent:'#b34a29', sky:['#ffcd97','#ff845c','#ffdf94'], layers:['#dc7452','#ad5948','#634649','#27454a','#103739']},
  {name:'午夜星河', paper:'#131e3b', ink:'#ffefce', accent:'#f8c478', sky:['#0b1334','#44508c','#faa586'], layers:['#656699','#404880','#2c3666','#22294f','#131e3b']},
  {name:'春日来信', paper:'#fff3f2', ink:'#67213c', accent:'#ae3048', sky:['#ffe4e0','#ffb8aa','#ff8f88'], layers:['#f28980','#cc455d','#95274c','#763057','#5b233e']},
  {name:'松金致谢', paper:'#f7f5ea',ink:'#103c38',accent:'#875812',sky:['#f9efcf','#e0be72','#fff0bd'],layers:['#c9a15c','#8e9768','#518173','#286257','#103c38']}
]
export const sample = {
 year:String(new Date().getFullYear()), title:'这一年，山海相逢',
 summary:'从春天的第一趟列车，到冬日海边的落日。谢谢你陪我，把平凡的日子过成了值得收藏的风景。',
 events:['三月 · 去大理看了一场花开','七月 · 第一次一起登上海拔三千米','十二月 · 搬进有阳光的小家'],
 wish:'愿新的一年，我们仍有远方，也有彼此。', author:'小满', theme:0, photo:'', x:50,y:50,zoom:1
}
export type Card = typeof sample
const backgrounds = new Map<number,HTMLCanvasElement>()
function landscape(index:number){
 const existing=backgrounds.get(index)
 if(existing)return existing
 const el=document.createElement('canvas')
 el.width=1080;el.height=640
 const c=el.getContext('2d')!, t=themes[index]
 let seed=138
 const rand=()=> (seed=seed*16807%2147483647)/2147483647
 function circle(x:number,y:number,r:number,color:string){
   c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()
 }
 const sky=c.createLinearGradient(0,0,0,495)
 t.sky.forEach((s,i)=>sky.addColorStop(i/2,s))
 c.fillStyle=sky;c.fillRect(0,0,1080,640)
 if(index===2){
   function flower(x:number,y:number,r:number,color:string){
     c.save();c.translate(x,y);c.rotate(rand()*4)
     for(let j=0;j<8;j++){
       c.rotate(Math.PI/4);c.beginPath();c.ellipse(0,r*.55,r*.29,r*.6,0,0,Math.PI*2);c.fillStyle=color;c.fill()
     }
     circle(0,0,r*.22,'#ffc658')
     c.restore()
   }
   for(let i=0;i<55;i++)flower(rand()*1150,450+rand()*250,25+rand()*65,t.layers[i%5])
   flower(1000,80,172,'#f64c4e');flower(836,266,126,'#fff7e0')
   flower(555,483,150,'#f85a47');flower(272,560,110,'#fff7e0');flower(920,563,218,'#a92150')
 }else{
   if(index===1)for(let i=0;i<260;i++)circle(rand()*1080,rand()*380,rand()*2.6,'#fff4d6')
   circle(795,260,116,'#fff5c5')
   if(index===1)circle(753,224,102,'#30396c')
   c.fillStyle=sky;c.save();c.translate(0,990);c.scale(1,-1);c.fillRect(0,350,1080,145);c.restore()
   for(let i=0;i<1300;i++){
     const y=rand()*145
     c.fillStyle=i%3?'#ffffff38':'#d569642c'
     c.fillRect(rand()*1080,495+y,rand()*60,rand()*4)
     if(i<200){c.fillStyle='#fff5baba';c.fillRect(795+(rand()-.5)*(140-y*.6)-20,495+y,rand()*50,rand()*4)}
   }
   for(let j=0;j<5;j++){
     const left=j%2===0
     const end=[1080,920,680,590,480][j]
     const base=495+j*j*9
     c.save()
     if(!left){c.translate(1080,0);c.scale(-1,1)}
     c.fillStyle=t.layers[j]
     c.beginPath();c.moveTo(0,base)
     let noise=0
     for(let x=0;x<=end;x++){
       noise=noise*.95+rand()*4-2
       const y=base-(1-x/end)*(172+31*Math.sin(x/63+j)+16*Math.cos(x/28)+noise)
       c.lineTo(x,y)
       if(j>=3 && rand()<.21){
         const h=(1-x/end)*(rand()*90+12)
         for(let n=0;n<4;n++){
           c.lineTo(x-h*(.19-.035*n),y-h*n*.18);c.lineTo(x,y-h*(n*.18+.46));c.lineTo(x+h*(.19-.035*n),y-h*n*.18)
         }
         c.lineTo(x,y)
       }
     }
     c.fill();c.restore()
   }
   if(!index){
     c.strokeStyle=t.ink;c.lineWidth=4
     for(const [x,y,w] of [[605,215,25],[680,178,16],[565,157,13],[734,236,11]]){
       c.beginPath();c.moveTo(x-w,y-8);c.quadraticCurveTo(x-4,y-9,x,y);c.quadraticCurveTo(x+4,y-13,x+w,y-15);c.stroke()
     }
   }
 }
 const pixels=c.getImageData(0,0,1080,640)
 for(let i=0;i<pixels.data.length;i+=4){
   const g=(rand()-.5)*19
   for(let n=0;n<3;n++)pixels.data[i+n]+=g
 }
 c.putImageData(pixels,0,0);backgrounds.set(index,el)
 return el
}
export function draw(canvas:HTMLCanvasElement,d:Card,img?:HTMLImageElement){
 const c=canvas.getContext('2d')!,t=themes[d.theme]
 const serif='"Songti SC","Noto Serif CJK SC",serif'
 function wrap(value:string,size:number,width:number){
   c.font=size+'px '+serif
   const lines:string[]=[]
   for(const para of value.trim().replace(/\n{3,}/g,'\n\n').split('\n')){
     let line=''
     for(const {segment} of new Intl.Segmenter('zh').segment(para)){
       if(c.measureText(line+segment).width>width){lines.push(line);line=''}
       line+=segment
     }
     lines.push(line)
   }
   return value.trim()?lines:[]
 }
 const summary=wrap(d.summary,40,924),wish=wrap(d.wish,44,924)
 const events=d.events.filter(e=>e.trim()).map(e=>wrap(e,38,854))
 const content=summary.length*66+events.reduce((s,e)=>s+e.length*58+23,0)+wish.length*68+(d.author.trim()?86:0)
 canvas.width=1080;canvas.height=Math.max(1350,content+938)
 c.fillStyle=t.paper;c.fillRect(0,0,1080,canvas.height)
 if(img){
   const scale=Math.max(1080/img.width,640/img.height)*d.zoom
   const w=img.width*scale,h=img.height*scale
   c.save();c.beginPath();c.rect(0,0,1080,640);c.clip()
   c.drawImage(img,(1080-w)*d.x/100,(640-h)*d.y/100,w,h)
   const shade=c.createLinearGradient(0,0,0,470)
   shade.addColorStop(0,'#000b');shade.addColorStop(1,'#0000')
   c.fillStyle=shade;c.fillRect(0,0,1080,470);c.restore()
 }else c.drawImage(landscape(d.theme),0,0)
 function line(s:string,x:number,y:number,size:number,width=924,bold=false){
   c.font=(bold?'bold ':'')+size+'px '+serif;c.fillText(s,x,y,width)
 }
 c.fillStyle=img?'white':t.ink
 c.font=d.theme===2?'italic 148px Georgia,serif':'162px Georgia,serif'
 c.fillText(d.year,70,187)
 line(d.title.trim(),78,283,64,710,true)
 c.fillStyle=t.ink
 let y=742
 if(d.theme===1)c.textAlign='center'
 for(const s of summary){line(s,d.theme===1?540:78,y,40);y+=66}
 c.textAlign='left'
 if(events.length){
   y+=24
   for(const [i,e] of events.entries()){
     c.fillStyle=t.accent;line(d.theme===2?String(i+1).padStart(2,'0'):d.theme===1?'☾':'✦',78,y,34);c.fillStyle=t.ink
     for(const s of e){line(s,144,y,38,854);y+=58}
     y+=23
   }
 }
 y=canvas.height-86-(d.author.trim()?86:0)-Math.max(0,wish.length-1)*68
 c.fillStyle=t.accent
 if(wish.length||d.author.trim()){
   c.globalAlpha=.42;c.fillRect(78,y-92,924,2);c.globalAlpha=1
 }
 if(d.theme===1)c.textAlign='center'
 for(const s of wish){line(s,d.theme===1?540:78,y,44,924,true);y+=68}
 if(d.author.trim()){c.textAlign=d.theme===1?'center':'right';line('—  '+d.author.trim(),d.theme===1?540:1002,canvas.height-80,39)}
}
