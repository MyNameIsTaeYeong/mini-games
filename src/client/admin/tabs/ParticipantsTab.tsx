// 참가자 탭: 이름 · 접속 · 같은 이름 중복 · 당첨 상품 · 작은 선물 · 입장 시각
import { useDeferredValue, useState } from 'react';
import { formatClock } from '../../../shared/format.ts';
import { useAdmin } from '../context.ts';
import { Badge, Segmented } from '../ui.tsx';

import './tabs.css';

type Filter = 'all' | 'online' | 'won' | 'dup';

const norm = (s: string) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

export default function ParticipantsTab() {
  const { view } = useAdmin();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const q = norm(useDeferredValue(query));
  const prizeName = new Map(view.prizes.map((p) => [p.id, p.name]));
  const people = view.participants;
  const online = people.filter((p) => p.online).length;
  const winners = people.filter((p) => p.wonPrizeId).length;
  const dups = people.filter((p) => p.dup).length;
  const gifts = people.reduce((n, p) => n + p.gifts, 0);

  const rows = people
    .map((p, i) => ({ p, no: i + 1 }))
    .filter(({ p }) => {
      if (filter === 'online' && !p.online) return false;
      if (filter === 'won' && !p.wonPrizeId && p.gifts === 0) return false;
      if (filter === 'dup' && !p.dup) return false;
      return !q || norm(p.name).includes(q);
    });

  return (
    <div>
      <div className="ad-tabhead">
        <h2>참가자</h2>
        <p className="ad-tabhead-meta">
          전체 <b>{people.length}</b>명 · 접속 <b>{online}</b>명 · 당첨 <b>{winners}</b>명 · 작은 선물 <b>{gifts}</b>개{dups > 0 && <> · 같은 이름 {dups}명</>}
        </p>
      </div>
      <div className="ad-toolbar">
        <input className="ad-input ad-search" type="search" placeholder="이름 검색" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="이름 검색" />
        <Segmented
          label="보기"
          value={filter}
          options={[
            { value: 'all', label: '전체' },
            { value: 'online', label: '접속 중' },
            { value: 'won', label: '당첨 · 선물' },
            { value: 'dup', label: '같은 이름' },
          ]}
          onChange={setFilter}
        />
        <span className="ad-muted ad-small">{rows.length}명 표시</span>
      </div>
      {people.length === 0 ? (
        <p className="ad-empty-line">아직 입장한 사람이 없어요. 발표용 화면의 QR로 들어오면 여기에 보여요.</p>
      ) : (
        <div className="ad-table-wrap ad-card ad-card--flush">
          <table className="ad-table ad-people">
            <thead>
              <tr>
                <th className="ad-num">#</th>
                <th>이름</th>
                <th>접속</th>
                <th>당첨 상품</th>
                <th className="ad-num">
                  <span className="ad-wide-only">작은 </span>선물
                </th>
                <th className="ad-wide-only">입장</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, no }) => (
                <tr key={p.id} className={p.wonPrizeId ? 'is-win' : ''}>
                  <td className="ad-num ad-muted">{no}</td>
                  <td>
                    <span className="ad-name">
                      <span className="ad-name-text">{p.name}</span>
                      {p.dup && (
                        <Badge tone="dup" title="같은 이름이 또 있어요">
                          중복
                        </Badge>
                      )}
                    </span>
                  </td>
                  <td>
                    <span className={`ad-online${p.online ? ' is-on' : ''}`}>{p.online ? '접속' : '끊김'}</span>
                  </td>
                  <td className="ad-clip">{p.wonPrizeId ? <span className="ad-gold">{prizeName.get(p.wonPrizeId) ?? '(삭제된 상품)'}</span> : <span className="ad-muted">—</span>}</td>
                  <td className="ad-num">{p.gifts ? <Badge tone="gift">{p.gifts}</Badge> : <span className="ad-muted">—</span>}</td>
                  <td className="ad-mono ad-muted ad-wide-only">{formatClock(p.joinedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="ad-empty-line">조건에 맞는 참가자가 없어요.</p>}
        </div>
      )}
    </div>
  );
}
