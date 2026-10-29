// 정확히 N초 순위: 오차가 작은 순. 오차가 같으면 같은 순위이고, 줄 세우는 순서는 서버 추첨으로 정합니다.
import type { Id, NsecRank, NsecRecord } from '../../shared/types.ts';
import { tiebreakKeys } from '../random.ts';

export function rankNsec(entrants: readonly Id[], records: Readonly<Record<Id, NsecRecord>>, targetMs: number): NsecRank[] {
  const valid = entrants
    .map((id) => ({ id, record: records[id] }))
    .filter((e): e is { id: Id; record: NsecRecord & { ms: number } } => e.record?.status === 'ok' && e.record.ms !== null);
  const keys = tiebreakKeys(valid.length);
  const rows = valid
    .map((e, i) => ({ participantId: e.id, ms: e.record.ms, error: Math.abs(e.record.ms - targetMs), key: keys[i] }))
    .sort((a, b) => a.error - b.error || a.key - b.key);
  return rows.map((row, i) => {
    let first = i;
    while (first > 0 && rows[first - 1].error === row.error) first--;
    const tie = (i > 0 && rows[i - 1].error === row.error) || (i + 1 < rows.length && rows[i + 1].error === row.error);
    return { participantId: row.participantId, ms: row.ms, error: row.error, rank: first + 1, tie };
  });
}
