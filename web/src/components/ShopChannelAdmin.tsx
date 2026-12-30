import {useCallback, useEffect, useState} from 'react';
import {Alert, Button, Card, Input, Popconfirm, Space, Switch, Tag, Typography} from 'antd';
import {ArrowLeftOutlined, CheckCircleFilled, ReloadOutlined, SafetyCertificateOutlined} from '@ant-design/icons';
import {req} from '../api';
import './shopChannelAdmin.css';

type FieldView={key:string;label:string;hint:string;secret:boolean;set:boolean;masked:string};
type ChannelView={
  id:string;name:string;light:'green'|'yellow';level:string;label:string;scope:string;
  applyLinks:{label:string;url:string}[];steps:string[];note:string;fields:FieldView[];
  status:string;kind:string;enabled:boolean;missing:string[];
};
type ChannelsResp={channels:ChannelView[]};
type TestSample={title:string;priceText:string;url:string;checks:string[]};
type TestResult={ok:boolean;status:string;message:string;ms?:number;received?:number;matched?:number;detail?:string;samples?:TestSample[]};
type Notice={type:'success'|'error';text:string};

const channelOrder=['jd','pdd','tb','ali'];
const statusTag=(c:ChannelView)=>{
  if(c.kind==='partner')return <Tag color="purple">合作方网关模式</Tag>;
  if(c.status==='ready')return <Tag color="green">已启用，待实测连通</Tag>;
  if(c.status==='blocked')return <Tag color="orange">凭据已填齐，尚未启用</Tag>;
  if(c.status==='missing'){
    const saved=c.fields.filter(f=>f.set).length;
    return <Tag>待填凭据（已填 {saved}/{c.fields.length}）</Tag>;
  }
  return <Tag color="red">配置状态异常：{c.status}</Tag>;
};

