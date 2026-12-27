export type Project = {id:string; name:string; words:string[]; output:string; check:string}
export type Fields = {instruction:string; output:string; check:string}
export type Idea = {id:string; text:string; sample?:boolean; manual?:string; edits?:Partial<Fields>}
export type Data = {projects:Project[]; ideas:Idea[]}

export const defaults:Project[]=[
  {id:'p1',name:'产品体验',words:['onboarding','注册','搜索','导航','空状态'],output:'一份交互方案，附关键页面和状态说明',check:'按步骤走通主流程，覆盖正常、空白和失败三种状态。'},
  {id:'p2',name:'内容运营',words:['选题','周报','公众号','脚本','播客'],output:'一份可发布的内容初稿，含标题和正文',check:'标题与主题一致，事实附可核对来源，发布前完成校对。'},
  {id:'p3',name:'用户研究',words:['访谈','反馈','问卷','调研','可用性'],output:'一份研究记录，分列观察、证据和建议',check:'每条结论可追溯到匿名样本，标注未验证假设。'},
  {id:'p4',name:'工程效率',words:['构建','自动化','缓存','部署','CI'],output:'一份可运行的最小实现，附复现命令与测试结果',check:'在相同环境复测，记录改动前后结果和回退步骤。'}
]
export const samples=[
  '优化搜索结果的空状态提示','把访谈反馈整理成下期选题','给每周例会留十分钟自由讨论','为构建任务增加依赖缓存',
  '整理播客第三期的嘉宾提纲','回访上个月流失的用户，补充访谈','缩短新用户注册路径','公众号周报增加读者来信',
  '为导航改版设计可用性测试','CI 增加冒烟测试','记录每天的专注时长','问卷补充价格接受度',
  '重写 Onboarding 第一屏文案','制作三分钟产品演示脚本','部署失败时通知值班人','调研新手第一次使用的障碍',
  '搜索接口加入本地缓存','移动端底部导航支持单手操作','制定季度选题日历','整理客服反馈并按主题分组',
  '自动化检查失效链接','为播客听众准备问卷','买一块会议室白板','周五整理桌面文件'
].map((text,i)=>({text,id:'s'+i,sample:true}))

export const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().trim()
export function keywords(s:string){
  return [...new Set(s.split(/[,，、;；\n]/).map(normalize).filter(Boolean))]
}
function matches(text:string,word:string){
  const key=normalize(word)
  if(!key)return false
  if(!/^[a-z0-9]+$/.test(key))return text.includes(key)
  for(let i=text.indexOf(key);i>=0;i=text.indexOf(key,i+1)){
    if(!/[a-z0-9]/.test((text[i-1]||' ')+(text[i+key.length]||' ')))return true
  }
  return false
}
export function route(idea:Idea,projects:Project[]){
  const text=normalize(idea.text)
  const hits=projects.map(project=>({project,words:project.words.filter(w=>matches(text,w))})).filter(h=>h.words.length)
  const manual=projects.find(p=>p.id===idea.manual)
  const project=manual??(hits.length===1?hits[0].project:undefined)
  const status=project?'已归类':hits.length?'多义':'未归类'
  const fields:Fields={instruction:'请完成以下任务并记录实施步骤：'+idea.text,output:project?.output??'',check:project?.check??'',...idea.edits}
  return {idea,hits,project,status,fields,reason:hits.map(h=>h.project.name+'（'+h.words.join('、')+'）').join(' / ')||'没有命中关键词'}
}
export type Row=ReturnType<typeof route>
export function draft(r:Row){
  if(!r.project||!Object.values(r.fields).every(s=>s.trim()))return ''
  return ['项目：'+r.project.name,'指令：'+r.fields.instruction,'交付物：'+r.fields.output,'验收：'+r.fields.check].join('\n')
}
export function sensitive(text:string){
  return /(?:密码|密钥|令牌|口令|password|api[_ -]?key|token|secret)\s*[:=：]|-----BEGIN [^\n]*PRIVATE KEY|\bbearer\s+\S+|\b(?:sk-|ghp_|github_pat_)\w{8,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:^|\D)1[3-9]\d{9}(?!\d)|(?:^|\D)\d{17}[0-9x](?!\d)/i.test(text)
}
export function parse(raw:string,whole:boolean,existing:Idea[]){
  const seen=new Set(existing.map(i=>i.text.trim()))
  const lines:string[]=[]
  let skipped=0
  for(const part of whole?[raw]:raw.split(/\r\n?|\n/)){
    const s=part.trim()
    if(!s)continue
    if(seen.has(s))skipped++
    else {lines.push(s);seen.add(s)}
  }
  return {lines,skipped}
}
const escapeMd=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\\|`*_~\[\]!#()]/g,'\\$&').replace(/[\r\n]+/g,' / ')
export function rules(projects:Project[]){
  return ['## 路由规则','单项目命中自动归类，多项目交人工判断，零命中保留。人工指定优先。','','| 项目 | 任一关键词 | 交付物 | 验收 |','| --- | --- | --- | --- |',...projects.map(p=>'| '+[p.name,p.words.join('、'),p.output,p.check].map(escapeMd).join(' | ')+' |')].join('\n')
}
export function report(data:Data){
  const rows=data.ideas.map((i,index)=>({...route(i,data.projects),number:index+1}))
  const out=['# 灵感分组与任务草稿',rules(data.projects)]
  for(const status of ['已归类','未归类','多义']){
    const group=rows.filter(r=>r.status===status)
    out.push('## '+(status==='多义'?'不确定项（多义）':status)+' · '+group.length)
    group.forEach(r=>{
      const body=draft(r)
      out.push('### '+r.number+'. '+escapeMd(r.idea.text)+(r.idea.sample?' （示例）':''),
        (r.idea.manual?'人工指定 '+escapeMd(r.project!.name)+'，':'')+'匹配依据 · '+escapeMd(r.reason))
      if(r.project){
        if(!body)out.push('草稿缺项，待补全')
        const content=body||['项目：'+r.project.name,'指令：'+r.fields.instruction,'交付物：'+r.fields.output,'验收：'+r.fields.check].join('\n')
        out.push(content.split(/\r\n?|\n/).map(x=>'    '+x).join('\n'))
      }
    })
  }
  return out.join('\n\n')
}
export function valid(d:Data):boolean{
  const str=(v:unknown)=>typeof v==='string'&&!!v.trim()
  return Array.isArray(d.projects)&&Array.isArray(d.ideas)&&
    new Set(d.ideas.map(i=>i.id)).size===d.ideas.length&&new Set(d.projects.map(p=>p.id)).size===d.projects.length&&
    d.projects.every(p=>[p.id,p.name,p.output,p.check].every(str)&&Array.isArray(p.words)&&p.words.every(str))&&
    d.ideas.every(i=>str(i.id)&&str(i.text)&&(!i.manual||d.projects.some(p=>p.id===i.manual))&&
    (i.edits===undefined||typeof i.edits==='object'&&!Array.isArray(i.edits)&&Object.entries(i.edits).every(([k,v])=>['instruction','output','check'].includes(k)&&typeof v==='string')))
}
