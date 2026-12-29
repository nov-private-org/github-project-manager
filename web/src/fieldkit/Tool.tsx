import {lazy, Suspense, useState} from 'react';
import {Button, Modal, Spin} from 'antd';
import './tools.css';

const tools = {
  safety: lazy(()=>import('./safety')),
  jobs: lazy(()=>import('./jobs')),
  reply: lazy(()=>import('./reply')),
  sponsor: lazy(()=>import('./sponsor')),
  timezones: lazy(()=>import('./timezones')),
  live: lazy(()=>import('./live')),
  privacy: lazy(()=>import('./privacy')),
  curricula: lazy(()=>import('./curricula')),
  noise: lazy(()=>import('./noise')),
};
export default function Tool({name,children}:{name:keyof typeof tools;children:string}) {
  const [open,setOpen]=useState(false);
  const Content=tools[name];
  return <>
    <Button type="text" aria-haspopup="dialog" onClick={()=>setOpen(true)}>{children}</Button>
    <Modal title={children} open={open} onCancel={()=>setOpen(false)} footer={null} width={920}
      mask={{closable:false}} styles={{body:{maxHeight:'74dvh',overflow:'auto'}}}>
      <div className="gpm-fieldkit">
        <Suspense fallback={<Spin tip="加载中…"><div style={{height:96}}/></Spin>}>
          <Content/>
        </Suspense>
      </div>
    </Modal>
  </>;
}
