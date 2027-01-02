import { useRef, useState } from 'react';
import './practice.css';

const nav = [
  ['card', '岗位卡'], ['flow', '流程'], ['q1', '第 1 题'], ['follow', '追问 24 题'],
  ['yjs', 'Yjs 速查'], ['stories', '故事卡'], ['score', '自评'], ['ask', '反问'], ['rules', '红线'],
] as const;

const scoreItems: [string, string][] = [
  ['第 1 题结构清晰（背景/角色/取舍/CRDT/结果）', '2–3 分钟讲完，重点突出'],
  ['角色边界清楚（我负责 vs 团队）', '不抢功、不虚化'],
  ['有真实数字（规模/延迟/性能/结果）', '没数字要说明原因'],
  ['monorepo 取舍讲透', '好处 + 代价 + 实际处理'],
  ['技术栈迁移取舍讲透', '原因 + 方式 + 风险'],
  ['组件拆分与状态分层清楚', '协同状态 vs 本地瞬态'],
  ['Yjs 文档模型设计讲清', 'Y.Map / Y.Array / Y.Text 选择理由'],
  ['离线重连与状态向量讲清', '差量同步，不是全量重发'],
  ['冲突合并原理准确', 'YATA、LWW、并发插入'],
  ['灰度后才暴露的故事讲清', '现象 → 排查 → 根因 → 修复 → 防再犯'],
];

const yjsRows: [string, string][] = [
  ['Y.Doc', '一个协作文档，独立 clientID，内部维护 struct 存储'],
  ['Y.Map', '键值，并发写同一 key 时 LWW（按 CRDT 顺序定唯一胜者）'],
  ['Y.Array', '有序列表，适合 z-order、图层顺序；并发插入按 YATA 定序'],
  ['Y.Text', '富文本/纯文本，支持格式化属性；并发插入不丢字符'],
  ['Y.XmlFragment', '树形结构（如富文本块/画布节点树）'],
  ['Update', '二进制增量，encodeStateAsUpdate(doc) / applyUpdate(doc, u)；交换、结合、幂等'],
  ['State Vector', 'encodeStateVector(doc)：每个 clientID 已知到哪，用来只发差量'],
  ['Pending', '依赖缺失的更新先挂起，缺的前序到了再集成 → 乱序安全'],
  ['Awareness', '临时状态（光标、选区、在线名单），超时清理，不持久化'],
  ['UndoManager', '按 origin 过滤，只撤销本端操作；trackedOrigins 要配好'],
  ['RelativePosition', '把光标/批注锚点绑到字符 struct，而不是绝对下标'],
  ['Providers', 'y-websocket（中心服务器）、y-webrtc（P2P）、y-indexeddb（本地持久化）'],
];

function F({ children }: { children: React.ReactNode }) {
  return <span className="fill">{children}</span>;
}

