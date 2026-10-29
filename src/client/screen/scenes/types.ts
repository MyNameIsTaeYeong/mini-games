import type { ScreenView } from '../../../shared/types.ts';

/** 장면 컴포넌트가 받는 값. round는 게임별 뷰(ScreenMarathon 등), 게임이 아닌 장면은 null */
export interface SceneProps<R = null> {
  view: ScreenView;
  round: R;
}
