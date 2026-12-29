import type {ReactNode} from 'react';
import {TaobaoOutlined,TikTokFilled} from '@ant-design/icons';
import type {Platform} from './marketplaces.ts';

export type Art='desktop'|'storage'|'graphics'|'charger'|'prices'|'parcel'|'ram'|'chip'|'hdd';

// Pexels category photos, not the specific SKU. Sources are listed in docs/万能购.md.
export function Photo({art}:{art:Art}){
  return <span className={'kc-photo kc-'+art} aria-hidden="true"/>;
}

const marks:Record<Platform,ReactNode>={
  淘宝:<TaobaoOutlined/>,京东:'JD',抖音:<TikTokFilled/>,拼多多:'拼','1688':'1688',得物:'得',闲鱼:'闲',转转:'转',
};
export function MarketMark({name}:{name:string}){
  return <span className="kc-mark" data-market={name} aria-hidden="true">
    {Object.hasOwn(marks,name)?marks[name as Platform]:name.slice(0,1)}
  </span>;
}

export function Scene({art,children,actions}:{art:Art;children:ReactNode;actions?:ReactNode}){
  return <div className={'kc-scene kc-'+art}>
    <div className="kc-scene-copy">{children}</div>
    <Photo art={art}/>
    {actions&&<div className="kc-scene-actions">{actions}</div>}
  </div>;
}
