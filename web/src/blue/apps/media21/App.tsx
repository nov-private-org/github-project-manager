import {useEffect, useRef, useState} from 'react';
import {Button} from 'antd';
import {beijingDay, emptyGarden, platforms, readGarden, stages, storageKey, units, type Account} from './model';
import {priority, rules, sale, suggestion} from './topics';
import RecordProgress from './Record';
import Materials from './Materials';
import {asset} from './assets';
import './style.css';

function read() {
  try {
    const data = readGarden(localStorage.getItem(storageKey));
    return {data, blocked: false};
  } catch {
    return {data: emptyGarden(), blocked: true};
  }
}
function format(n: number | null) {
  return n === null ? '—' : n.toLocaleString('zh-CN');
}

// All renders share the same camera. Slice between pots so each can show its own stage.
const cuts = [0, .288, .5, .712, 1];
function Balcony({images, choose}: {images: string[]; choose: (i: number) => void}) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className="m21-unavailable" role="alert">
    阳台图片暂时无法显示，仍可选择平台。 <Button onClick={() => setFailed(false)}>重试</Button>
  </div>;
  return <div className="m21-window">
    {images.map((image, i) => <img key={i} alt="" src={asset(image + '.jpg')} onError={() => setFailed(true)}
      style={{clipPath: 'inset(0 ' + (100 - cuts[i + 1] * 100) + '% 0 ' + Math.max(0, cuts[i] * 100 - .1) + '%)'}}/>)}
    {platforms.map((platform, i) => <button key={platform} type="button" aria-label={'查看' + platform}
      style={{width: (cuts[i + 1] - cuts[i]) * 100 + '%'}} onClick={() => choose(i)}/>)}
  </div>;
}

export default function Media21() {
  const [{data, blocked}, setGarden] = useState(read);
  const [today, setToday] = useState(beijingDay);
  const plans = data.map((a, i) => suggestion(i, a, today));
  const focus = priority(plans);
  const [index, select] = useState(focus);
  const [original, edit] = useState<Account | null>(null);
  const [preview, setPreview] = useState<number | null>(() =>
    blocked || data.every(a => !a.first && !a.dates.some(Boolean) && !Object.keys(a.daily).length) ? 3 : null);
  const [status, notify] = useState('');
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const refresh = () => setToday(beijingDay());
    const sync = (event: StorageEvent) => {
      if (event.key !== storageKey && event.key !== null) return;
      setGarden(read());
      setPreview(null);
      notify('已同步此浏览器中的最新记录');
    };
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const name = platforms[index];
  const account = data[index];
  const {stage, title, action, measure, hint, f, v, delta} = plans[index];
  function choose(i: number, scroll = false) {
    select(i);
    notify('');
    if (scroll) panel.current?.scrollIntoView({block: 'start'});
  }
  return <main className="m21">
    <div className="m21-inner">
      <header className="m21-heading">
        <h1>今天发什么</h1>
        <time dateTime={today}>{today.replaceAll('-', ' / ')}　北京时间</time>
      </header>
      <button className="m21-priority" type="button" onClick={() => choose(focus, true)}>
        <b>先看{platforms[focus]}</b>
        <span>{plans[focus].review ? '复盘首条 ' + plans[focus].review + ' 小时数据' : plans[focus].title}</span>
        <span aria-hidden="true">›</span>
      </button>
      <div className="m21-toolbar">
        {preview === null ? <span>实际进度 · 空盆表示待记录</span> :
          <div className="m21-preview">
            <span>预览</span>
            {stages.slice(1).map((label, i) => <button type="button" key={label}
              aria-pressed={preview === i + 1} onClick={() => setPreview(i + 1)}>{label}</button>)}
          </div>}
        <Button onClick={() => setPreview(preview === null ? 3 : null)}>
          {preview === null ? '预览成长' : '看实际进度'}
        </Button>
      </div>
      <Balcony images={plans.map(p => preview === null ? p.image : 'life' + preview)} choose={choose}/>
      <nav className="m21-platforms" aria-label="选择平台">
        {platforms.map((platform, i) => <button type="button" key={platform}
          aria-pressed={i === index} onClick={() => choose(i)}>
          <b>{platform}</b><span>{blocked ? '不可读' : stages[plans[i].stage]}</span>
        </button>)}
      </nav>
      {blocked && <p role="alert">此浏览器的原记录无法读取，已保留数据并暂停写入。请核对存储权限或备份。</p>}
      <section className="m21-panel" ref={panel} aria-label={name + '今日建议'}>
        <article>
          <div className="m21-kicker">{name}　/　{stage ? '下一步' : index === 1 ? '先核交付' : '首轮试发建议'}</div>
          <h2>{title}</h2>
          {hint && <p className="m21-hint">{hint}</p>}
          <p>{action}</p>
          <p className="m21-watch"><b>看反馈</b>　{measure}</p>
          <Materials key={index + '-' + stage} index={index} stage={stage}/>
        </article>
        <aside>
          <div className="m21-status">
            <h3>{name} · {blocked ? '不可读' : stages[stage]}</h3>
            <Button disabled={blocked} onClick={() => {edit(account); notify('');}}>记录进展</Button>
          </div>
          <ol>
            {(index === 1 ? sale : rules).map((rule, j) => <li key={rule} className={account.dates[j] ? 'done' : ''}>
              <b>{stages[j + 1]}</b><div>{rule}
                {account.dates[j] ? <time dateTime={account.dates[j]}>{account.dates[j]}</time> :
                  j === 2 && account.first && <span>已确认 1 / 2 · {account.first}</span>}
              </div>
            </li>)}
          </ol>
          <div className="m21-metrics">
            <span>今日粉丝 {format(f)}</span><span>净增 {delta !== null && delta > 0 ? '+' : ''}{format(delta)}</span>
            <span>{units[index]} {format(v)}</span>
          </div>
          <p role="status">{status}</p>
          <details className="m21-more">
            <summary>花怎么长 · 记录存在哪</summary>
            <p>按已填日期显示达到的最高阶段。开花后，填好当天两项数据，粉丝达到 100、1,000、10,000 时植株长高，当日{units[index]}达到 100、1,000 时花朵增多。</p>
            <p>净增按今天和昨天的粉丝总数计算，缺数据时显示「—」。预览只改变画面。</p>
            <p>手动记录仅保存在当前浏览器。换设备前可<a href="#/transfer">导出备份</a>。</p>
          </details>
        </aside>
      </section>
      <section className="m21-all">
        <h3>四个平台各做一件事</h3>
        {platforms.map((platform, i) => <button type="button" key={platform} onClick={() => choose(i, true)}>
          <b>{platform}</b><span>{plans[i].review ? '复盘首条 ' + plans[i].review + ' 小时数据' : plans[i].title}</span>
          <span aria-hidden="true">›</span>
        </button>)}
      </section>
      {original && <RecordProgress index={index} original={original} onSave={next => {
        setGarden({data: next, blocked: false});
        edit(null);
        setPreview(null);
        notify('已保存到当前浏览器');
      }} onCancel={() => edit(null)}/>}
    </div>
  </main>;
}
