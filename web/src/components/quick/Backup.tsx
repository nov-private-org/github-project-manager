import {useState} from 'react';
import {Button,Modal} from 'antd';
import {DownloadOutlined} from '@ant-design/icons';
import {download,parseBackup,problem,read,readLocal} from './model';

function pending(current?:string) {
  const prefix='gpm:quick:pending:v1:'+(current?current+':':'');
  try {
    for(let i=0;i<localStorage.length;i++)if(localStorage.key(i)?.startsWith(prefix))return true;
  }catch{ /* A saved copy can still be downloaded in private browsing. */ }
  return false;
}
export default function Backup({current}:{current?:string}) {
  const [open,toggle]=useState(false),[busy,wait]=useState(false),[note,warn]=useState('');
  async function save(id?:string) {
    wait(true);warn('');
    try {
      if(pending(id))throw Error('还有修改未同步。请先等到页面显示已保存，或处理需要合并的内容。');
      const item=await read<{items:unknown[]}>('?export=1'+(id?'&id='+encodeURIComponent(id):''));
      const data=JSON.stringify({items:item.items,idea:readLocal('gpm:quick:new:v1:')||''});
      parseBackup(data);
      if(pending(id))throw Error('稿件刚刚有修改，请在保存后重新导出。');
      const date=new Date().toISOString().slice(0,10);
      const file=new File([data],'GPM-'+(id?id.slice(0,6):'全部')+'-'+date+'.json',{type:'application/json'});
      if(file.size>8_000_000) throw Error('备份超过 8 MB，请分篇导出。');
      download(file);toggle(false);
    }catch(e){warn(problem(e));}finally{wait(false);}
  }
  return <>
    <Button type="text" icon={<DownloadOutlined aria-hidden="true"/>} onClick={()=>{warn('');toggle(true);}}>导出</Button>
    <Modal title="导出 GPM 备份" open={open} footer={null} onCancel={()=>{if(!busy)toggle(false);}}>
      <div className="qw-import">
        <p>导出五个平台的原稿、原稿编辑和封面设置。可用「导入旧稿」恢复。</p>
        <p>生成版本、发布记录和素材不包含在内。照片和视频可在素材区下载。</p>
        <div className="qw-row">
          {current&&<Button disabled={busy} onClick={()=>void save(current)}>导出当前稿件</Button>}
          <Button type="primary" loading={busy} onClick={()=>void save()}>导出全部稿件</Button>
        </div>
        {note&&<p role="alert">{note}</p>}
      </div>
    </Modal>
  </>;
}