export default function ShopChannelAdmin(){
  const [channels,setChannels]=useState<ChannelView[]>([]);
  const [loadError,setLoadError]=useState('');
  const [drafts,setDrafts]=useState<Record<string,Record<string,string>>>({});
  const [enabledMap,setEnabledMap]=useState<Record<string,boolean>>({});
  const [saving,setSaving]=useState<Record<string,boolean>>({});
  const [testing,setTesting]=useState<Record<string,boolean>>({});
  const [queries,setQueries]=useState<Record<string,string>>({});
  const [results,setResults]=useState<Record<string,TestResult>>({});
  const [notices,setNotices]=useState<Record<string,Notice>>({});
  const [supplyBusy,setSupplyBusy]=useState(false);
  const [supplyResult,setSupplyResult]=useState<{type:'success'|'warning'|'error';text:string}|null>(null);

  const applyList=useCallback((list:ChannelView[],syncToggles=false)=>{
    const ordered=channelOrder.map(id=>list.find(c=>c.id===id)).filter((c):c is ChannelView=>!!c);
    setChannels(ordered);
    if(syncToggles){
      const next:Record<string,boolean>={};
      for(const c of ordered)next[c.id]=c.enabled;
      setEnabledMap(next);
    }
  },[]);

  const load=useCallback(async()=>{
    setLoadError('');
    try{
      const data=await req<ChannelsResp>('/api/admin/shop-channels');
      if(!Array.isArray(data.channels))throw new Error('返回格式异常');
      applyList(data.channels,true);
    }catch(e){
      setLoadError(e instanceof Error?e.message:'读取配置失败');
    }
  },[applyList]);

  useEffect(()=>{void load()},[load]);

  const setDraft=(id:string,key:string,value:string)=>{
    setDrafts(prev=>({...prev,[id]:{...(prev[id]||{}),[key]:value}}));
  };
  const clearKey=(key:string)=>setResults(prev=>{const next={...prev};delete next[key];return next});
  const clearNotice=(key:string)=>setNotices(prev=>{const next={...prev};delete next[key];return next});

  async function save(c:ChannelView){
    if(saving[c.id])return;
    setSaving(prev=>({...prev,[c.id]:true}));
    clearNotice(c.id);
    try{
      const fields:Record<string,string>={};
      for(const f of c.fields){
        const v=(drafts[c.id]?.[f.key]||'').trim();
        if(v)fields[f.key]=v;
      }
      const data=await req<{ok:boolean;channels:ChannelView[]}>('/api/admin/shop-channels',{method:'POST',body:{platform:c.id,fields,enabled:enabledMap[c.id]??false}});
      applyList(data.channels,false);
      setDrafts(prev=>({...prev,[c.id]:{}})); // 成功后清空密码输入框，失败时保留用户已输入内容
      clearKey(c.id);
      setNotices(prev=>({...prev,[c.id]:{type:'success',text:'已保存到服务器 ~/.repo-board/shop-search.json（权限 0600），无需重启即可在下次搜索生效。'}}));
    }catch(e){
      setNotices(prev=>({...prev,[c.id]:{type:'error',text:'保存失败（已保留你刚输入的内容）：'+(e instanceof Error?e.message:'未知错误')}}));
    }finally{
      setSaving(prev=>({...prev,[c.id]:false}));
    }
  }

  async function clearSaved(c:ChannelView){
    if(saving[c.id])return;
    setSaving(prev=>({...prev,[c.id]:true}));
    try{
      const data=await req<{ok:boolean;channels:ChannelView[]}>('/api/admin/shop-channels',{method:'POST',
        body:{platform:c.id,fields:{},clear:c.fields.map(f=>f.key),enabled:false}});
      applyList(data.channels,false);
      setDrafts(prev=>({...prev,[c.id]:{}}));
      setEnabledMap(prev=>({...prev,[c.id]:false}));
      clearKey(c.id);
      setNotices(prev=>({...prev,[c.id]:{type:'success',text:'已清除该渠道的已存凭据并停用。'}}));
    }catch(e){
      setNotices(prev=>({...prev,[c.id]:{type:'error',text:'清除失败：'+(e instanceof Error?e.message:'未知错误')}}));
    }finally{
      setSaving(prev=>({...prev,[c.id]:false}));
    }
  }

  async function runTest(c:ChannelView){
    if(testing[c.id])return;
    setTesting(prev=>({...prev,[c.id]:true}));
    try{
      const data=await req<TestResult>('/api/admin/shop-channels',{method:'POST',
        body:{action:'test',platform:c.id,query:(queries[c.id]||'').trim()||'绿联硬盘盒'}});
      setResults(prev=>({...prev,[c.id]:data}));
    }catch(e){
      setResults(prev=>({...prev,[c.id]:{ok:false,status:'error',message:e instanceof Error?e.message:'测试请求失败'}}));
    }finally{
      setTesting(prev=>({...prev,[c.id]:false}));
    }
  }

  async function testFixedSupply(){
    if(supplyBusy)return;
    setSupplyBusy(true);setSupplyResult(null);
    const start=Date.now();
    try{
      const data=await req<{rows?:unknown[];missing?:string[];elapsedMs?:number;categoryAt?:number|null}>('/api/shop/supply');
      const count=Array.isArray(data.rows)?data.rows.length:0,missing=Array.isArray(data.missing)?data.missing.length:0;
      setSupplyResult(count>0
        ?{type:'success',text:`1688 固定品类与商品详情读取成功：合并核对后 ${count} 条商品线索，缺页 ${missing} 个，耗时 ${data.elapsedMs??Date.now()-start} ms。`}
        :{type:'warning',text:`本次未读到可用固定页商品（缺页 ${missing} 个，耗时 ${data.elapsedMs??Date.now()-start} ms）。平台可能对机房 IP 触发了滑块或限流，稍后再试。`});
    }catch(e){
      setSupplyResult({type:'error',text:'测试读取失败：'+(e instanceof Error?e.message:'未知错误')});
    }finally{setSupplyBusy(false)}
  }

  const notice=(c:ChannelView)=>{
    const n=notices[c.id];
    return n?<Alert style={{marginBottom:12}} type={n.type} showIcon title={n.text}/>:null;
  };

  return <div className="sc-admin">
    <div className="sc-topbar">
      <a href="/" className="sc-back"><ArrowLeftOutlined/> 返回工作台</a>
      <a href="/?view=shop" className="sc-back">去万能购看看</a>
    </div>
    <header className="sc-header">
      <div>
        <Typography.Title level={3} style={{marginBottom:4}}>万能购 · 官方接口渠道管理</Typography.Title>
        <p className="sc-subtitle">只做已选定的 5 个渠道。四个官方联盟 API 调用本身 <b>¥0</b>；Key 只保存在服务器 <code>~/.repo-board/shop-search.json</code>（0600），不写入仓库、不在页面回显明文。</p>
      </div>
      <Button icon={<ReloadOutlined/>} onClick={()=>void load()}>刷新状态</Button>
    </header>

    <Alert type="info" showIcon style={{marginBottom:16}}
      title="使用顺序：按卡片里的步骤去官方平台免费申请 → 把字段填进下方（密文框留空表示不修改）→ 打开「启用」开关并保存 → 点「测试连通」。"/>

    {loadError&&<Alert type="error" showIcon style={{marginBottom:16}} title="无法读取渠道配置" description={loadError}/>}
    {!loadError&&!channels.length&&<Card loading style={{marginBottom:16}}/>}

    <Card className="sc-card" styles={{body:{padding:'18px 20px'}}}>
      <div className="sc-card-head">
        <div>
          <Space size={8} wrap>
            <span className="sc-dot sc-dot-green" aria-hidden="true">🟢</span>
            <Typography.Title level={5} style={{margin:0}}>1688 固定品类免登录读价</Typography.Title>
            <Tag color="green">免 Key · 已内置</Tag>
          </Space>
        </div>
      </div>
      <p className="sc-scope">直接读取固定的 1688 硬盘盒分类页、3 个商品详情页和 2 个西域商品页，核对一件起订线索。不需要任何 Key，不消耗 Exa 额度；但它只覆盖预设硬盘盒品类，不能任意关键词搜全站。</p>
      <Space wrap>
        <Button type="primary" loading={supplyBusy} onClick={()=>void testFixedSupply()}>{supplyBusy?'正在读取固定页…':'测试读取当前固定页'}</Button>
        <a href="/m?tab=shop&amp;example=nvme" target="_blank" rel="noreferrer">打开万能购固定品比价页 ↗</a>
      </Space>
      {supplyResult&&<div style={{marginTop:12}}><Alert type={supplyResult.type} showIcon title={supplyResult.text}/></div>}
    </Card>

    {channels.map(c=><Card key={c.id} className="sc-card" styles={{body:{padding:'18px 20px'}}}>
      <div className="sc-card-head">
        <Space size={8} wrap>
          <span aria-hidden="true">{c.light==='green'?'🟢':'🟡'}</span>
          <Typography.Title level={5} style={{margin:0}}>{c.name}</Typography.Title>
          <Tag>申请难度：{c.level}</Tag>
          {statusTag(c)}
        </Space>
        <div className="sc-switch-wrap">
          <Switch id={`enabled-${c.id}`} checked={!!enabledMap[c.id]} onChange={v=>setEnabledMap(prev=>({...prev,[c.id]:v}))}/>
          <label htmlFor={`enabled-${c.id}`}>启用此渠道</label>
        </div>
      </div>

      <p className="sc-scope">{c.scope}</p>
      {c.kind==='partner'&&<Alert type="warning" showIcon style={{marginBottom:12}}
        title="检测到该渠道设置了合作方网关（PARTNER_URL）" description="合作方网关模式优先于官方直连，下面填写的官方凭据不会生效，需先清除对应 PARTNER_URL 环境变量或配置。"/>}

      <details className="sc-apply">
        <summary>怎么免费申请（含官方入口和 {c.fields.map(f=>f.label.split('（')[0]).join('、')} 获取步骤）</summary>
        <div className="sc-apply-body">
          <Space wrap size={12} style={{marginBottom:10}}>
            {c.applyLinks.map(l=><a key={l.url} href={l.url} target="_blank" rel="noreferrer">{l.label} ↗</a>)}
          </Space>
          <ol className="sc-steps">
            {c.steps.map((s,i)=><li key={i}>{s}</li>)}
          </ol>
          <p className="sc-note">说明：{c.note}</p>
        </div>
      </details>

      <div className="sc-fields">
        {c.fields.map(f=>{
          const id=`${c.id}-${f.key}`;
          return <div className="sc-field" key={f.key}>
            <label className="sc-label" htmlFor={id}>
              {f.label}
              {f.set?<span className="sc-saved"><CheckCircleFilled/> {f.masked}</span>:<span className="sc-missing">未填写</span>}
            </label>
            <Input
              id={id}
              type={f.secret?'password':'text'}
              autoComplete="off"
              spellCheck={false}
              placeholder={f.set?'已保存；要更换就输入新值，留空则保持不变':f.hint}
              value={drafts[c.id]?.[f.key]||''}
              onChange={e=>setDraft(c.id,f.key,e.target.value)}
            />
            <div className="sc-hint">{f.hint}</div>
          </div>;
        })}
      </div>

      {notice(c)}
      <Space wrap style={{marginBottom:14}}>
        <Button type="primary" loading={!!saving[c.id]} onClick={()=>void save(c)}>保存配置</Button>
        <Popconfirm title="清除该渠道已保存的 Key 并停用？" okText="清除" cancelText="取消" onConfirm={()=>void clearSaved(c)}>
          <Button danger disabled={!c.fields.some(f=>f.set)&&!enabledMap[c.id]} loading={!!saving[c.id]}>清除已存凭据</Button>
        </Popconfirm>
      </Space>

      <div className="sc-test-row">
        <div className="sc-test-input">
          <label className="sc-label" htmlFor={`query-${c.id}`}>测试搜索词（只调用本平台官方 API，不调用 Exa / 网页搜索）</label>
          <Input id={`query-${c.id}`} value={queries[c.id]??'绿联硬盘盒'} maxLength={60}
            onChange={e=>setQueries(prev=>({...prev,[c.id]:e.target.value}))} placeholder="绿联硬盘盒"/>
        </div>
        <Button loading={!!testing[c.id]} onClick={()=>void runTest(c)}>{testing[c.id]?'正在请求官方接口…':'测试连通'}</Button>
      </div>

      {results[c.id]&&<div className="sc-test-result">
        <Alert
          type={results[c.id]!.ok?'success':results[c.id]!.status==='limited'?'warning':'error'}
          showIcon
          title={results[c.id]!.message}
          description={results[c.id]!.ok
            ?<div>
              <div>接口返回 {results[c.id]!.received} 条原始记录 · 严格过滤后保留 {results[c.id]!.matched} 条候选 · 耗时 {results[c.id]!.ms} ms</div>
              {!!results[c.id]!.samples?.length&&<ul className="sc-samples">
                {results[c.id]!.samples!.map((s,i)=><li key={i}>
                  {s.url?<a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>:<span>{s.title}</span>}
                  {' · '}<b>{s.priceText}</b>
                  {!!s.checks.length&&<small>（{s.checks.join('、')}）</small>}
                </li>)}
              </ul>}
              {results[c.id]!.ok&&results[c.id]!.matched===0&&<div>接口本身返回了记录但未通过商品标题/域名过滤：可在上方测试框换一个更精确的词（如「NVMe 硬盘盒 10Gbps」）再试。</div>}
            </div>
            :results[c.id]!.detail?<div>平台原始提示（已脱敏）：<code>{results[c.id]!.detail}</code></div>:undefined}
        />
      </div>}
    </Card>)}

    <p className="sc-foot"><SafetyCertificateOutlined/> 安全说明：页面不回显任何已保存密钥；保存与测试接口要求工作台管理员会话、同源请求头且拒绝外部 Bearer Token。官方 API 返回的价格为线索标价，不计入已核实到手最低价。</p>
  </div>;
}
