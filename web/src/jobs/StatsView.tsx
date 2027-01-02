import { useState } from 'react';
import { Segmented } from 'antd';
import JobMarket from './JobMarket';
import JobCatalog from './JobCatalog';
import type { Board } from './hubModel';

type Props = { board?: Board; error: boolean; busy: boolean; refresh: () => void; open: (id: string) => void };

export default function StatsView(props: Props) {
  const [view, setView] = useState<'charts' | 'list'>('charts');
  return <div className="jh-stats">
    <div className="jh-stats-switch">
      <Segmented value={view} onChange={v => setView(v as 'charts' | 'list')}
        options={[{ value: 'charts', label: '图表统计' }, { value: 'list', label: '样本明细' }]} />
    </div>
    {view === 'charts' ? <JobMarket {...props} /> : <JobCatalog board={props.board} />}
  </div>;
}
