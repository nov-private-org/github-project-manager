// No paid placement. Manufacturer pages support specifications, not a claim of stock.
export const reviewed='2026-12-29';
export const guidance='https://www.kingston.com/cn/blog/pc-performance/two-types-m2-vs-ssd';
export type Drive='nvme'|'sata'|'both'|'sata25';
export type Item={
  sku:string;name:string;brand:string;category:string;detail:string;source:string;
  channels?:[string,string][];reference?:number;merchant?:string;
  drive?:Drive;speed?:number;lengths?:number[];maxTB?:number;
  cable?:boolean;metal?:boolean;magnetic?:boolean;toolFree?:boolean;
  watts?:number;ports?:number;gan?:boolean;
};
const green=(n:number)=>'https://www.lulian.cn/product/'+n+'.html';
const orico=(n:number)=>'https://www.orico.com.cn/index/product/detail/'+n+'.html';
const jd=(n:string):[string,string]=>['京东','https://item.jd.com/'+n+'.html'];
const tmall=(n:string):[string,string]=>['天猫','https://detail.tmall.com/item.htm?id='+n];
const disk='硬盘盒',power='充电器';
const lenovo=(sku:string,name:string,watts:number,price:number,detail:string,extra:Partial<Item>={}):Item=>({
  sku:'len-'+sku,brand:'联想',category:power,name,watts,detail,merchant:'联想商城',reference:price*100,
  source:'https://s.lenovo.com.cn/search/?key=%E5%85%85%E7%94%B5%E5%99%A8',
  channels:[['商品页','https://item.lenovo.com.cn/product/'+sku+'.html']],...extra,
});
const apple=(sku:string,watts:number,price:number,detail:string,ports=1):Item=>({
  sku,brand:'苹果',category:power,name:'Apple '+watts+'W '+(ports===2?'双口小型':'')+'电源适配器',watts,detail,ports,
  merchant:'Apple 中国',reference:price*100,source:'https://www.apple.com.cn/shop/product/'+sku+'/a'
});
export const catalog:Item[]=[
  {sku:'d601',name:'绿联 D601',brand:'绿联',category:disk,drive:'nvme',speed:10,maxTB:8,cable:true,metal:true,
    detail:'M.2 M-Key · 自带 Type-C 线 · 铝合金和散热贴',source:green(2011),
    channels:[tmall('873567353465&skuId=6138288005767'),jd('100413458820')]},
  {sku:'cm400',name:'绿联 CM400（10902）',brand:'绿联',category:disk,drive:'nvme',speed:10,cable:true,metal:true,toolFree:true,
    detail:'10Gbps 热卖款 · 免工具 · 京东该套餐写明配送 C 口数据线',source:'https://www.lulian.cn/news/1390.html',
    channels:[jd('100015801178')]},
  {sku:'cm400-dual-cable',name:'绿联 CM400 双线（10902+25187）',brand:'绿联',category:disk,drive:'nvme',speed:10,cable:true,metal:true,toolFree:true,
    detail:'双线套餐 · 另配 0.25 米 USB-A 转 C 线 · 单协议',source:'https://www.lulian.cn/news/1390.html',
    channels:[jd('100064999077')]},
  {sku:'ddm2-c3-g2',name:'奥睿科 DDM2-C3-G2',brand:'奥睿科',category:disk,drive:'nvme',speed:10,maxTB:4,
    lengths:[2230,2242,2260,2280],cable:true,detail:'2230 至 2280 · 0.3 米 C/A 转 C 线 · ABS 和金属',source:orico(3811)},
  {sku:'cm578',name:'绿联 CM578',brand:'绿联',category:disk,drive:'both',speed:10,maxTB:8,metal:true,
    detail:'M.2 双协议 · 铝合金和散热硅胶 · 核对所选套餐的线材',source:green(2102),
    channels:[jd('100048258508'),tmall('586614537938')]},
  {sku:'m2pjh-c3',name:'奥睿科 M2PJH-C3',brand:'奥睿科',category:disk,drive:'both',speed:10,
    lengths:[2230,2242,2260,2280],cable:false,detail:'M.2 双协议 · 2230 至 2280 · Type-C 直插',source:orico(3323)},
  {sku:'cm767',name:'绿联 CM767',brand:'绿联',category:disk,drive:'both',speed:10,maxTB:8,
    detail:'M.2 双协议 · USB 3.2 Gen 2 · 核对长度和配线',source:green(1190)},
  {sku:'d601a',name:'绿联 D601A',brand:'绿联',category:disk,drive:'nvme',speed:20,maxTB:8,cable:true,
    detail:'自带 Type-C 线 · 需主机也支持 20Gbps 才能发挥带宽',source:green(2017),
    channels:[jd('100317229391'),tmall('873567353465&skuId=6136425965229')]},
  {sku:'tcm2-g20',name:'奥睿科 TCM2-G20',brand:'奥睿科',category:disk,drive:'nvme',speed:20,maxTB:8,cable:true,metal:true,
    detail:'铝合金 · C 转 C/A 二合一线 · 主机需支持对应速率',source:orico(3813)},
  {sku:'d703',name:'绿联 D703',brand:'绿联',category:disk,drive:'nvme',speed:40,maxTB:8,lengths:[2280],metal:true,
    detail:'限 2280 · USB4 / 雷电 · 有风扇，主机带宽决定实际速度',source:green(2064),
    channels:[jd('100146858069'),tmall('755840908552')]},
  {sku:'oum2-u4',name:'奥睿科 OUM2-U4',brand:'奥睿科',category:disk,drive:'nvme',speed:40,maxTB:8,cable:true,
    detail:'USB4 · 铝合金和 ABS · 0.3 米 C 转 C/A 线',source:orico(3615)},
  {sku:'d619',name:'绿联 D619',brand:'绿联',category:disk,drive:'nvme',speed:10,magnetic:true,toolFree:true,metal:true,
    detail:'磁吸外录 · 免工具 · 镁铝合金 · 需核对手机接口',source:green(2062),
    channels:[jd('100182400174'),tmall('838542788551&skuId=6111144352086')]},
  {sku:'tc20-m2-10g',name:'奥睿科 TC20-M2-10G',brand:'奥睿科',category:disk,drive:'nvme',speed:10,maxTB:2,lengths:[2230],cable:true,
    detail:'仅限 2230 短盘 · 透明外壳 · C 转 C 线',source:orico(3787)},
  {sku:'cm479',name:'绿联 CM479',brand:'绿联',category:disk,drive:'sata25',cable:true,
    detail:'2.5 英寸 SATA · 7 或 9.5 毫米厚 · C 转 C 和 A 转 C 两条线',source:green(2099),
    channels:[jd('100024212290'),tmall('548124186132&skuId=5982264383317')]},
  {sku:'cm471',name:'绿联 CM471',brand:'绿联',category:disk,drive:'sata25',speed:5,maxTB:8,
    detail:'2.5 英寸 SATA · USB 3.0 · 线身一体',source:green(2100),
    channels:[jd('100022646264'),tmall('548124186132')]},
  lenovo('1055726','联想 65W 一体式',65,88,'Type-C · 一体式，核对设备充电档位'),
  lenovo('1044373','thinkplus 口红电源 Young',65,125,'USB-C · 氮化镓 · 4X21M24394',{gan:true}),
  lenovo('1058505','联想 USB-C 标准适配器',100,139,'100W · 黑色 · 核对电脑支持的输入功率'),
  lenovo('1044370','thinkplus 100W 迷你适配器',100,255,'USB-C · 氮化镓 · 4X21K23239',{gan:true}),
  apple('mw4d3ch',35,449,'两个 USB-C 端口 · 同时充电会分配总功率',2),
  apple('mgkp4ch',40,299,'USB-C · 最高 60W 动态输出，按 40W 选型'),
  apple('mkfp4ch',70,449,'USB-C · 另核对线材和设备支持的功率'),
  apple('mw2l3ch',96,584,'USB-C · 另核对线材和设备支持的功率'),
  apple('mkfq4ch',140,729,'USB-C · 大功率充电需设备与线材同时支持'),
];
export const bySKU=new Map(catalog.map(item=>[item.sku,item]));
export function skuLabel(p:Item) {
  if(p.watts)return p.watts+'W USB-C';
  const kind=p.drive==='both'?'M.2 NVMe + SATA':p.drive==='sata25'?'2.5 英寸 SATA':p.drive==='sata'?'M.2 SATA':'M.2 NVMe';
  return p.drive?kind+(p.speed?' · '+p.speed+'Gbps':''):p.category;
}
