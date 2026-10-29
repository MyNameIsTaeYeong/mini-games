// 발표용 화면 — 2. 소수의 문(스페어 게임: 카드 뒤집기)
// 두 개의 문이 이 장면의 얼굴입니다. 적은 쪽 문에만 빛이 들어오고, 많은 쪽 문은 어두워집니다.
import type { ReactNode } from 'react';
import type { ScreenDoor } from '../../../../shared/types.ts';
import type { SceneProps } from '../types.ts';
import { CardsStage } from './CardsStage.tsx';
import { DoorFinal } from './DoorFinal.tsx';
import { DoorLobby } from './DoorLobby.tsx';
import { DoorQuestion } from './DoorQuestion.tsx';
import { DoorSurvivors } from './DoorSurvivors.tsx';
import './door.css';

export default function DoorScene({ view, round }: SceneProps<ScreenDoor>) {
  let body: ReactNode;
  switch (round.stage) {
    case 'setup':
    case 'entry':
    case 'ready':
      body = <DoorLobby key="lobby" view={view} round={round} />;
      break;
    case 'question':
    case 'closed':
    case 'counts':
      // 같은 문항 동안은 문을 그대로 두고 상태만 바꿉니다.
      body = <DoorQuestion key={`q-${round.questionNo}`} round={round} />;
      break;
    case 'survivors':
      body = <DoorSurvivors key={`s-${round.questionNo}`} round={round} />;
      break;
    case 'cards':
      body = <CardsStage key="cards" view={view} round={round} />;
      break;
    case 'final':
      body = <DoorFinal key="final" view={view} round={round} />;
      break;
  }
  return <div className="door-scene">{body}</div>;
}
