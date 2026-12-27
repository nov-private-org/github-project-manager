import { Alert } from 'antd';

type Snapshot = {balance?: number; credits?: number; left?: number; limit?: number};
export type Policy = {
  id?: string; members?: string[]; paused?: boolean;
  incident?: { at: number; model: string; before?: Snapshot; after?: Snapshot };
};

const amount = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 6 });
function reading(q?: Snapshot) {
  if (!q || q.balance == null || q.credits == null) return '未读取';
  const tokens = q.left != null ? '，估余 ' + amount(q.left) + ' tokens' : '';
  return amount(q.balance) + ' / ' + amount(q.credits) + ' 积分' + tokens;
}

export default function UsagePause({ policy, reason }: {policy?: Policy | null; reason?: string}) {
  if (!policy?.paused) return null;
  const event = policy.incident;
  return <Alert type="warning" showIcon title="文字整理已暂停" description={<>
    <div>{reason || '上次用量核对未通过，旧记录没有保留具体原因'}。请核对共享用量后再启用该组。</div>
    {event && <details>
      <summary>查看上次核对 · {new Date(event.at).toLocaleString('zh-CN')} · {event.model.split('/').pop()}</summary>
      <div>调用前　{reading(event.before)}</div>
      <div>调用后　{reading(event.after)}</div>
      <div>积分是整个账户的余额，差额可能包含其他设备的消耗。</div>
    </details>}
  </>} />;
}
