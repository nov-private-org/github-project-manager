// Curated independently verified Wikimedia photographs, not a remote metadata
// feed. Match only exact trusted Wikidata entities, never user-provided names.
export type TravelPhoto = Readonly<{
  qid: string; title: string; photographer: string; photographed: string;
  fileUrl: string; thumbnail: string; license: string; licenseUrl: string;
  width: number; height: number; note?: string;
}>;
export const travelPhotos: readonly TravelPhoto[] = [
  {qid:'Q502371',title:'West Lake, Hangzhou 2025.jpg（西湖三潭印月与雷峰塔）',photographer:'Takashishin',
    photographed:'2025-07-06',fileUrl:'https://commons.wikimedia.org/wiki/File:West_Lake,_Hangzhou_2025.jpg',
    thumbnail:'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/17/West_Lake%2C_Hangzhou_2025.jpg/960px-West_Lake%2C_Hangzhou_2025.jpg',
    license:'CC BY 4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',width:960,height:720},
  {qid:'Q36034',title:'Huangshan pic 4.jpg（黄山山景）',photographer:'Chi King',
    photographed:'2007-08-05',fileUrl:'https://commons.wikimedia.org/wiki/File:Huangshan_pic_4.jpg',
    thumbnail:'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1d/Huangshan_pic_4.jpg/960px-Huangshan_pic_4.jpg',
    license:'CC BY 2.0',licenseUrl:'https://creativecommons.org/licenses/by/2.0/',width:960,height:562},
  {qid:'Q4111',title:'Tiger Lake Jiuzhaigou.jpg（九寨沟虎海）',photographer:'Jean-Marie Hullot',
    photographed:'2015-04-28',fileUrl:'https://commons.wikimedia.org/wiki/File:Tiger_Lake_Jiuzhaigou.jpg',
    thumbnail:'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/86/Tiger_Lake_Jiuzhaigou.jpg/960px-Tiger_Lake_Jiuzhaigou.jpg',
    license:'CC BY 2.0',licenseUrl:'https://creativecommons.org/licenses/by/2.0/',width:960,height:640,
    note:'Commons 已核 CC BY 2.0，文件 EXIF 同时记载作者 CC BY 3.0。'},
];
export type PhotoMatch = {id:string;sourceId:string;sourceUrl:string;evidence:string;category:string;entityId?:string|null};
export function travelPhotoForRow(row:PhotoMatch):TravelPhoto|undefined {
  if(row.evidence!=='open-index' || row.sourceId!=='wikidata-cn' || !['scenery','nature','unknown'].includes(row.category))return undefined;
  return travelPhotos.find(p=>row.sourceUrl==='https://www.wikidata.org/wiki/'+p.qid &&
    ((row.id==='wd-'+p.qid && row.entityId===p.qid) ||
     (row.entityId==null && ['scenery','nature'].includes(row.category) && row.id==='wd-'+p.qid+'-'+row.category)));
}
