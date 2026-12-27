import rows from './labels.json';
import {
  AudioLines, BriefcaseBusiness, ChartColumnIncreasing, ContactRound, FileText, GalleryVerticalEnd, HandCoins, HeartHandshake,
  Images, Inbox, Layers, LockKeyhole, MicVocal, MonitorPlay, Presentation, Radar, Radio, ShieldCheck,
  ShoppingCart, TrendingUp, Wallet, BookOpen, Rocket, PanelsTopLeft
} from '../icons';
import board from '../docs/board.json';

export const tabs=['全部','求职','创作','学习','效率','经营'];
const icons=[Radar,ContactRound,ChartColumnIncreasing,AudioLines,ShoppingCart,Presentation,Layers,LockKeyhole,MicVocal,PanelsTopLeft,
  FileText,ShieldCheck,Images,Inbox,HandCoins,HeartHandshake,TrendingUp,Wallet,GalleryVerticalEnd,Radio];
const palette=['#1973ff','#7955f4','#f68a22','#10b873','#f34d80','#1973ff','#7955f4','#00aa97','#f6b112','#226aff',
  '#047eaa','#7a61eb','#ef547a','#1a78ee','#16976b','#ef5b73','#1477ec','#088f7c','#7a55eb','#f47528'];
export const tools=board.map((b,i)=>({...b,idx:i+1,icon:icons[i],color:palette[i],name:rows[i][0],tab:rows[i][1],description:rows[i][2],scene:rows[i][3]}));
export const workflows=[
 {id:'jobs',label:'求职服务',icon:BriefcaseBusiness,offer:'从岗位缺口到面试演练',buyer:'求职者或就业服务机构',lead:'请一位做招聘的朋友挑一条公开岗位，现场演示如何用真实经历回应要求。',result:'一份定向简历、一页作品证据和一次面试复盘',stop:'如果仍需逐份手改，或对方只想要免费模板，先停在材料自助整理。',steps:[
  ['jobs','导入公开职位，合并猎头重复发布，圈出关键缺口。'],['resume','保留真实经历，为目标岗位调整顺序。'],['portfolio','补充能当场演示的项目证据，避免暴露内部资料。'],['speech','同一个问题讲两遍，比较表达变化。'],['choice','拿到实际邀约后再比较收入、时间和风险。']
 ]},
 {id:'creators',label:'创作者增长',icon:MonitorPlay,offer:'从热门选题到有效咨询',buyer:'有稳定发布记录的内容团队或独立讲师',lead:'用公开作品做一份前五对照，请创作者指出下一条最想尝试的内容。',result:'一个可拍选题、一段提词稿和一张可核算的推广复盘',stop:'没有渠道标记或真实咨询记录时，只能比较互动，暂停投放决策。',steps:[
  ['compare','分开看播放和点赞排名，挑一个能解释的差异。'],['vote','收集观众的选择、预算与购买意向。'],['prompt','根据反馈录制提词稿，保留一条不投放的对照。'],['live','记录直播峰值与有效互动，检查重复参与。'],['campaign','按来源核对咨询和实际花费。']
 ]},
 {id:'learning',label:'学习表达',icon:BookOpen,offer:'从访谈到可以复习的练习题',buyer:'有自有材料的讲师、培训机构或备考小组',lead:'选一段获授权讲义，现场对比整理用时、校对错误和原文回查。',result:'一份脱敏纪要、一组可追溯卡片、一段练习录音',stop:'若校对耗时不降，或无人主动导入第二份讲义，暂缓扩大范围。',steps:[
  ['transcript','导入本地录音与字幕，校对关键片段。'],['privacy','删除不应出现在复习材料中的个人信息。'],['minutes','提取观点，逐项核对数字、日期和上下文。'],['flashcards','生成并校对卡片，记录二次复习。'],['speech','不看答案复述一次，再回听调整。']
 ]},
 {id:'business',label:'创业决策',icon:Rocket,offer:'把一个机会算成能交付的试单',buyer:'有具体重复工作、能决定预算的业务负责人',lead:'先问最近一次为解决这件事付了多少钱、花了多久，再用匿名样本演示。',result:'一项可验收任务、一份报价依据和一个退出条件',stop:'实际购买人、验收标准或可用数据不明确时，不承诺开发工期。',steps:[
  ['inbox','把需求拆成项目、指令、交付和验收四项。'],['budget','给验证设时间、调用与重试上限。'],['breakeven','把沟通、获客、退款、售后都计入。'],['valuation','检验销售扩张的极限以及最大渠道中断的影响。'],['choice','比较机会成本和能承受的最长投入时间。']
 ]}
];
