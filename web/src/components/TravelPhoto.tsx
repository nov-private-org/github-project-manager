import {useState} from 'react';
import {travelPhotoForRow, type PhotoMatch, type TravelPhoto as Photo} from './travelPhotoCatalog';

function PhotoFigure({photo}:{photo:Photo}){
 const [failed,setFailed]=useState(false);
 return <figure className="travel-photo">
   <div className="travel-photo-frame">
     {failed?<div className="travel-photo-empty" role="img" aria-label="历史照片暂不可用">历史照片暂不可用</div>:
       <img src={photo.thumbnail} alt={photo.title} width={photo.width} height={photo.height}
         loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>}
   </div>
   <figcaption><span>历史景观示例 · 摄于 {photo.photographed} · 非实时，不作季节/开放依据</span><br/>
     <a href={photo.fileUrl} target="_blank" rel="noopener noreferrer">{photo.title}</a>
     {' · 摄影：'+photo.photographer+' · '}
     <a href={photo.licenseUrl} target="_blank" rel="noopener noreferrer">{photo.license}</a>
     {' · 原图的缩略图（未裁切）'}
     {photo.note&&<><br/>{photo.note}</>}
   </figcaption>
 </figure>;
}
export default function TravelPhoto({row}:{row:PhotoMatch}){
 const photo=travelPhotoForRow(row);
 return photo?<PhotoFigure key={photo.qid} photo={photo}/>:null;
}
