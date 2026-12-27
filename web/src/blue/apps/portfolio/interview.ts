import { emptyProject, type Project } from './model'
import { pipeline } from './samples'

export const backend:Project={
  ...emptyProject,sample:true,title:'订单服务 · 重试去重',period:'虚构 · 2026.04 — 05',role:'后端开发 · 订单写入模块',
  challenge:'虚构场景。调用方超时重试，旧版先查后写。并发回放日志显示，两次查询都返回空，随后创建了两笔订单。',
  work:'我负责写入逻辑与并发回归测试。组长负责表结构评审，运维负责发布。我把租户与请求键设为联合唯一约束，避免单机锁在多实例间失效。写入冲突后回滚，再查已提交的订单，内容一致就返回原订单号，否则拒绝。',
  metric:'18 → 0',result:'重复建单请求键数（虚构）',
  proof:'虚构压测。新旧版本分别在相同双实例环境回放同一批 1000 个请求键，每键并发提交 3 次。按最终已提交订单数大于 1 的键计数，另核对新版每键均有订单。仅模拟单轮，不能推断线上表现。待核问题：回滚后读库延迟如何处理？是否覆盖跨租户同键和不同载荷？',
  image:pipeline,caption:'虚构案例 · 图示、职责、时间及全部数值仅供练习'
}

export function outline(p:Project){
  const short=(s:string,n:number)=>s.trim().length>n?s.trim().slice(0,n)+'…':s.trim()||'待补充'
  const source=[p.title,p.challenge,p.work,p.proof,p.result,p.role].join(' ')
  const topics:[RegExp,string][]=[
    [/幂等|重试|去重/,'同一请求键的载荷改变时怎么识别？响应丢失后重试会返回什么？'],
    [/事务|回滚|唯一约束/,'两次写入并发冲突后，在哪个事务读取结果？读不到怎么办？'],
    [/缓存|Redis/i,'缓存失效时如何保护下游？更新后如何验证一致性？'],
    [/索引|SQL/i,'如何对比变更前后的执行计划？写入成本增加了多少？'],
    [/消息|队列/,'消费中途崩溃后，如何验证重放不会产生重复副作用？'],
    [/接口|API/i,'旧版调用方如何兼容？升级失败时如何回退？'],
    [/设计|交互|访谈/,'如何区分交互变化和用户结构变化的影响？埋点怎么校验？']
  ]
  const questions=topics.filter(([re])=>re.test(source)).sort(([a],[b])=>Number(b.test(p.title))-Number(a.test(p.title))).map(([,q])=>q).slice(0,2)
  if(!questions.length)questions.push('哪种输入最可能让这项改动失效？如何构造回归测试？')
  return [
    short(p.title,50),
    '角色与边界 · '+short(p.role,45),
    '问题与依据 · '+short(p.challenge,90),
    '我的取舍 · '+short(p.work,155),
    '结果与口径 · '+short([p.result,p.metric].filter(Boolean).join(' '),55)+'。'+short(p.proof,155),
    '技术追问',
    ...questions.map(q=>'• '+q),
    '• '+(p.result.trim()?'「'+short(p.result,24)+'」的分母、基线与失败样本如何确定？':'如何定义验收指标和对照组？')
  ].join('\n\n')
}