type QA = { q: string; tag: string; a: React.ReactNode };
const followGroups: [string, QA[]][] = [
  ['A · 架构与 monorepo', [
    { q: '1. monorepo 里包怎么划分？依赖方向怎么约束？', tag: '架构', a: <p>要点：底层无业务依赖（协议/数据结构）→ 协同内核 → UI 组件 → 应用壳。用 workspace 协议引用本地包，配合 lint 规则禁止反向依赖。结合你的仓库<F>【填实际包名】</F>。</p> },
    { q: '2. monorepo 构建慢怎么解决？', tag: '工程化', a: <p>要点：增量构建、按包缓存、只构建受影响包（affected）、并行、远端缓存可选。要说清你们实际有没有做、做到什么程度。</p> },
    { q: '3. 换技术栈为什么不渐进迁移，或者反过来为什么不一次重写？', tag: '取舍', a: <p>要点：渐进迁移风险小但双栈并存成本高；重写干净但周期长、回归面大。面试官想听你的判断依据（团队规模、交付节奏、旧栈痛点），不是标准答案。</p> },
    { q: '4. 迁移期间新旧代码并存，怎么保证功能不回归？', tag: '质量', a: <p>要点：功能清单逐项验收、双跑对比、灰度开关、自动化用例。有数据最好（回归缺陷数、迁移前后包体/性能）。</p> },
  ]],
  ['B · 组件化与渲染', [
    { q: '5. 画布上图形很多时卡顿，你怎么优化？', tag: '性能', a: <p>要点：区分「文档状态变了」和「画面要重绘」；只重绘脏区域/脏图形；拖拽过程走独立渲染层（如 Konva 独立图层 / 离屏 canvas），松手才写回文档；视口裁剪；选中框用覆盖层；避免每次 update 触发整棵 React 重渲染（用外部 store 订阅、selector、useSyncExternalStore）。</p> },
    { q: '6. 协同状态和本地 UI 状态怎么分开？', tag: '架构', a: <p>要点：Y.Doc 是唯一事实来源；本地瞬态状态（拖拽中位置、悬停、选中）不进文档，松手提交；远端更新通过事件订阅驱动渲染。这就是为什么「I'm」<F>【待确认是什么】</F>要放对层。</p> },
    { q: '7. 撤销/重做在多人协作下怎么处理？', tag: '协同', a: <p>要点：Yjs 用 UndoManager，只撤销本端 origin 的事务，不会撤掉别人的编辑；注意 origin 标记要统一（本地事务用同一个 origin 常量），否则撤销栈会错乱。</p> },
  ]],
  ['C · Yjs / CRDT（重头）', [
    { q: '8. 讲一下 Yjs 的冲突合并原理。', tag: 'CRDT', a: <p>要点：Yjs 基于 YATA 算法。每个客户端有唯一 clientID，每次修改带递增 clock；更新是二进制、可交换、可结合、幂等，所以更新到达顺序无所谓、重复应用无副作用。文档最终收敛到一致状态，无需中心节点裁决。对同一位置的并发插入，用客户端 ID 等规则确定顺序。</p> },
    { q: '9. 两个人同时改同一个图形的同一个属性会怎样？', tag: 'CRDT', a: <p>要点：Y.Map 是 last-writer-wins（按 CRDT 顺序确定唯一胜者），不会出现两个值合并；两人同时改不同属性则都保留。业务上如果不想丢（例如颜色和位置），就拆到不同 key 或用嵌套 Map。</p> },
    { q: '10. 离线编辑后重连，怎么同步？会不会把整个文档重发一遍？', tag: '同步', a: <p>要点：不会。双方交换状态向量（state vector，记录每个 clientID 已知到的 clock），只发对方缺的那部分 update。本地离线期间的更新先在本地产生，重连后做双向 diff 补齐。</p> },
    { q: '11. 更新乱序到达或者缺失前序更新怎么办？', tag: '同步', a: <p>要点：Yjs 会把依赖未满足的 struct 放进 pending 队列，等缺失的更新到达后再集成，所以乱序安全；但服务端/客户端要保证最终会补发，否则内容一直挂起不显示。</p> },
    { q: '12. 光标和在线用户怎么同步？为什么不放进 Y.Doc？', tag: 'Awareness', a: <p>要点：Awareness 是临时状态，有超时清理，不持久化、不进历史；放文档里会污染 undo 栈和存储。</p> },
    { q: '13. 协同编辑里的文本光标位置，别人在前面插入字符后怎么不漂移？', tag: '难点', a: <p>要点：用相对位置（Y.createRelativePositionFromTypeIndex），把光标锚定到具体字符/struct 上，而不是绝对下标；远端更新后把相对位置解析回新下标。批注/选区锚点同理。</p> },
    { q: '14. 文档历史版本 / 回滚怎么做？', tag: '进阶', a: <p>要点：Yjs 更新本身可叠加，可以存快照（Y.snapshot）或定期落 encodeStateAsUpdate 全量 + 增量日志；回滚通常用 diff 生成反向更新，而不是直接替换文档。按你项目实际做法答，没做过就说没做过。</p> },
    { q: '15. Yjs 文档越来越大怎么办？', tag: '进阶', a: <p>要点：定期压缩（只保留当前状态的全量 update）、按子文档（subdoc）拆分、删掉的图形要真正从结构里清理避免墓碑堆积（注意：直接删 key 在 Y.Map 里也留墓碑，需权衡）。</p> },
    { q: '16. WebSocket 断线重连你怎么做的？', tag: '工程', a: <p>要点：心跳 + 指数退避重连 + 重连后状态向量握手；断线期间本地继续可用；重连成功前 UI 有离线提示。若做过弱网测试，说清怎么模拟的。</p> },
  ]],
  ['D · 服务端与可观测', [
    { q: '17. 协同服务端做什么？是纯转发还是有状态？', tag: '服务端', a: <p>要点：WebSocket 房间广播、权限校验、更新落库（追加日志/快照）、在线状态。Yjs 场景下服务端可以只做转发，也可以持久化 update。说清你们是哪种。</p> },
    { q: '18. 怎么排查线上协同问题？有埋点/日志吗？', tag: '可观测', a: <p>要点：客户端错误上报、同步延迟指标、更新大小、重连次数、房间维度日志；客户端带 clientID 便于对账。这里可以接你的埋点 SDK 经历。</p> },
    { q: '19. 一个房间几千人同时在线，你怎么扛？', tag: '并发', a: <p>要点：大多数场景是百人以内；如果要做，读扩散改为按需订阅、Awareness 限流、服务端分片。诚实说你的项目实际规模，再说扩展思路。</p> },
  ]],
  ['E · AI 工具与 Agent 工作流', [
    { q: '20. 你在项目里怎么用 AI 工具 / Agent 的？', tag: 'AI', a: <p>要点：只讲真实做过的（如 AI Coding 实践、给 CVT 搭的 Agent+RAG 知识库）。说清：模型、检索方式、工具调用、怎么评估效果、哪里不行。理解不深就直说，别硬撑。</p> },
    { q: '21. 如果让你给白板加一个「AI 帮我整理便签」的 Agent，你怎么设计？', tag: '设计', a: <p>要点：白板文档状态 → 只读工具（读取选中区域/全部图形）→ 模型输出结构化操作（创建/移动/改色）→ 通过白名单工具写回 Yjs 事务，可撤销；要上下文裁剪、循环上限、失败回退、评测集。不必深入，讲清工具调用边界即可。</p> },
  ]],
  ['F · 手写题（二选一）', [
    { q: '22. 手写：实现一个带撤销/重做的简单状态容器，或实现防抖 + 节流。', tag: '基础', a: <p>要点：状态容器用 past/present/future 三个栈，新操作清空 future；防抖/节流注意 this、参数、返回值、cancel 方法、立即执行选项。</p> },
    { q: '23. 手写：两个有序数组的合并 / 找出数组中第 K 大。或：实现一个简单的 EventEmitter。', tag: '算法', a: <p>要点：双指针 O(m+n)；第 K 大可用快排分区 O(n) 平均。EventEmitter 注意 on/off/once/emit 和错误处理。</p> },
    { q: '24. 场景题：一个图形拖动时，远端也在改它的颜色，怎么保证不闪烁不丢数据？', tag: '场景', a: <p>要点：拖动中位置是本地瞬态，不进文档；颜色在 Y.Map 里由远端更新；松手时只提交位置字段（按 key 合并，不整对象覆盖），避免把远端颜色盖掉。</p> },
  ]],
];

export default function Practice() {
  const [scores, setScores] = useState<number[]>(() => scoreItems.map(() => 3));
  const [copied, setCopied] = useState(false);
  const script = useRef<HTMLDivElement>(null);
  const total = scores.reduce((a, b) => a + b, 0);
  const verdict = total < 25 ? ['重练第 1 题', 'red'] : total < 36 ? ['及格，补追问', 'warn'] : ['稳，可进入主投档模拟', 'ok'];
  function jump(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function copy() {
    const text = script.current?.innerText || '';
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    });
  }
  return <section className="prp">
    <h1>练手面试 · 腾讯 AI协作工具-全栈开发工程师（编辑器）</h1>
    <p className="sub">2027-01-02 · 深圳 · 腾讯文档核心引擎方向 · 投递池估算概率 6% → 练手档</p>
    <nav>{nav.map(([id, label]) => <button key={id} type="button" onClick={() => jump(id)}>{label}</button>)}</nav>

    <h2 id="card">1 · 岗位卡</h2>
    <div className="chips">
      <span className="chip b">练手档 · 6%</span><span className="chip">深圳</span>
      <span className="chip w">薪资未标 · 待核</span><span className="chip">全栈 · 编辑器</span>
    </div>
    <div className="grid2">
      <div className="card">
        <h3>JD 在做什么</h3>
        <ul>
          <li>腾讯文档核心引擎：编辑、排版、计算、渲染、交互、协同</li>
          <li>OOXML / PDF 解析与转换</li>
          <li>前端引擎 + Node.js 服务</li>
          <li>AI Agent 能力：上下文工程、Harness / Loop Engineering、工具调用、评测与可观测</li>
        </ul>
      </div>
      <div className="card">
        <h3>JD 要求</h3>
        <ul>
          <li>本科，3 年左右前端 / 服务端 / 全栈经验</li>
          <li>JS / TS / HTML / CSS + React / Vue</li>
          <li>Node.js + Go / Java / C++ / Python / Rust 之一</li>
          <li>API、存储、缓存、并发、可观测</li>
          <li>客户端 / 跨端 / Hybrid 经验</li>
          <li>AI 工具与 Agent 工作流有实践</li>
        </ul>
      </div>
    </div>
    <div className="card blue"><b>为什么拿它练手：</b>JD 和你真实做过的多人协作白板（Yjs CRDT）、React 可视化模板编辑（Konva 选区批注）最贴，但大厂竞争大、估算概率只有 6%，输得起。用它把「项目陈述 + 难点追问 + 灰度后暴露的问题」这套话术练顺，再投主投档。</div>

    <h2 id="flow">2 · 模拟流程（约 55 分钟）</h2>
    <div className="timeline">
      {[
        ['0–1 min', '自我介绍（1 分钟版）'],
        ['1–4 min', '第 1 题：项目陈述 —— 多人协作白板，2–3 分钟'],
        ['4–15 min', '白板深挖：monorepo、换技术栈、组件化、Yjs CRDT'],
        ['15–25 min', '协同工程：离线/重连、冲突、光标、性能、大文档'],
        ['25–35 min', '服务端：Node 服务、存储、并发、可观测'],
        ['35–45 min', 'AI 工具与 Agent 工作流（按你真实水平答）'],
        ['45–50 min', '手写题（二选一）'],
        ['50–55 min', '反问 + 反馈打分'],
      ].map(([t, text]) => <div key={t} className="row"><div className="t">{t}</div><div>{text}</div></div>)}
    </div>

    <h2 id="q1">3 · 第 1 题：2–3 分钟项目陈述</h2>
    <p>题目：介绍多人协作白板——项目背景、团队和你负责的部分、为什么上 monorepo、换技术栈前后的取舍、组件怎么拆、Yjs CRDT 怎么设计（文档模型、数据结构、冲突合并、离线/重连），以及最后的成果数据。</p>
    <div className="card">
      <b>评分维度（每项 1–5 分）</b>
      <ul>
        <li><b>结构</b>：背景 15 秒 → 角色 15 秒 → 架构取舍 60 秒 → CRDT 60 秒 → 结果 15 秒</li>
        <li><b>角色边界</b>：说清「我负责什么、团队做了什么」，不抢功不虚化</li>
        <li><b>数字</b>：团队规模、用户/房间数、并发人数、单文档节点数、延迟、包体、构建时间</li>
        <li><b>取舍</b>：每个技术选择都要有「放弃了什么、为什么」</li>
        <li><b>CRDT 准确度</b>：概念不能说错（见下方速查）</li>
      </ul>
    </div>
    <h3>口播骨架（黄色是必须由你补的真实信息）</h3>
    <div className="card" ref={script}>
      <p><b>① 背景（15 秒）</b>　这是一个多人实时协作白板，用户在同一个画布上画图形、贴便签、写文字，支持 <F>【填：同时在线人数 / 房间规模】</F>，客户端是 <F>【填：Web / 桌面 / 移动】</F>。</p>
      <p><b>② 角色（15 秒）</b>　团队 <F>【填：人数】</F> 人，我负责 <F>【填：例如协同引擎 / 前端架构 / 组件库，按实际】</F>。</p>
      <p><b>③ 为什么 monorepo（25 秒）</b>　白板、协同内核、组件库、<F>【填：其他包】</F>放在一个仓库，好处是 <F>【填：如共享类型、原子提交、统一构建】</F>；代价是 <F>【填：如 CI 变慢、依赖边界容易失控】</F>，我们的处理是 <F>【填：如按包增量构建 / 约束依赖方向】</F>。</p>
      <p><b>④ 换技术栈（30 秒）</b>　原来用 <F>【填：旧栈】</F>，换成了 <F>【填：新栈】</F>。原因是 <F>【填：真实原因】</F>。迁移方式是 <F>【填：渐进 / 重写 / 双跑】</F>，风险点是 <F>【填】</F>，最后 <F>【填：迁移耗时 / 结果】</F>。</p>
      <p><b>⑤ 组件化（20 秒）</b>　拆成 <F>【填：画布层 / 图形层 / 工具栏 / 属性面板 / 协同层】</F>，边界按 <F>【填：职责 / 渲染频率 / 是否依赖协同状态】</F> 划；「I'm」<F>【待确认：Immutable 数据结构 还是 IM 消息模块】</F> 放在 <F>【填：哪一层】</F>，作用是 <F>【填】</F>。</p>
      <p><b>⑥ Yjs CRDT 设计（50 秒）</b>　每张白板是一个 <code>Y.Doc</code>；图形用 <code>Y.Map&lt;id, Y.Map&gt;</code> 存属性，z-order 用 <code>Y.Array</code>，文本用 <code>Y.Text</code>；本地改动产生二进制 update 经 <F>【填：WebSocket / WebRTC provider】</F> 广播，对端 <code>Y.applyUpdate</code> 合并；光标和选区走 Awareness，不进文档；离线时本地继续编辑，重连后用状态向量做差量同步。冲突合并由 CRDT 自动完成，我们额外处理了 <F>【填：真实踩过的点】</F>。</p>
      <p><b>⑦ 结果（15 秒）</b>　<F>【填：2–3 个真实数字，如协作延迟、崩溃率、单房间人数、首屏/包体变化】</F>。</p>
    </div>
    <p className="small"><button className="copy" type="button" onClick={copy}>{copied ? '已复制' : '复制骨架'}</button>　带 <F>【填】</F> 的地方只能填你真实经历过的事实，没数据就说「这块当时没量化」，不要编数字。</p>

    <h2 id="follow">4 · 追问 24 题（点开看要点）</h2>
    <p className="small">括号里是面试官真正想听的判断点；回答时先说你的项目怎么做的，再说通用原理。</p>
    {followGroups.map(([title, qs]) => <div key={title}>
      <h3>{title}</h3>
      {qs.map(qa => <details key={qa.q}>
        <summary><span className="q">{qa.q}</span><span className="tag">{qa.tag}</span></summary>
        <div className="body">{qa.a}</div>
      </details>)}
    </div>)}

    <h2 id="yjs">5 · Yjs CRDT 速查</h2>
    <table>
      <thead><tr><th>概念</th><th>一句话</th></tr></thead>
      <tbody>{yjsRows.map(([k, v]) => <tr key={k}><td><code>{k}</code></td><td>{v}</td></tr>)}</tbody>
    </table>
    <p className="small">一句话原理：YATA 给每个操作唯一 ID（clientID + clock），并发操作可交换合并，最终所有副本收敛到同一状态；冲突不是「谁赢整份文档」，而是按数据类型逐字段/逐字符解决。</p>

    <h2 id="stories">6 · 故事卡（3–4 个，按你的真实经历填）</h2>
    <div className="card warn"><b>原则：</b>只讲你真实负责、能复盘的事。下面的「现象 / 根因 / 修复」是提问脚手架，<b>不要编</b>；每个故事重点准备「一开始线上没冒出来，灰度也没冒出来，之后才冒出来」的那一类——这是面试官最想听的排查能力。</div>
    <div className="story">
      <h3>故事 A · 白板协同：灰度后才暴露的问题</h3>
      <div className="meta">对应经历：多人协作白板（monorepo · Yjs CRDT）　｜　必须包含：为什么灰度没暴露、后来怎么冒出来的</div>
      <ol>
        <li><b>现象</b>：<F>【填：例如某类操作后内容丢失 / 光标错位 / 重连后重复图形 / 撤销撤到别人】</F></li>
        <li><b>为什么灰度没暴露</b>：<F>【填：灰度用户少、并发碰撞概率低、特定操作序列、特定网络条件、特定浏览器】</F></li>
        <li><b>怎么发现</b>：<F>【填：用户反馈 / 埋点 / 日志 / 对比工具】</F></li>
        <li><b>排查路径</b>：<F>【填：复现条件 → 抓 update 日志 → 对比两端 doc 状态 → 定位到哪一层】</F></li>
        <li><b>根因</b>：<F>【填】</F></li>
        <li><b>修复与验证</b>：<F>【填：改法 + 怎么防止再犯，如加用例/加监控】</F></li>
        <li><b>复盘</b>：<F>【填：如果重来会怎么做】</F></li>
      </ol>
    </div>
    <div className="story">
      <h3>故事 B · 永辉门店视频巡检：弱网恢复</h3>
      <div className="meta">对应经历：WebRTC、flv.js、弱网恢复　｜　可讲：弱网下卡顿/花屏/断流/恢复慢的排查</div>
      <ol>
        <li><b>现象</b>：<F>【填：门店网络差时出现什么】</F></li>
        <li><b>排查路径</b>：<F>【填：怎么定位到网络/编码/播放器/信令环节】</F></li>
        <li><b>根因</b>：<F>【填】</F></li>
        <li><b>修复与验证</b>：<F>【填：如断流检测、重连策略、码率/关键帧、缓冲策略、降级方案】</F></li>
        <li><b>灰度后才发现的部分</b>：<F>【填，若有】</F></li>
      </ol>
    </div>
    <div className="story">
      <h3>故事 C · WebRTC 门店打印系统</h3>
      <div className="meta">对应经历：WebRTC 门店打印　｜　可讲：设备连通、打印指令下发、断线重试、状态一致性</div>
      <ol>
        <li><b>现象 / 难点</b>：<F>【填】</F></li>
        <li><b>排查路径</b>：<F>【填】</F></li>
        <li><b>根因</b>：<F>【填】</F></li>
        <li><b>修复与验证</b>：<F>【填】</F></li>
        <li><b>线上/灰度后才暴露的部分</b>：<F>【填，若有】</F></li>
      </ol>
    </div>
    <div className="story">
      <h3>故事 D · 埋点 SDK</h3>
      <div className="meta">对应经历：埋点 SDK 开发　｜　可讲：丢数、重复上报、上报时机、页面卸载、采样与体积</div>
      <ol>
        <li><b>现象</b>：<F>【填】</F></li>
        <li><b>排查路径</b>：<F>【填：怎么发现丢/重、怎么对账】</F></li>
        <li><b>根因</b>：<F>【填】</F></li>
        <li><b>修复与验证</b>：<F>【填：如 sendBeacon、本地缓存重发、幂等 ID、批量上报】</F></li>
      </ol>
    </div>
    <div className="story">
      <h3>备选 · React 可视化模板编辑（Konva 选区批注）</h3>
      <div className="meta">对应经历：React 可视化模板编辑、Konva 选区批注　｜　可讲：选区坐标换算、缩放拖拽、层级、性能</div>
      <ol>
        <li><b>难点</b>：<F>【填】</F></li>
        <li><b>解决</b>：<F>【填】</F></li>
      </ol>
    </div>

    <h2 id="score">7 · 自评表（练完一轮后打）</h2>
    <table className="score">
      <thead><tr><th>项</th><th>1–5 分</th><th>说明</th></tr></thead>
      <tbody>{scoreItems.map(([label, hint], i) => <tr key={label}>
        <td>{label}</td>
        <td><select aria-label={label} value={scores[i]} onChange={e => setScores(s => s.map((v, j) => j === i ? +e.target.value : v))}>
          {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v} 分</option>)}
        </select></td>
        <td className="small">{hint}</td>
      </tr>)}</tbody>
    </table>
    <p>总分：<span className="total">{total}</span> / 50　<span className={'verdict ' + verdict[1]}>{verdict[0]}</span></p>
    <p className="small">判定：&lt;25 重练第 1 题；25–35 及格，补追问；≥36 可以进入主投档模拟。</p>

    <h2 id="ask">8 · 反问面试官</h2>
    <ul>
      <li>团队现在编辑器引擎和协同部分的人员分工是怎样的？这个岗位主要偏引擎还是偏业务？</li>
      <li>腾讯文档这边协同的底层是自研还是基于开源方案？和 Yjs 这类 CRDT 方案相比取舍在哪？</li>
      <li>JD 里提到 AI Agent 的 Harness / Loop Engineering，团队现在这块是探索阶段还是有线上落地？</li>
      <li>新人前三个月最重要的交付目标是什么？</li>
      <li>团队的发布节奏和灰度机制是怎样的？</li>
    </ul>

    <h2 id="rules">9 · 红线</h2>
    <div className="card red">
      <ul>
        <li>只讲真实做过、能复盘的经历；<F>【填】</F>处没内容就说「这块我没深入」或「当时没有量化」。</li>
        <li>不编数字、不编线上事故、不把团队成果说成个人成果。</li>
        <li>AI Agent 理解不深就直说，讲清楚自己做过的部分即可。</li>
        <li>练手阶段只做模拟，不联系招聘方、不投递。</li>
      </ul>
    </div>

    <p className="foot">2027-01-02 · 练手公司：腾讯 · AI协作工具-全栈开发工程师（编辑器）· 深圳 · 数据来源：腾讯招聘 JD（postId 2109982523646980096）· 估算概率 6% 仅用于排序，不是录取率</p>
  </section>;
}
