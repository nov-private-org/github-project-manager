import {Select} from 'antd';
import {useState,useSyncExternalStore} from 'react';
import {partNames} from './timing.ts';
import {productLabel,type Line} from './evidence.ts';

function listen(resize:()=>void){
  const viewport=window.visualViewport||window;
  viewport.addEventListener('resize',resize);
  return ()=>viewport.removeEventListener('resize',resize);
}
const visibleHeight=()=>window.visualViewport?.height??window.innerHeight;

export function ProductPicker({choices,selected,onChange,build=false,total}:{
  choices:Line[];selected:Line[];onChange:(keys:string[])=>void;build?:boolean;total?:string;
}){
  const [search,setSearch]=useState('');
  const height=useSyncExternalStore(listen,visibleHeight);
  // Leave room for the input and the subtotal even when the on-screen keyboard is open.
  const maxHeight=Math.max(100,Math.floor(height/2)-84);
  const option=(line:Line)=>({value:line.key,label:build?line.name+' · '+line.title:productLabel(line)});
  const options=build||choices.every(l=>l.group==='offer')?choices.map(option):
    Object.entries(partNames).map(([group,label])=>({label,options:choices.filter(line=>line.group===group).map(option)}))
      .filter(group=>group.options.length);
  const all=build&&selected.length===choices.length;
  const names=selected.map(line=>build?line.name:productLabel(line));
  const label=all?'整套主机 · '+selected.length+' 件':selected.length===1?option(selected[0]).label:
    build&&selected.length>2?'已选 '+selected.length+' 件配件':
    '已选 '+selected.length+' 件 · '+names.join('、');
  return <div className="buy-picker kc-product-picker">
    <span>查看商品<small>可多选</small></span>
    <Select<string[]> aria-label="查看商品" mode="multiple" value={selected.map(line=>line.key)} onChange={onChange}
      options={options} virtual={!build&&choices.length>30}
      showSearch={build?false:{optionFilterProp:'label',onSearch:setSearch}}
      onOpenChange={open=>{if(!open)setSearch('')}}
      popupRender={menu=><>
        <div className="kc-pick-actions" onMouseDown={e=>e.preventDefault()}>
          <span>已选 {selected.length} 件{total&&<b> · {total}</b>}</span>
          {build&&!all&&<button type="button" onClick={()=>onChange(choices.map(v=>v.key))}>全选</button>}
          <button type="button" disabled={!selected.length} onClick={()=>onChange([])}>清空</button>
        </div>
        {menu}
      </>}
      classNames={{popup:{root:'kc-product-options'}}} listHeight={Math.min(build?328:300,maxHeight)}
      maxTagCount={0} maxTagPlaceholder={search?'':<span title={names.join('、')}>{label}</span>}
      placeholder="多选商品，查看合计" notFoundContent="没有匹配的型号"/>
  </div>;
}
