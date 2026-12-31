export type RegionLevel='province'|'city'|'district';
export type RegionNode={code:string;name:string;parentCode:string|null;level:RegionLevel};
export type RegionCatalog={version:string;sourceUrl:string|null;observedAt:string|null;sourceAsOf?:string|null;license?:string|null;nodes:RegionNode[]};
export type RegionRow={country:string;category?:string;place?:string|null;provinceCode?:string|null;cityCode?:string|null;districtCode?:string|null};
export type RegionSelection={province:string;city:string;district:string};
export type RegionOption={value:string;label:string};
export const ALL_REGIONS:RegionSelection={province:'all',city:'all',district:'all'};
const ALL='all',OVERSEAS='overseas',UNKNOWN='unknown',DIRECT='direct';
const validCode=(code:unknown):code is string=>typeof code==='string'&&/^\d{6}$/.test(code);
type Path={province:string;city:string;district:string};
type Count={records:number;scenic:number};
const sorted=(nodes:RegionNode[])=>nodes.sort((a,b)=>a.code.localeCompare(b.code));
const isScenic=(row:RegionRow)=>!!row.place&&['attraction','nature','scenery'].includes(row.category||'');
const unknownCountry=(country:string)=>!country||/未知|未核|不明|unknown/i.test(country)||/中国|香港|澳门|澳門|台湾|台灣|Hong Kong|Macao|Macau|Taiwan/i.test(country);

export function buildRegionModel(catalog:RegionCatalog|undefined,rows:RegionRow[]){
  const byCode=new Map<string,RegionNode>(),children=new Map<string,RegionNode[]>();
  const input=Array.isArray(catalog?.nodes)?catalog.nodes:[];
  const occurrences=new Map<string,number>();
  for(const n of input)if(n&&validCode(n.code))occurrences.set(n.code,(occurrences.get(n.code)||0)+1);
  // Accept only actual, unique, connected administrative nodes. The UI never
  // makes a geographic assertion from region text or a guessed code prefix.
  for(const level of ['province','city','district'] as const){
    for(const n of input){
      if(!n||n.level!==level||!validCode(n.code)||typeof n.name!=='string'||!n.name.trim()||occurrences.get(n.code)!==1||byCode.has(n.code))continue;
      const parent=validCode(n.parentCode)?byCode.get(n.parentCode):undefined;
      if(level==='province'?n.parentCode!==null:!parent||(level==='city'?parent.level!=='province':parent.level==='district'))continue;
      byCode.set(n.code,n);
      if(parent){const list=children.get(parent.code)||[];list.push(n);children.set(parent.code,list);}
    }
  }
  const provinces=sorted([...byCode.values()].filter(n=>n.level==='province'));
  for(const list of children.values())sorted(list);
  const path=(r:RegionRow):Path=>{
    const p=byCode.get(r.provinceCode||'');
    if(r.country!=='中国')return {province:unknownCountry(r.country)?UNKNOWN:OVERSEAS,city:ALL,district:ALL};
    if(p?.level!=='province')return {province:UNKNOWN,city:ALL,district:ALL};
    const c=byCode.get(r.cityCode||''),d=byCode.get(r.districtCode||'');
    if(c?.level==='city'&&c.parentCode===p.code)return {province:p.code,city:c.code,district:d?.level==='district'&&d.parentCode===c.code?d.code:UNKNOWN};
    // Province-direct county/district is an actual catalog relationship, not
    // a fabricated prefecture. Unknown city is never silently filled in.
    if(!r.cityCode&&d?.level==='district'&&d.parentCode===p.code)return {province:p.code,city:DIRECT,district:d.code};
    return {province:p.code,city:UNKNOWN,district:UNKNOWN};
  };
  const counts=new Map<string,Count>();
  const bump=(key:string,r:RegionRow)=>{
    const x=counts.get(key)||{records:0,scenic:0};x.records++;if(isScenic(r))x.scenic++;counts.set(key,x);
  };
  for(const r of rows){
    const p=path(r);bump(ALL,r);bump(p.province,r);
    if(validCode(p.province)){bump(p.province+'/'+p.city,r);if(p.city!==UNKNOWN)bump(p.province+'/'+p.city+'/'+p.district,r);}
  }
  const count=(key:string)=>counts.get(key)||{records:0,scenic:0};
  const option=(value:string,name:string,key=value):RegionOption=>{
    const c=count(key);
    return {value,label:name+' · '+(c.records===0?'0条（待补）':c.records+'条资料 / '+c.scenic+'条景点线索')};
  };
  const provinceOptions=[option(ALL,'所有地区'),...provinces.map(n=>option(n.code,n.name)),option(OVERSEAS,'海外资料'),option(UNKNOWN,'行政区未核')];
  const normalize=(s:RegionSelection):RegionSelection=>{
    if(!provinceOptions.some(o=>o.value===s.province))return ALL_REGIONS;
    if(!validCode(s.province))return {province:s.province,city:ALL,district:ALL};
    const c=byCode.get(s.city);
    if(s.city===UNKNOWN)return {province:s.province,city:UNKNOWN,district:ALL};
    const direct=s.city===DIRECT&&(children.get(s.province)||[]).some(n=>n.level==='district');
    if(!direct&&(c?.level!=='city'||c.parentCode!==s.province))return {province:s.province,city:ALL,district:ALL};
    const d=byCode.get(s.district);
    const district=s.district===UNKNOWN&&!direct?UNKNOWN:(d?.level==='district'&&d.parentCode===(direct?s.province:s.city)?d.code:ALL);
    return {province:s.province,city:s.city,district};
  };
  const cityOptions=(p:string)=>{
    if(!validCode(p))return [{value:ALL,label:'请先选择省级地区'}];
    const list=children.get(p)||[];
    return [option(ALL,'所有市及下级',p),...list.filter(n=>n.level==='city').map(n=>option(n.code,n.name,p+'/'+n.code)),
      ...(list.some(n=>n.level==='district')?[option(DIRECT,'直属县区（无地级市）',p+'/'+DIRECT)]:[]),
      option(UNKNOWN,'下级行政区未核',p+'/'+UNKNOWN)];
  };
  const districtOptions=(p:string,c:string)=>{
    if(!validCode(p)||c===ALL||c===UNKNOWN)return [{value:ALL,label:c===UNKNOWN?'区县未核':'请先选择地级市或直属县区'}];
    const key=p+'/'+c, parent=c===DIRECT?p:c;
    return [option(ALL,'所有区县',key),...(children.get(parent)||[]).filter(n=>n.level==='district').map(n=>option(n.code,n.name,key+'/'+n.code)),
      ...(c===DIRECT?[]:[option(UNKNOWN,'区县未核',key+'/'+UNKNOWN)])];
  };
  const matches=(r:RegionRow,s:RegionSelection)=>{
    if(s.province===ALL)return true;
    const p=path(r);
    return p.province===s.province&&(s.city===ALL||p.city===s.city)&&(s.district===ALL||p.district===s.district);
  };
  const back=(s:RegionSelection):RegionSelection=>s.district!==ALL?{...s,district:ALL}:s.city!==ALL?{...s,city:ALL}:ALL_REGIONS;
  return {provinceOptions,cityOptions,districtOptions,normalize,matches,back,provinceCount:provinces.length,cityCount:[...byCode.values()].filter(n=>n.level==='city').length,districtCount:[...byCode.values()].filter(n=>n.level==='district').length,unexpandedProvinces:provinces.filter(n=>!children.get(n.code)?.length).map(n=>n.name),nodeCount:byCode.size};
}
