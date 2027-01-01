import {useEffect,useState} from 'react';
import {Alert,App,Button,Empty,Input,Modal,Pagination,Select,Space,Spin,Tag} from 'antd';

type Row={id:string;author:string;platform:string;content:string;link:string;reply:string;category:string;revision:number;done:boolean};
const platforms=['B站','YouTube','公众号','小红书','X','抖音','今日头条','百家号'];
const categories=['商务','问题反馈','产品咨询','需求','交流'];
const opts=(values:string[])=>values.map(value=>({label:value,value}));
const empty={platform:'',category:'',state:'',q:'',offset:'0'};
async function request(query:string,data?:unknown,signal?:AbortSignal){
  const res=await fetch('/api/drafts/comments'+query,{signal,cache:'no-store',method:data?'POST':'GET',
    headers:{'x-repo-board':'1','Content-Type':'application/json'},body:JSON.stringify(data)});
  const json=await res.json();
  if(!res.ok)throw Error(json.error||'请求失败，请重试');
  return json;
}
export default function Comments(){
  const {message,modal}=App.useApp();
  const [open,show]=useState(new URLSearchParams(location.search).get('review')==='comments');
  const [filter,setFilter]=useState(empty);
  const [rows,setRows]=useState<Row[]>([]);
  const [total,count]=useState(0);
  const [error,warn]=useState(false);
  const [busy,loading]=useState(false);
  const [saving,save]=useState(false);
  const [version,refresh]=useState(0);
  const [edit,select]=useState<Row>();
  const [adding,add]=useState(false);
  const [platform,choose]=useState(platforms[0]);
  const [link,setLink]=useState('');
  const [text,write]=useState('');
  const [query,search]=useState('');
  useEffect(()=>{
    if(!open)return;
    const ctl=new AbortController();
    loading(true);warn(false);
    request('?'+new URLSearchParams(filter),undefined,ctl.signal).then(data=>{
      if(ctl.signal.aborted)return;
      if(!data.rows.length&&filter.offset!=='0'){setFilter({...filter,offset:'0'});return}
      setRows(data.rows);count(data.total);
    }).catch(()=>{if(!ctl.signal.aborted)warn(true)}).finally(()=>{if(!ctl.signal.aborted)loading(false)});
    return ()=>ctl.abort();
  },[open,filter,version]);
  function change(part:Partial<typeof empty>){setFilter({...filter,offset:'0',...part})}
  function discard(dirty:boolean,action:()=>void){
    if(saving)return;
    if(dirty)modal.confirm({title:'放弃未保存的内容？',okText:'放弃',cancelText:'继续编辑',onOk:action});
    else action();
  }
  async function submit(done?:boolean){
    save(true);
    try{
      if(adding){
        const entries=text.trim().startsWith('[')?JSON.parse(text):text.split(/\r?\n/).filter(s=>s.trim()).map(line=>{
          const [author,...parts]=line.trim().split(/\t|｜/);
          return {author,content:parts.join('｜'),platform,link};
        });
        const r=await request('',{action:'import',rows:entries});
        message.success('新增 '+r.added+' 条，跳过重复 '+r.duplicates+' 条');
        add(false);write('');setLink('');setFilter(empty);search('');
      }else if(edit){
        await request('',{action:'save',id:edit.id,revision:edit.revision,reply:edit.reply,category:edit.category,done});
        select(undefined);message.success('已保存，未发送回复');
      }
      refresh(v=>v+1);
    }catch(e){message.error(e instanceof SyntaxError?'请检查 JSON 数组格式':e instanceof Error?e.message:'未保存，请重试')}
    finally{save(false)}
  }
  return <><button className="bx-quick-btn" onClick={()=>show(true)}>统一评论中心</button>
    <Modal open={open} width={1000} footer={null} title="统一评论中心" onCancel={()=>show(false)}>
      <p>八个平台共用一个收件箱。当前仅显示导入的评论，未连接账号同步。回复建议来自本地规则，不会自动发送。</p>
      <Space wrap>
        <Select aria-label="平台" style={{width:125}} options={[{value:'',label:'全部平台'},...opts(platforms)]} value={filter.platform} onChange={platform=>change({platform})}/>
        <Select aria-label="分类" style={{width:120}} options={[{value:'',label:'全部分类'},...opts(categories)]} value={filter.category} onChange={category=>change({category})}/>
        <Select aria-label="处理状态" style={{width:120}} options={[{value:'',label:'全部状态'},{value:'pending',label:'待处理'},{value:'done',label:'已处理'}]} value={filter.state} onChange={state=>change({state})}/>
        <Input.Search allowClear maxLength={100} value={query} onChange={e=>search(e.target.value)} placeholder="作者、评论或原帖链接" onSearch={q=>change({q})}/>
        <Button onClick={()=>refresh(v=>v+1)}>刷新</Button><Button type="primary" onClick={()=>add(true)}>导入评论</Button>
      </Space>
      <Spin spinning={busy}><div className="comment-queue">
        {error?<Alert type="error" message="读取失败，请刷新重试"/>:!rows.length&&!busy?<Empty description={Object.values(filter).some(v=>v&&v!=='0')?'未找到匹配的评论':'暂无导入记录。未发布的稿件没有线上评论。'}/>:
        rows.map(row=><div key={row.id}>
          <div><Tag>{row.platform}</Tag><Tag color={row.done?'default':'cyan'}>{row.category}</Tag><b>{row.author}</b><p>{row.content}</p></div>
          <Space><a href={row.link} target="_blank" rel="noreferrer">原帖 ↗</a><Button onClick={()=>select(row)}>{row.done?'已处理':'处理评论'}</Button></Space>
        </div>)}
      </div></Spin>
      {!error&&<Pagination hideOnSinglePage showSizeChanger={false} current={Number(filter.offset)/30+1} total={total} pageSize={30} onChange={p=>change({offset:String((p-1)*30)})}/>}
    </Modal>
    <Modal open={adding} title="批量导入评论" okText="导入" cancelText="取消" confirmLoading={saving} onOk={()=>submit()}
      onCancel={()=>discard(!!text,()=>{add(false);write('');setLink('')})}>
      <Space direction="vertical" style={{width:'100%'}}>
        <Select style={{width:'100%'}} value={platform} options={opts(platforms)} onChange={choose}/>
        <Input placeholder="原帖 HTTPS 链接" value={link} onChange={e=>setLink(e.target.value)}/>
        <Input.TextArea rows={7} value={text} onChange={e=>write(e.target.value)} placeholder="作者｜评论内容　每行一条，也可从表格复制两列"/>
        <details><summary>跨平台 JSON 导入 · 每批最多 100 条</summary>粘贴数组，每项包含 platform、author、content、link，平台和链接取自每条记录。请去除私人信息和临时访问凭据。</details>
      </Space>
    </Modal>
    <Modal open={!!edit} title="处理评论" footer={null} onCancel={()=>discard(edit!==rows.find(r=>r.id===edit?.id),()=>select(undefined))}>
      {edit&&<Space direction="vertical" style={{width:'100%'}}>
        <b>{edit.platform} · {edit.author}</b><p style={{overflowWrap:'anywhere'}}>{edit.content}</p>
        <Select value={edit.category} options={opts(categories)} onChange={category=>select({...edit,category})}/>
        <strong>回复草稿</strong>
        <Input.TextArea rows={5} maxLength={2000} value={edit.reply} onChange={e=>select({...edit,reply:e.target.value})}/>
        <Space wrap>
          <Button type="primary" loading={saving} onClick={()=>submit(edit.done)}>保存草稿</Button>
          <Button onClick={async()=>{try{await navigator.clipboard.writeText(edit.reply);message.success('已复制，未发送')}catch{message.error('请手动复制草稿')}}}>复制回复</Button>
          <a href={edit.link} target="_blank" rel="noreferrer">查看原帖 ↗</a>
          <Button disabled={saving} onClick={()=>submit(!edit.done)}>{edit.done?'恢复待处理':'标为已处理'}</Button>
        </Space>
      </Space>}
    </Modal></>;
}
