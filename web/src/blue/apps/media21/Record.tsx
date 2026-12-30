import {useState, type FormEvent} from 'react';
import {Button, Modal} from 'antd';
import {beijingDay, platforms, saveAccount, stages, units, type Account, type Garden} from './model';

type Props = {
  index: number;
  original: Account;
  onSave: (data: Garden) => void;
  onCancel: () => void;
};

export default function RecordProgress({index, original, onSave, onCancel}: Props) {
  const [account, edit] = useState(original);
  const [date, setDate] = useState(beijingDay);
  const [error, setError] = useState('');
  const current = account.daily[date];
  const today = beijingDay();
  const fields = index === 1 ? ['首次上架', '首次收藏或咨询', '第二位买家询价', '首次成交并交付']
    : ['首次发出', '首次收藏或具体回应', '第二篇独立带粉', '首次使用或成交'];
  function change(key: 'f' | 'v', value: number) {
    const counts = {...(current ?? {f: null, v: null}), [key]: Number.isNaN(value) ? null : value};
    const daily = {...account.daily};
    if (counts.f === null && counts.v === null) delete daily[date];
    else daily[date] = counts;
    edit({...account, daily});
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    try {
      onSave(saveAccount(localStorage, index, original, account));
    } catch (err) {
      setError(err instanceof Error && err.constructor === Error ? err.message :
        '原记录无法读取，未覆盖。请核对浏览器的存储权限和原数据。');
    }
  }
  return <Modal open centered title={platforms[index] + ' · 记录进展'} width={550}
    onCancel={onCancel} mask={{closable: false}} footer={<div className="m21-media-footer">
      <Button onClick={onCancel}>取消</Button>
      <Button form="m21-entry" type="primary" htmlType="submit">保存进展</Button>
    </div>}>
    <form id="m21-entry" onSubmit={submit} className="m21-entry">
      <p>只填已发生的日期，可跳过未知阶段。记录仅存于当前浏览器。</p>
      <div className="m21-fields">
        {fields.map((label, i) => <label key={label}>{stages[i + 1]} · {label}
          <input type="date" max={today} value={account.dates[i]} onChange={e =>
            edit({...account, dates: account.dates.map((v, j) => j === i ? e.target.value : v)})}/>
        </label>)}
        <label className="m21-first">{index === 1 ? '第一位买家询价' : '第一篇带来关注的作品日期'}（可选）
          <input type="date" max={today} value={account.first} onChange={e => edit({...account, first: e.target.value})}/>
        </label>
      </div>
      <p>切换日期可回看或补记，未知可留空。</p>
      <div className="m21-fields m21-daily">
        <label>记录日期<input type="date" required max={today} value={date} onChange={e => setDate(e.target.value)}/></label>
        <label>粉丝总数<input type="number" inputMode="numeric" step={1} min={0} max={Number.MAX_SAFE_INTEGER}
          disabled={!date} value={current?.f ?? ''} onChange={e => change('f', e.target.valueAsNumber)}/></label>
        <label>当日新增{units[index]}<input type="number" inputMode="numeric" step={1} min={0} max={Number.MAX_SAFE_INTEGER}
          disabled={!date} value={current?.v ?? ''} onChange={e => change('v', e.target.valueAsNumber)}/></label>
      </div>
      {error && <div role="alert">{error}</div>}
    </form>
  </Modal>;
}
