import {catalog,type Drive} from './catalog.ts';
import type {Offer} from './ledger.mjs';

export type Choice=Drive|'other'|'unsure';
export type RequestSpec={
  raw:string;category:string;drive?:Drive;uncertain?:'sata'|'drive'|'conflict'|'help'|'other';
  price?:number;speed?:number;length?:number;size?:number;
  cable:boolean;metal:boolean;magnetic:boolean;toolFree:boolean;single:boolean;usb4:boolean;skipUSB4:boolean;
  watts?:number;ports?:number;gan:boolean;brand?:string;sku?:string;traits:string[];avoid:string[];
  exactSpeed:boolean;hostSpeed?:number;unmatched:string[];
};
const digits:Record<string,number>={'零':0,'〇':0,'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9};
function chineseNumber(v:string){
  if(!/[十百千万]/.test(v))return [...v].map(c=>digits[c]??c).join('');
  let part=0,n=0,total=0;
  const unit:Record<string,number>={'十':10,'百':100,'千':1000,'万':10000};
  for(const ch of v){
    if(ch in digits){n=digits[ch];continue}
    if(ch==='万'){total+=(part+n||1)*10000;part=0}
    else part+=(n||1)*unit[ch];
    n=0;
  }
  return String(total+part+n);
}
const compact=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
export function normalizeDemand(raw:string){
  return compact(raw).replace(/([零〇一二两三四五六七八九十百千万]+)点([零〇一二两三四五六七八九]+)/g,
      (_,a:string,b:string)=>chineseNumber(a)+'.'+chineseNumber(b))
    .replace(/(\d+(?:\.\d{1,4})?)(万|千)(?=元|块|人民币|以内|以下|左右|预算|上下|装|买|配|[，。,！!?]|$)/g,
      (_,n:string,unit:string)=>String(Math.round(Number(n)*(unit==='万'?10000:1000)*100)/100))
    .replace(/[零〇一二两三四五六七八九十百千万]+(?=个?人|口|块钱?|元|瓦|w|g|t|寸|英寸|以内|以下|左右|预算|刀|百元)/gi,chineseNumber)
    .replace(/(预算(?:为|是|在|只有)?|不超过|最多|至多|低于|不高于|控制在|不到)([零〇一二两三四五六七八九十百千万]+)/g,
      (_,a:string,b:string)=>a+chineseNumber(b))
    .replace(/(\d+)块([零〇一二两三四五六七八九0-9])(?![0-9]|彩虹|星|块|个|寸|tb?|gb?|条)/g,(_,a:string,b:string)=>a+'.'+chineseNumber(b)+'元')
    .replace(/(?:恩|嗯)微(?:米|美)|nvm[e亿]|nvm\.e/g,'nvme')
    .replace(/萨塔|撒塔|串口sata/g,'sata').replace(/(?:type|usb)[-‐‑]?c|泰普西|type西/g,'typec')
    .replace(/(?:雷电|usb)四/g,'usb4').replace(/gb\/s|gbit\/s|g每秒|吉比特每秒/g,'gbps')
    .replace(/m点[二2]|m\.二/g,'m.2');
}
function findBudget(t:string){
  // Never turn a model number, link speed, wattage or storage capacity into a budget.
  const explicit=t.match(/(?:预算(?:只有|不要超过|不超过|最多|大概|大约|控制在|不高于|为|是|在|约|[:：])?|最多花?|不超过|不高于|低于|不到|控制在|不超|[¥￥])(?:人民币)?[¥￥]?(\d+(?:\.\d{1,2})?)(?![\d.]|g|t|w|瓦|寸|英寸|mm)/);
  const unit=t.replace(/(?:^|[^0-9.])[1-9]块(?!钱|以内|以下|左右|预算|包邮|到手|就|能|[，。,！!?？]|$)/g,' ').match(/(\d+(?:\.\d{1,2})?)(?:元钱?|块钱?|人民币|以内|以下|左右)(?!固态|硬盘|盘|ssd|nvme|sata|m\.?2|电池)/);
  const val=explicit?.[1]||unit?.[1];
  if(!val)return undefined;
  return Math.round(Number(val)*100);
}
const promises: [RegExp,string][]=[
  [/免螺丝|免工具|不用螺丝刀/,'免工具'],[/铝合金|全铝|金属壳/,'铝合金'],[/磁吸/,'磁吸'],[/氮化镓|gan充电/,'氮化镓'],
  [/(?:带|配|含|送|自带)?(?:typec|c口|c转c|双c|c2c)(?:数据)?线|自带线|含线|配线/,'Type-C 线']
];
export function parseDemand(raw:string,choice?:Choice,offers:Offer[]=[]):RequestSpec{
  const t=normalizeDemand(raw);
  const positive=t.replace(/(?:不要|不需要|不用|不买|不换|不支持|不选|拒绝|排除|不考虑|不装|不打算用|不想要|不想买|不带|别买|别选|避开|不会用|不会|没打算)(?:再|用|买|装|换|上|的|旧|老|混用|考虑|支持|兼容)*(?:m\.?2)?(?:sata|nvme|双协议|单协议|usb4|雷电[345]?|(?:5|10|20|40)g(?:bps)?|磁吸|氮化镓|铝合金|typec线|苹果|绿联|奥睿科|联想)/g,'');
  const memory=/nvme|pcie|pci-e/.test(positive);
  const sata=/(?:^|[^m])sata/.test(positive);
  const m2=/m\.?2|m二/.test(positive);
  const is25=/2[.]5(?:英?寸|吋)?|二点五英?寸/.test(positive);
  const both=/双协议|两种(都|盘)|混用|双模硬盘/.test(positive)||memory&&sata;
  // Spaces separate model numbers from following speeds and from numeric part IDs.
  const tokens=raw.normalize('NFKC').toLowerCase().replace(/(?:不要|不需要|不买|排除|避开|不考虑|别买|别选)\s*(?:绿联\s*)?[a-z0-9+-]+/g,' ');
  const match=catalog.filter(p=>p.drive&&new RegExp('(?:^|[^a-z0-9])'+p.sku+'(?![a-z0-9])','i').test(tokens));
  // The retail bundle includes a second cable and has a different checkout SKU.
  const number=(id:string)=>new RegExp('(?:^|[^a-z0-9])'+id+'(?![a-z0-9]|\\s*[元块])').test(tokens)&&
    (/绿联|硬盘盒|ugreen/.test(positive)||tokens.trim()===id);
  const cm400=match.some(p=>p.sku==='cm400')||number('10902');
  const bundle=cm400&&/双线|10902\+25187|cm400-dual-cable/.test(positive);
  const part=cm400?(bundle?'cm400-dual-cable':'cm400'):number('95846')?'d601':number('15509')?'cm578':undefined;
  const customOffers=offers.filter(x=>!x.sku);
  const custom=customOffers.filter(x=>t.includes(compact(x.category))||t.includes(compact(x.name)))
    .sort((a,b)=>b.category.length-a.category.length)[0];
  const driveMention=/硬盘盒|固态盒|硬盘外接|外置盒|转硬盘|固态.*盒|盘盒|硬盘壳|ssd盒|外接.*固态/.test(t);
  const charger=/充电头|充电器|快充头|电源适配器|氮化镓|充电插头|适配器|充电砖/.test(t);
  const rawDrive=/(?:买|找|推荐|想要)(?:1块|个|块)?(?:m\.?2)?(?:nvme|sata)?(?:固态硬盘|固态盘|ssd|固态)(?!盒|.*(?:盒子|外接|盒|扩展壳))/.test(t);
  const disk=driveMention||!!choice||!!part||match.length>0||!custom&&!rawDrive&&!charger&&(memory||sata||m2||both||/ngff|硬盘在手|msata/.test(t));
  const category=disk?'硬盘盒':charger?'充电器':custom?.category||'';
  const namedPower=charger?catalog.filter(x=>x.watts&&t.includes(compact(x.name))):[];
  const budget=findBudget(t);
  const need:RequestSpec={
    raw,category,price:budget,cable:false,metal:false,magnetic:false,toolFree:false,gan:false,
    single:/只(?:要|买|支持|选|用)单协议|不要双协议|必须单协议|单协议版/.test(t),
    usb4:/usb4|雷电[345]?/.test(positive),skipUSB4:/(?:不要|不用|排除|避开|别选|不考虑)(?:上|买)?(?:usb4|雷电|40g)/.test(t),
    traits:[],avoid:[],exactSpeed:false,unmatched:[]
  };
  const brandEntries: [RegExp,string][]=[[/绿联|ugreen/,'绿联'],[/奥睿科|奥瑞科|orico/,'奥睿科'],[/山泽|samzhe/,'山泽'],[/联存|linstorage/,'联存'],[/尤达大师|yottamaster/,'尤达大师'],[/麦沃|maiw(o|uo)/,'麦沃'],[/联想|thinkplus|lenovo/,'联想'],[/苹果原装|apple原装|苹果官方|苹果牌|苹果的充电器|只要苹果/,'苹果']];
  const brands=brandEntries.filter(([pattern])=>pattern.test(positive));
  if(brands.length===1)need.brand=brands[0][1];
  for(const [pattern,label] of brandEntries)if(pattern.test(t)&&!pattern.test(positive))need.avoid.push(label);
  const traits=promises.filter(([pattern])=>pattern.test(positive)).map(([,label])=>label);
  need.cable=traits.includes('Type-C 线');need.metal=traits.includes('铝合金');need.magnetic=traits.includes('磁吸');
  need.toolFree=traits.includes('免工具');need.gan=traits.includes('氮化镓');
  need.traits=traits;
  if(category==='硬盘盒'){
    if(part)need.sku=part;
    else if(match.length===1)need.sku=match[0].sku;
    const unsupported=/3\.5(?:英?寸|吋)?|msata|u\.2|sas硬盘|机械硬盘(?!.*2\.5)/.test(positive)&&!is25;
    if(unsupported||choice==='other')need.uncertain='other';
    else if(choice==='unsure')need.uncertain='help';
    else if(choice)need.drive=choice;
    else if(is25&&(/nvme|m\.?2/.test(positive)))need.uncertain='conflict';
    else if(is25)need.drive='sata25';
    else if(both&&!/(不|无)(会|想|考虑|需要)?混用/.test(t))need.drive='both';
    else if(memory)need.drive='nvme';
    else if(sata&&m2)need.drive='sata';
    else if(sata)need.uncertain='sata';
    else if(part)need.drive=part==='cm578'?'both':'nvme';
    else if(match.length===1)need.drive=match[0].drive;
    else need.uncertain='drive';
    const length=positive.match(/(?:^|[^\d])(2230|2242|2260|2280|22110)(?!\d|元|块)/)?.[1];
    if(length)need.length=Number(length);
    const size=positive.match(/(\d+(?:\.\d+)?)t(?:b|固态|硬盘|的|盘|$|[,.，。])/);
    if(size)need.size=Number(size[1]);
    const host=positive.match(/(?:电脑|主机|接口|usb口|笔记本|手机)(?:的|接口|只有|仅|支持|最高|是|只支持|只到|有|最大|为|到)*(\d+)g(?:bps)?/);
    if(host)need.hostSpeed=Number(host[1]);
    const speeds=Array.from(positive.replace(host?.[0]||'','').matchAll(/(?:^|[^\d])(\d{1,3})g(?:bps|速率|高速|档|版|的|[,.，。]|$)/g),m=>Number(m[1]));
    const explicit=speeds.filter(n=>n<=100);
    need.speed=need.usb4?40:explicit.length?Math.max(...explicit):need.drive==='sata25'||need.drive==='sata'?undefined:10;
    need.exactSpeed=!!explicit.length&&/只要|只买|只认准|锁定|指定|这一档|不要更高/.test(t);
    if(need.drive==='both'&&need.single&&!choice)need.uncertain='conflict';
    if(need.length===22110)need.unmatched.push('22110 加长盘');
    if(/双盘位|两个盘同时|同时装|raid|克隆|一键拷贝|硬盘座|带屏幕/.test(positive))need.unmatched.push('双盘位、独立克隆或其他特殊功能');
    if(/防水|防尘|防摔/.test(positive))need.unmatched.push('防护等级');
  }else if(category==='充电器'){
    if(namedPower.length===1)need.sku=namedPower[0].sku;
    const watts=positive.match(/(\d{1,3})(?:瓦|w)(?![a-z])/);
    if(watts)need.watts=Number(watts[1]);
    need.ports=/三口|3口|三端口/.test(t)?3:/两个口|双口|双c口|2口|双usb|双typec/.test(t)?2:undefined;
    if(/无线|车载|苹果手表|方口|圆口|充电宝|磁吸|移动电源/.test(positive))need.unmatched.push('非标准 USB-C 有线充电');
    if(/私有协议|超级快充|小米快充|华为快充|pps|pd3|vooc|qc[3-5]/.test(positive))need.unmatched.push('指定的快充协议');
  }
  return need;
}
