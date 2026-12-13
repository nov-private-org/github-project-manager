export const lanes = [
  {id:'finance',name:'八仙',time:'20:30–21:00',minutes:30,snapshot:'首周执行 · AI与八仙',steps:[
    ['选一条有原文的消息，审完两版稿','用「每晚核对一条公告的复盘者」这个口吻。5 分钟选题，15 分钟核对原文，10 分钟改稿。雪球讲影响和依据，淘股吧讲下一步看什么。证据不足就留稿，不编战绩。'],
  ]},
  {id:'video',name:'视频转文字',time:'21:00–22:00',minutes:60,snapshot:'SOP·video-transcriber首发',steps:[
    ['让新用户一眼看懂怎么拿到文字','用一段真实视频走完上传、转写、复制。只改最容易卡住的一屏，留一张前后对比图。'],
    ['跑通邮箱注册和首次转写','用新邮箱从注册到拿到第一份文本，验证重发邮件和失败提示。'],
    ['让付费前的价格一目了然','展示可用时长、扣费单位和本次预计消耗。用一个样例核对数字。'],
    ['用测试订单跑通充值','测试支付成功、取消和重复通知，确认余额只增加一次。'],
    ['做一份能展示结果的演示','选一段自有视频，展示原片和整理后的文字，标明实际用时，写好试用入口。'],
    ['把一个真实使用场景做成两版推广稿','用今天的样例做一篇小红书图文和一条抖音短视频脚本。记录一个真实咨询或试用问题，明天优先处理。'],
  ]},
  {id:'sport',name:'健身 App',time:'22:00–24:00',minutes:120,snapshot:'SOP·pure-sport首发',steps:[
    ['对比两款产品怎样带新手练第一次','对照 Keep 和 Fitbod。用同一个大学生新手场景，记录从打开到拿到计划的步骤、首次付费提示和一个可借鉴的设计。看不到的环节标待验证。'],
    ['找出两款健身产品的差异','对照 Hevy 和 Freeletics 的首次训练体验。各留一个用户愿意回来的理由和一个可以改进的地方，附截图或来源。'],
    ['找国内用户自己说出的麻烦','从两个国内平台各找 5 条不同用户的原话，附链接。先看他们抱怨什么，再归类广告、推销、计划难执行等问题。保留反例。'],
    ['验证学生新手现在怎么练','整理 3 位目标用户最近一次训练的过程，记录替代方案、花费和放弃原因。没有访谈就先写招募稿，不补造回答。'],
    ['选一个值得解决的问题','把用户原话与竞品做法对照，写下一个未满足的需求、一个反例，以及你的不同做法。'],
    ['画出第一份训练计划的三屏原型','只画目标与限制、今日安排、练后反馈。先测试无广告和少填表是否能帮新手更快开始。'],
    ['验证学生愿意为什么付费','把每月 100 元当作待验证报价。展示样例，记录实际试用意愿、能接受的价格和拒绝原因，不把点赞当订单。'],
    ['用一个新反馈决定下一步','从最近一次试用中选一个卡点，改一处再验证。没有新反馈就先找一位目标用户试用。'],
  ]},
] as const;

export type Lane = typeof lanes[number];
export type LaneId = Lane['id'];
export type Night = {done?:Partial<Record<LaneId,boolean>>; review?:string};
export type Journal = Record<string,Night>;

// Keep the previous evening open through its midnight review.
export function eveningKey(now:Date) {
  const t = new Date(now);
  t.setMinutes(t.getMinutes()-30);
  return [t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-');
}
export function stepFor(lane:Lane, journal:Journal, day:string) {
  const completed = Object.keys(journal).filter(k=>k<day && journal[k].done?.[lane.id]).length;
  return lane.steps[Math.min(completed,lane.steps.length-1)];
}
export function splitSnapshots(names:string[]) {
  const main = lanes.filter(l=>names.includes(l.snapshot));
  return {main, rest:names.filter(name=>!main.some(l=>l.snapshot===name))};
}
