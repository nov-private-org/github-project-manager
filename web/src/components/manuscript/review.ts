// Ported from imraywang/wewrite@e957674, commands/humanness_score.py
// and sources.py. MIT, /assets/licenses/wewrite.txt. Attribution is not verification.
const BANNED_WORDS = [
    "首先", "其次", "再者", "最后", "总之", "综上所述", "总而言之",
    "此外", "另外", "与此同时", "不仅如此", "更重要的是", "在此基础上",
    "作为一个", "让我们", "值得注意的是", "需要指出的是", "不可否认",
    "毋庸置疑", "众所周知", "事实上", "显而易见", "可以说", "从某种意义上说",
    "非常重要", "至关重要", "不言而喻", "具有重要意义", "发挥着重要作用",
    "意义深远", "影响深远", "引发了广泛关注", "引起了热烈讨论",
    "总的来说", "综合来看", "由此可见", "不难发现", "通过以上分析",
    "正如我们所看到的",
]

const REAL_SOURCE_PATTERNS = [
    /[A-Z][a-z]+\s+[A-Z][a-z]+/g,
    /[\u4e00-\u9fff]{2,4}(?:表示|指出|认为|写道|提到|说过)/g,
    /(?:据|根据|来自)\s*[\u4e00-\u9fff]+(?:报告|数据|研究|调查)/g,
    /20[12]\d\s*年/g,
    /\d+(?:\.\d+)?%/g,
    /(?:亿|万)\s*(?:美元|元|人民币)/g,
]

export function styleWarnings(text:string){
  const found=BANNED_WORDS.filter(w=>text.includes(w));
  return found.slice(0,5);
}

function attribution(text:string){
  return REAL_SOURCE_PATTERNS.reduce((n,p)=>n+(text.match(p)?.length||0),0);
}

export type Source={url:string;name:string;date:string};
export type Entry={title:string;url:string;claim:string;status:'user_provided'|'unverified'};
export function sourceLedger(sources:Source[],material:string[]){
  const entries=new Map<string,Entry>();
  function addSource(url:string,title:string,claim:string,status:Entry['status']){
    if(status==='user_provided'&&!url)url='user-provided://material';
    if(status!=='user_provided'&&!/^https?:\/\//i.test(url))return;
    if(!title.trim()||!claim.trim())return;
    entries.set(url+'\n'+claim,{url,title:title.trim(),claim:claim.trim(),status});
  }
  for(const s of sources)addSource(s.url,s.name,s.name,'unverified');
  for(const text of material)addSource('','本期素材',text,'user_provided');
  return [...entries.values()];
}

const numbers=(s:string):string[]=>s.normalize('NFKC').match(/\d+(?:[.,]\d+)*(?:%|万|亿|元|天|次|人|倍|秒|分钟|小时)?/g)||[];
const direction=(s:string)=>Number(/上升|增加|上涨|提高|增长|提升/.test(s))-Number(/下降|降低|减少|下跌|缩短/.test(s));
const split=(s:string)=>Array.from(s.matchAll(/[^。！？!?\n]+[。！？!?]?/g));
export type Finding={start:number;sentence:string;reason:string;excerpt:string;personal?:boolean;hard:boolean};
export function inspect(text:string,ledger:Entry[]){
  const refs=ledger.filter(r=>r.status==='user_provided').flatMap(r=>split(r.claim).map(m=>m[0].trim()));
  const findings:Finding[]=[];
  for(const m of split(text)){
    const sentence=m[0].trim();
    if(!sentence)continue;
    // Numbered steps, keycaps and editing cues are not factual quantities.
    const content=sentence.replace(/\d\uFE0F?\u20E3/g,'')
      .replace(/【(?:字幕|镜头|画面|录屏|前)\s*\d+(?:秒)?[^】]*】/g,'')
      .replace(/^(?:步骤|第)\s*\d+\s*步?[：:、. ]/,'')
      .replace(/^0\d\s+(?=\S)/,'');
    const nums=[...new Set(numbers(content.replace(/https?:\/\/\S+/g,'').replace(/^\d+(?:[、)]|\.(?!\d))\s*/,'')))];
    const similar=refs.filter(r=>nums.some(n=>numbers(r).includes(n)));
    const opposite=similar.find(r=>direction(sentence)*direction(r)<0);
    const plain=sentence.replace(/[了的，。！？、\s]/g,'');
    const matches=refs.filter(r=>{
      const phrase=r.replace(/[了的，。！？、\s]/g,'');
      return phrase.length>=5&&plain.includes(phrase);
    });
    const excerpt=opposite||refs.find(r=>r.includes(sentence))||similar[0]||matches[0]||'';
    const gap=sentence.match(/待补充|待填写|(?:^|[：:【（[])待(?:核实|验证)|\bTODO\b|\{\{[^}]+\}\}/i);
    const authorship=/我(?:们)?(?:给|为|把|在)[^，。！？]{0,28}(?:加了|做了|写了|开发了|上线了|移除了|实现了|改了|修复了)/.test(sentence);
    const personal=/亲测|实测|我(?:们)?(?:拿|点|试着|跑了|回听|自己|以前|曾经|连续|用过|用了|测了|试过|试了|做了|发现|花了|移除了|改了|加了|测试|体验|亲自)|朋友说|用户反馈/.test(sentence);
    const missing=nums.filter(n=>!similar.some(r=>numbers(r).includes(n)));
    const reasons:string[]=[];
    if(gap)reasons.push('请补全「'+gap[0]+'」');
    if(opposite)reasons.push('同一数字的升降方向可能相反，请核对指标');
    if(authorship&&!refs.some(r=>r.includes(sentence)))reasons.push('请核实开发者身份，或改写为功能说明');
    else if(personal&&!refs.some(r=>r.includes(sentence)))reasons.push('请确认这是本人经历或有记录的反馈，否则改为客观描述');
    if(/零风险|永久有效|保证收益|绝对安全|永不失效|全网第一|保证涨粉|保证不限流|保证爆款/.test(sentence))reasons.push('请删除无法证明的承诺或说明条件');
    if(missing.length)reasons.push('素材未列出 '+missing.join('、')+'，请核对出处');
    else if(!opposite&&(nums.length||attribution(sentence)))reasons.push('核对原文、时间和统计口径');
    if(!reasons.length)continue;
    findings.push({start:m.index!+m[0].indexOf(sentence),sentence,reason:reasons.join('。'),excerpt,personal:authorship||personal,hard:!!gap});
  }
  return findings;
}
