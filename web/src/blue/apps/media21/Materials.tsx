import {useEffect, useState} from 'react';
import {Button, Modal} from 'antd';
import {copy, docs} from './topics';
import {asset} from './assets';

const cards = [1, 2, 3].map(n => ({label: '贺卡 ' + n, file: 'card-' + n + '.png'}));
const slides = [0, 1, 2, 3, 4].map(n => ({label: n ? '计时图文 ' + (n + 1) : '计时封面', file: 'slide-' + n + '.jpg'}));
const balcony = [
  {label: '阳台演示', file: 'balcony.mp4'}, {label: '阳台封面', file: 'balcony.jpg'}
];
const firstIssue = [
  cards, [{label: '交付样卡', file: 'card-3.png'}],
  [{label: '播放竖片', file: 'timing.mp4'}, slides[0]],
  [{label: '播放横片', file: 'benchmark.mp4'}, {label: '复算封面', file: 'benchmark.jpg'}],
];
type Item = typeof cards[number];
const draft = '/drafts?line=quick&id=234c0d86-f89b-40cc-b184-2d12986ed941';

// Only fetch the selected clip. The static server may return an octet stream without byte ranges.
function Movie({item}: {item: Item}) {
  const [source, setSource] = useState('');
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let url = '';
    async function load() {
      try {
        const res = await fetch(asset(item.file), {signal: controller.signal});
        if (!res.ok) throw Error();
        const bytes = await res.arrayBuffer();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(new Blob([bytes], {type: 'video/mp4'}));
        setSource(url);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [item.file, attempt]);
  if (error) return <p role="alert">视频暂时无法播放，可下载后查看。 <Button onClick={() => {
    setSource(''); setError(false); retry(n => n + 1);
  }}>重试</Button></p>;
  return source ? <video src={source} controls playsInline aria-label={item.label} onError={() => setError(true)}/>
    : <p role="status">正在载入视频…</p>;
}

export default function Materials({index, stage}: {index: number; stage: number}) {
  const [view, setView] = useState<{items: Item[]; position: number} | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState('');
  const current = view?.items[view.position];
  const feature = index === 2 && stage === 3;
  function open(items: Item[], position = 0) {
    setFailed(false);
    setView({items, position});
  }
  async function copyText() {
    try {
      await navigator.clipboard.writeText(copy[index]);
      setCopied('配文已复制');
    } catch {
      setCopied('请长按或选中上方文字复制');
    }
  }
  const items = feature ? balcony : firstIssue[index];
  return <>
    <div className="m21-buttons">
      {items.map((item, i) => <Button key={item.file} type={i === 0 ? 'primary' : 'default'}
        onClick={() => open(items, i)}>{stage && !feature && i === 0 ? '首期参考' : item.label}</Button>)}
      {index >= 2 && <Button onClick={() => open(slides)}>计时图文 · 5 张</Button>}
    </div>
    <details className="m21-more">
      <summary>{stage ? '首期配文与素材' : '展开配文和依据'}</summary>
      <p className="m21-copy">{copy[index]}</p>
      <div className="m21-buttons">
        <Button onClick={copyText}>复制配文</Button>
        {index < 2 ? <>
          <a href="#/app/greeting">13 号时光贺卡</a>
          <a href={draft}>查看首期草稿</a>
        </> : docs.map(([label, url]) => <a key={label} href={url} target="_blank" rel="noopener noreferrer">{label} ↗</a>)}
      </div>
      <div role="status">{copied}</div>
      {index < 2 && <p>对外只发导出的图片。工作台和草稿链接需要登录。</p>}
      {index === 2 && <Button onClick={() => open(feature ? firstIssue[2] : balcony)}>
        {feature ? '首期竖片与封面' : '另看 16 秒阳台演示与封面'}</Button>}
    </details>
    {view && current && <Modal open centered width={760} title={current.label +
      (view.items.length > 1 ? '　' + (view.position + 1) + ' / ' + view.items.length : '')}
      onCancel={() => setView(null)} footer={<div className="m21-media-footer">
        {view.items.length > 1 && <>
          <Button disabled={!view.position} onClick={() => open(view.items, view.position - 1)}>上一个</Button>
          <Button disabled={view.position === view.items.length - 1} onClick={() => open(view.items, view.position + 1)}>下一个</Button>
        </>}
        <Button type="primary" href={asset(current.file)}
          download={current.label + '.' + current.file.split('.').pop()}>下载原件</Button>
      </div>}>
      <div className="m21-media">
        {current.file.endsWith('.mp4') ? <Movie item={current}/> :
          failed ? <p role="alert">图片暂时无法显示。 <Button onClick={() => setFailed(false)}>重试</Button></p> :
          <img src={asset(current.file)} alt={current.label} onError={() => setFailed(true)}/>}
      </div>
    </Modal>}
  </>;
}
