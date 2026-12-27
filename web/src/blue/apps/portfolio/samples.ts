// Local illustrations. Only these fixed assets may use SVG in a portfolio.
function art(body:string) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 560" width="1200" height="560" font-family="Arial, sans-serif">${body}</svg>`)
}
const mountain = `<path fill="#82a596" d="M0 305L122 209 145 217 225 149 271 166 330 116 367 138 386 133 523 250 552 245 602 280 710 178 750 194 825 122 946 215 1060 125 1200 268V560H0Z"/>
<path fill="#ceddcd" d="M210 165L225 149 271 166 330 116 367 138 386 133 446 185 389 150 370 168 338 145 299 194 305 171 259 205 233 177 187 213Z"/>
<path fill="#507c70" d="M0 199L69 242 149 263 208 309 291 275 343 227 376 238 404 216 496 259 566 315 658 302 780 219 851 239 978 175 1055 213 1200 178V560H0Z"/>
<path fill="#28594f" d="M0 335L127 304 195 317 301 362 385 327 461 342 608 398 780 301 980 310 1200 240V560H0Z"/>
<path fill="#133e38" d="M0 329Q120 335 241 390T510 401L725 353 900 425 1200 312V560H0Z"/>`
const trees = Array.from({length:80},(_,i)=>{
 const x=i*16, h=35+i*39%74
 return `<path fill="#0b302d" transform="translate(${x} ${410+60*Math.sin(x/300)})" d="M-19 0L-9 -24H-16L-6 -47H-10L0 -${h+34} 10 -47H6L16 -24H9L19 0V180H-19Z"/>`
}).join('')
export const trail=art(`<defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#a6d6cd"/><stop offset=".55" stop-color="#f1ebc2"/></linearGradient>
<clipPath id="screen"><rect width="294" height="600" rx="39"/></clipPath>
<filter id="shadow" x="-50%" width="200%" y="-50%" height="200%"><feGaussianBlur stdDeviation="16"/></filter>
</defs><rect width="1200" height="560" fill="url(#sky)"/><circle cx="512" cy="146" r="70" fill="#fff6cd"/>
${mountain}${trees}
<g transform="translate(76 180)" fill="white"><path d="M0 56L40 0 65 36 81 13 111 56H93L81 39 69 56H55L40 30 19 56Z"/>
<text y="152" font-size="90" font-weight="bold" letter-spacing="-4">Trailside</text>
<text y="207" font-size="24" letter-spacing="5">FIND YOUR WAY</text></g>
<g transform="translate(620 53) rotate(9 147 300)">
<rect x="12" y="12" width="313" height="630" rx="50" filter="url(#shadow)" opacity=".42"/>
<rect x="-9" y="-9" width="312" height="618" rx="49" fill="#101c1b" stroke="#69877d" stroke-width="4"/>
<g clip-path="url(#screen)">
<rect width="294" height="600" fill="url(#sky)"/><circle cx="214" cy="128" r="42" fill="#fff3ce"/>
<g transform="translate(-74 56) scale(.58)">${mountain}${trees}</g>
<path d="M47 296Q90 232 113 259T169 203L222 174" stroke="#efff93" stroke-width="4" fill="none" stroke-linecap="round" stroke-dasharray="7 9"/>
<circle cx="221" cy="174" r="8" fill="#efff93"/>
<text x="21" y="24" font-size="13" font-weight="bold">9:41</text><rect x="105" y="7" width="84" height="21" rx="11"/>
<text x="230" y="23" font-size="12">▮▮▮ ▰</text><circle cx="35" cy="65" r="17" fill="white"/><path d="M39 57L31 65 39 73" fill="none" stroke="#23433c" stroke-width="2"/>
<rect y="312" width="294" height="306" rx="26" fill="#fbfbf4"/>
<g fill="#123c34"><text x="21" y="350" font-size="12" letter-spacing="2">TRAIL NO. 08</text><text x="20" y="387" font-size="30" font-weight="bold">Alpine Loop</text>
<text x="21" y="420" font-size="14">8.6 km　 •　 3 h 20 min　 •　 420 m</text>
<rect x="18" y="450" width="258" height="50" rx="25" fill="#ceee79"/><text x="102" y="481" font-size="16" font-weight="bold">Start hike</text></g></g></g>
<g transform="translate(1015 202) rotate(9)" fill="#fff" font-size="17"><circle cx="55" cy="55" r="55" fill="#113d38"/><circle cx="55" cy="55" r="47" fill="none" stroke="#aad2b5" stroke-dasharray="2 5" stroke-width="5"/><path d="M55 18L66 55 44 55Z" fill="#d1ed75"/><path d="M55 92L66 55 44 55Z"/></g>`)
export const charts=art(`<rect width="1200" height="560" fill="#cddcfc"/><g transform="translate(110 70)"><rect width="980" height="500" rx="22" fill="#fff"/><rect width="200" height="500" rx="22" fill="#172353"/><text x="28" y="65" fill="#fff" font-size="30" font-weight="bold">Orbit.</text>${['Overview','Analytics','Reports','Team'].map((t,i)=>`<text x="28" y="${148+i*58}" fill="#dae2ff" font-size="18">${t}</text>`).join('')}
<text x="250" y="70" font-size="28" fill="#162453">Revenue overview</text><text x="250" y="150" font-size="46" font-weight="bold" fill="#162453">￥ 284,520</text>${[70,120,95,147,213,175,140,196,178,222,193,246].map((h,i)=>`<rect x="${250+i*57}" y="${450-h}" width="35" height="${h}" rx="5" fill="${i===11?'#324fea':'#9bb2fb'}"/>`).join('')}</g>`)

export const pipeline=art(`<rect width="1200" height="560" fill="#10283d"/>
<g font-family="PingFang SC, Microsoft YaHei, sans-serif" fill="#fff">
<text x="65" y="86" font-size="46" font-weight="bold">订单写入 · 幂等处理</text>
<text x="1134" y="82" font-size="34" text-anchor="end" fill="#ffda98">虚构示意图</text>
<path d="M285 310H360M735 310H790V207H844M790 310V418H844" fill="none" stroke="#bbd9ec" stroke-width="6"/>
<path fill="#bbd9ec" d="M352 295l22 15-22 15ZM837 192l22 15-22 15ZM837 403l22 15-22 15Z"/>
${[[60,232,225,'提交订单','携带请求键'],[375,232,360,'事务内写入','租户 + 键唯一'],[860,129,280,'首次成功','提交订单号'],[860,340,280,'键已存在','核对后回读']].map(([x,y,w,a,b],i)=>`<g transform="translate(${x} ${y})"><rect width="${w}" height="156" rx="18" fill="${i===1?'#0e706a':'#234562'}"/><g text-anchor="middle" transform="translate(${Number(w)/2} 0)"><text y="64" font-size="39" font-weight="bold">${a}</text><text y="119" font-size="34" fill="#d4edf6">${b}</text></g></g>`).join('')}
<text x="62" y="493" font-size="32" fill="#9fe5d7">同键不同请求内容 → 拒绝并提示冲突</text></g>`)
