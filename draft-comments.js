'use strict';
const {createHash}=require('node:crypto');
const {sensitive}=require('./draft-feedback');
const domains={
  'B站':['bilibili.com','b23.tv'],'公众号':['weixin.qq.com'],'小红书':['xiaohongshu.com','xhslink.com'],
  '抖音':['douyin.com'],'今日头条':['toutiao.com','toutiaoimg.com'],'百家号':['baidu.com'],
  YouTube:['youtube.com','youtu.be'],X:['x.com','twitter.com']
};
const rules=[
  ['商务',/商单|推广合作|商务|报价|赞助|sponsor|partnership/i,'谢谢邀请，方便说一下产品、合作形式和时间吗？','Thanks for reaching out. What product, format and timeline do you have in mind?'],
  ['问题反馈',/不行|不能|没反应|失败|报错|卡住|bug|crash|error|broken/i,'方便补充设备、版本和出错的步骤吗？请隐去账号信息。','Which device, version and step triggered this? Please omit personal details.'],
  ['产品咨询',/下载|入口|链接|多少钱|怎么用|收费|价格|安装|download|pricing|link/i,'你想在哪个设备上用？我先确认适用的版本。','Which device are you using? I can check which version fits.'],
  ['需求',/支持|能否|希望|建议|增加|能不能|feature|support|could you/i,'你最希望在哪一步用到这个功能？','Where in your workflow would this help most?'],
  ['交流',/.*/,'谢谢你分享自己的看法。','Thanks for sharing your perspective.']
];
function fail(message,status=400){throw Object.assign(Error(message),{status})}
function field(value,max){
  if(typeof value!=='string'||value.length>max||value.includes('\0')||sensitive(value))fail('检查字段长度及敏感信息');
  return value.trim();
}
function normalize(row){
  const platform=field(row?.platform,20),author=field(row.author,100),content=field(row.content,2000),link=field(row.link,800);
  if(!Object.hasOwn(domains,platform)||!author||!content)fail('请检查平台、作者和评论');
  let url;
  try{url=new URL(link)}catch{fail('请填写原帖或评论链接')}
  if(url.protocol!=='https:'||url.username||url.password||url.port||!domains[platform].some(d=>url.hostname===d||url.hostname.endsWith('.'+d)))fail('链接与平台不符');
  const rule=rules.find(([,re])=>re.test(content));
  const id=createHash('sha256').update(JSON.stringify([platform,author,url.href,content])).digest('hex');
  return {id,platform,author,link:url.href,content,category:rule[0],reply:rule[/[\u3400-\u9fff]/.test(content)?2:3]};
}
async function inbox(pool,body,params){
  if(body){
    if(body.action==='import'){
      if(!Array.isArray(body.rows)||!body.rows.length||body.rows.length>100)fail('每次导入 1 至 100 条');
      const rows=body.rows.map(normalize);
      const {rowCount}=await pool.query(`INSERT INTO draft_comments(id,platform,author,link,content,category,reply)
        SELECT id,platform,author,link,content,category,reply FROM jsonb_to_recordset($1::jsonb)
        AS r(id text,platform text,author text,link text,content text,category text,reply text)
        ON CONFLICT DO NOTHING`,[JSON.stringify(rows)]);
      return {added:rowCount,duplicates:rows.length-rowCount};
    }
    if(body.action!=='save'||typeof body.done!=='boolean'||typeof body.id!=='string'||!Number.isInteger(body.revision)||
       !rules.some(r=>r[0]===body.category))fail('请检查评论状态');
    const {rowCount}=await pool.query('UPDATE draft_comments SET reply=$1,done=$2,category=$3,revision=revision+1 WHERE id=$4 AND revision=$5',
      [field(body.reply,2000),body.done,body.category,body.id,body.revision]);
    if(!rowCount)fail('评论已更新，请刷新后重试',409);
    return {saved:true};
  }
  const args=['platform','category','state','q'].map(k=>field(params.get(k)||'',100));
  const offset=Number(params.get('offset'));
  if(!Number.isSafeInteger(offset)||offset<0||offset>10000000)fail('页码错误');
  const {rows}=await pool.query(`SELECT *,count(*) OVER()::int AS total FROM draft_comments
    WHERE ($1='' OR platform=$1) AND ($2='' OR category=$2)
    AND ($3='' OR done=($3='done')) AND ($4='' OR strpos(lower(author||' '||content||' '||link),lower($4))>0)
    ORDER BY done,created_at DESC,id LIMIT 30 OFFSET $5`,[...args,offset]);
  return {rows,total:rows[0]?.total||0};
}
module.exports={inbox,normalize};
