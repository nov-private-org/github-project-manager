import { pageSnapshot } from '../pageSnapshot';
import { v2Req } from '../v2';
import type { Board } from './hubModel';

export const boards = pageSnapshot<Board>(300000);
let pending: Promise<Board> | undefined;
export function readBoard(force = false) {
  const recent = boards.read('', 30000);
  if (!force && recent && !recent.refreshing) return Promise.resolve(recent);
  if (!pending) {
    const before = boards.read();
    pending = v2Req<Board>('/api/clean-jobs', {
      method: 'POST', body: { op: 'cities' }, signal: AbortSignal.timeout(15000),
    }).then(data => {
      // A manual refresh or a single-job check may have won the race.
      const current = boards.read();
      return current && current !== before ? current : boards.save(data);
    }).finally(() => { pending = undefined; });
  }
  return pending;
}
