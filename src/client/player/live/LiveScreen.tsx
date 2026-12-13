// 휴대폰 중계(파티 경품추첨 버전). 발표용 화면과 같은 순간을 휴대폰 세로 화면에 맞춰 보여 주되, 내 선수 · 내 기록이 가운데 옵니다.
//   live  = 모두에게 같은 장면(발표용 화면에 공개된 것만)
//   mine  = 나만의 것(내 줄 · 내 기록 · 내 순위 · 당첨)
//   tally = 지금 참가 · 제출한 인원
// 게임별 장면은 따로 불러와서(lazy) 처음 여는 휴대폰이 가볍게 시작합니다. 효과음은 발표용 화면에서만 냅니다.
import { lazy, Suspense, useState, type ReactNode } from 'react';
import type { LiveTally, LiveView, PlayerMe, PlayerMine } from '../../../shared/types.ts';
import type { Send } from '../act.ts';
import { RenameForm } from '../LobbyScreen.tsx';
import { CreditsLive, FinaleLive, HomeLive, IntroLive, PrizeLive } from './HomeLive.tsx';
import './live.css';

export interface LiveProps {
  me: PlayerMe;
  mine: PlayerMine;
  live: LiveView;
  tally: LiveTally | null;
}

/** 게임 장면이 받는 값. round = 모두의 장면, my = 그 게임에서의 나 */
export interface GameProps<R, M> extends LiveProps {
  round: R;
  my: M;
}

const loaders = {
  marathon: () => import('./MarathonLive.tsx'),
  door: () => import('./DoorLive.tsx'),
  nsec: () => import('./NsecLive.tsx'),
  lupi: () => import('./LupiLive.tsx'),
  plane: () => import('./PlaneLive.tsx'),
};

const MarathonLive = lazy(loaders.marathon);
const DoorLive = lazy(loaders.door);
const NsecLive = lazy(loaders.nsec);
const LupiLive = lazy(loaders.lupi);
const PlaneLive = lazy(loaders.plane);

/** 게임이 시작될 때 기다리지 않게 장면 파일을 미리 받아 둡니다(못 받으면 그 게임이 시작될 때 다시 시도) */
export function preload(): void {
  setTimeout(() => {
    for (const load of Object.values(loaders)) load().catch(() => undefined);
  }, 1500);
}

export function LiveScreen({ send, ...props }: LiveProps & { send: Send }) {
  const [editing, setEditing] = useState(false);
  const { me, live } = props;
  // 이름을 고치는 동안 장면이 바뀌어도 쓰던 글자가 사라지지 않게, 다 고칠 때까지 이 칸을 그대로 둡니다.
  if (editing) {
    return (
      <section className="pl-screen pl-screen--center">
        <RenameForm me={me} send={send} onDone={() => setEditing(false)} />
      </section>
    );
  }
  const rename = () => setEditing(true);
  let scene: ReactNode;
  let key: string = live.show;
  switch (live.show) {
    case 'idle':
      scene = <HomeLive {...props} onRename={rename} />;
      break;
    case 'prize':
      key = `prize-${live.prize?.id}`;
      scene = <PrizeLive {...props} onRename={rename} />;
      break;
    case 'finale':
      scene = <FinaleLive {...props} />;
      break;
    case 'credits':
      scene = <CreditsLive {...props} />;
      break;
    case 'round': {
      key = `round-${live.round?.no}`;
      scene = live.round?.stage === 'setup' ? <IntroLive {...props} onRename={rename} /> : (game(props) ?? <HomeLive {...props} onRename={rename} />);
      break;
    }
  }
  return (
    <div className="lv" key={key}>
      <Suspense fallback={<div className="lv-loading" aria-label="중계를 불러오는 중" />}>{scene}</Suspense>
    </div>
  );
}

function game(props: LiveProps): ReactNode {
  const { round } = props.live;
  const my = props.mine.round;
  if (!round || !my) return null;
  // 장면과 내 것은 따로 도착하므로, 게임이 막 바뀐 순간에는 서로 다른 게임일 수 있습니다(곧 짝이 맞음).
  if (round.game === 'marathon' && my.game === 'marathon') return <MarathonLive {...props} round={round} my={my} />;
  if (round.game === 'door' && my.game === 'door') return <DoorLive {...props} round={round} my={my} />;
  if (round.game === 'nsec' && my.game === 'nsec') return <NsecLive {...props} round={round} my={my} />;
  if (round.game === 'lupi' && my.game === 'lupi') return <LupiLive {...props} round={round} my={my} />;
  if (round.game === 'plane' && my.game === 'plane') return <PlaneLive {...props} round={round} my={my} />;
  return <div className="lv-loading" aria-label="중계를 불러오는 중" />;
}

export default LiveScreen;
