import fs from 'node:fs';

// The file is an independently checked, pinned administrative hierarchy, not a
// list of tourist destinations. All ancestry comes from the actual parent code.
const raw=JSON.parse(fs.readFileSync(new URL('./travel-regions.json',import.meta.url),'utf8'));
const validCode=c=>typeof c==='string'&&/^\d{6}$/.test(c);
const levels=new Set(['province','city','district']);
if(typeof raw.version!=='string'||!Array.isArray(raw.nodes)||raw.nodes.length>4000||!raw.nodes.length)throw Error('行政区划数据格式不符');
const byCode=new Map();
for(const node of raw.nodes){
 if(!validCode(node.code)||typeof node.name!=='string'||!node.name.trim()||node.name.length>100||
    !levels.has(node.level)||byCode.has(node.code)||(node.parentCode!==null&&!validCode(node.parentCode)))throw Error('行政区划节点格式不符');
 byCode.set(node.code,node);
}
for(const node of raw.nodes){
 const parent=byCode.get(node.parentCode);
 if(node.level==='province'){if(node.parentCode!==null)throw Error('省级父节点不符');}
 else if(node.level==='city'){if(parent?.level!=='province')throw Error('市级父节点不符');}
 else if(!parent||!['province','city'].includes(parent.level))throw Error('县级父节点不符');
}
export const REGIONS=Object.freeze({...raw,nodes:raw.nodes.map(Object.freeze)});
const aliases=new Map();
const nameKey=name=>String(name||'').normalize('NFKC').replace(/\s/g,'');
function shortName(node){
 const n=nameKey(node.name);
 if(node.level==='province')return n.replace(/(?:特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|省|市)$/,'');
 // At city/district level only remove the literal administrative suffix; an
 // autonomous region's actual ethnonym is never silently shortened.
 return n.replace(node.level==='city'?/(?:市|地区|自治州|盟)$/:/(?:区|县|市|旗)$/,'');
}
for(const node of REGIONS.nodes){
 for(const alias of new Set([nameKey(node.name),shortName(node)])){
   if(alias.length>=2){if(!aliases.has(alias))aliases.set(alias,[]);aliases.get(alias).push(node);}
 }
}
const NONE=()=>({provinceCode:null,cityCode:null,districtCode:null});
function lineage(node){
 if(!node)return NONE();
 let province=null,city=null,district=null;
 if(node.level==='district'){district=node.code;node=byCode.get(node.parentCode);}
 if(node?.level==='city'){city=node.code;node=byCode.get(node.parentCode);}
 if(node?.level==='province')province=node.code;
 return {provinceCode:province,cityCode:city,districtCode:district};
}
function contains(ancestor,node){
 if(!ancestor)return true;
 while(node){if(node.code===ancestor.code)return true;node=byCode.get(node.parentCode);}
 return false;
}
function deeper(parent,node){return parent&&parent.code===node.code?false:contains(parent,node);}
function candidates(token,parent,level){
 const matched=(aliases.get(nameKey(token))||[]).filter(n=>(!level||n.level===level)&&deeper(parent,n));
 if(!matched.length)return [];
 // Exact official name wins over a shortened alias only within the requested
 // parent context. Ambiguous exact names remain ambiguous.
 const exact=matched.filter(n=>nameKey(n.name)===nameKey(token));
 return exact.length?exact:matched;
}
// Map only explicit region strings (not the attraction name, prose, or source
// title). In a hierarchical string the first component is a province/city;
// the last component is accepted only if it belongs under the known parent.
export function codesFromRegion(country,region){
 if(country!=='中国'||typeof region!=='string'||!region.trim())return NONE();
 if(/[\/、,，;；]/.test(region))return NONE(); // old multi-location observations remain unassigned
 const tokens=region.split(/[·・>＞|｜]/).map(x=>x.trim()).filter(Boolean);
 if(tokens[0]==='中国')tokens.shift();
 if(!tokens.length||tokens.length>3)return NONE();
 let parent=null;
 for(let i=0;i<tokens.length;i++){
   const token=tokens[i];let options;
   if(!parent&&tokens.length>1&&i===0){
     options=candidates(token,null,'province');
     if(!options.length)options=candidates(token,null,'city');
   }else if(parent?.level==='province'&&i===1){
     // The middle token of an explicit three-level path is a city. For a
     // two-token path additionally allow true province-direct districts.
     options=candidates(token,parent,'city');
     if(!options.length&&tokens.length===2)options=candidates(token,parent,'district').filter(n=>n.parentCode===parent.code);
   }else options=candidates(token,parent,null);
   if(options.length!==1)break;
   parent=options[0];
 }
 return lineage(parent);
}
export function codesFromExplicitRegion(country,provinceName,cityName,districtName){
 if(country!=='中国')return NONE();
 const provinces=candidates(provinceName,null,'province');
 if(provinces.length!==1)return NONE();
 const province=provinces[0];
 const cities=candidates(cityName,province,'city');
 if(cities.length!==1){
   // Unknown functional zone/cross-city grouping is not a real city; do not
   // guess its district. Direct province districts must be explicitly named.
   const municipality=['110000','120000','310000','500000'].includes(province.code)&&[nameKey(province.name),shortName(province)].includes(nameKey(cityName));
   const districts=!cityName||municipality?candidates(districtName,province,'district').filter(n=>n.parentCode===province.code):[];
   return lineage(districts.length===1?districts[0]:province);
 }
 const city=cities[0],districts=candidates(districtName,city,'district').filter(n=>n.parentCode===city.code);
 return lineage(districts.length===1?districts[0]:city);
}
export function projectTravelRegion(row){
 // Administrative ancestry comes from the dated administrative tree;
 // existence of a code does not constitute current opening/season evidence.
 const x=row.adminNames;
 return {...row,...(['fujian-official','beijing-official','guangdong-official','yunnan-official','hebei-official','gansu-official'].includes(row.sourceId)&&x?codesFromExplicitRegion(row.country,x.province,x.city,x.district):codesFromRegion(row.country,row.region))};
}
