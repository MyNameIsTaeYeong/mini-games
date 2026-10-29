// 벽 카드 배치. 카드가 늘어 칸 크기가 바뀌면 지금 보이는 자리에서 새 자리로 transform만 움직여(FLIP) 부드럽게 재배치합니다.
// 카드 크기 · 글자 크기는 벽 전체 CSS 변수로 한 번에 바꾸고, 위치는 카드마다 transform으로 둡니다.
import { FOLD_TEXT_MS, type DrawPlan } from './choreo.ts';
import type { Slot, WallLayout } from './layout.ts';

const MOVE_MS = 720;
const MOVE_EASE = 'cubic-bezier(0.22, 0.8, 0.24, 1)';
export const ENTER_DELAY_MS = 470; // 크게 떠 있던 카드가 거의 도착했을 때 벽 카드가 나타남

interface Visual {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
}

export class WallView {
  private els = new Map<string, HTMLElement>();
  private applied = new Map<string, Slot>();
  private box = { w: 0, h: 0 };
  private moves = new Map<string, Animation>();
  private folds: Animation[] = [];

  register(id: string, el: HTMLElement | null): void {
    if (el) this.els.set(id, el);
    else {
      this.els.delete(id);
      this.applied.delete(id);
      this.moves.delete(id);
    }
  }

  /**
   * ids 순서대로 layout 자리에 카드를 둡니다.
   * animate: 이미 있던 카드는 지금 보이는 자리에서 미끄러지듯 이동. enter: 새로 붙는 카드(도착 연출 끝)는 크게 떠 있던 카드가 거의 도착할 때 나타남
   */
  apply(container: HTMLElement, layout: WallLayout, ids: readonly string[], animate: boolean, enter: ReadonlySet<string>): void {
    // 1) 바꾸기 전에 지금 보이는 모습을 읽어 둠(움직이는 중이면 그 순간의 위치)
    const from = new Map<string, Visual>();
    if (animate) {
      for (const id of ids) {
        const el = this.els.get(id);
        const prev = this.applied.get(id);
        if (!el || !prev) continue;
        const moving = this.moves.get(id)?.playState === 'running';
        from.set(id, moving ? readVisual(el, this.box) : { ...prev });
      }
    }
    // 2) 칸 크기 · 글자 크기(모든 카드 공통)
    const s = container.style;
    s.setProperty('--pc-w', `${layout.w}px`);
    s.setProperty('--pc-h', `${layout.h}px`);
    s.setProperty('--pc-fs', `${layout.fs}px`);
    s.setProperty('--pc-pad', `${layout.pad}px`);
    s.setProperty('--pc-lines', String(layout.lines));
    s.setProperty('--pc-radius', `${layout.radius}px`);
    this.box = { w: layout.w, h: layout.h };
    // 3) 자리
    ids.forEach((id, i) => {
      const el = this.els.get(id);
      const slot = layout.slots[i];
      if (!el || !slot) return;
      const target = place(slot, layout.w, layout.h);
      el.style.transform = target;
      const prev = from.get(id);
      const old = this.applied.get(id);
      this.applied.set(id, slot);
      if (prev && old && (Math.abs(prev.cx - slot.cx) > 0.5 || Math.abs(prev.cy - slot.cy) > 0.5 || Math.abs(prev.w - slot.w) > 0.5 || Math.abs(prev.h - slot.h) > 0.5)) {
        this.moves.get(id)?.cancel();
        const anim = el.animate([{ transform: invert(prev, layout.w, layout.h) }, { transform: target }], { duration: MOVE_MS, easing: MOVE_EASE });
        this.moves.set(id, anim);
      } else if (!old && enter.has(id)) {
        // 투명도만 움직임(재배치 transform과 겹쳐도 자리가 튀지 않게)
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360, delay: ENTER_DELAY_MS, easing: 'ease-out', fill: 'backwards' });
      }
    });
  }

  /** 추첨: 카드마다 정해진 시각에 글자가 흐려지고, 캔버스가 종이를 넘겨받는 순간 숨김(새로고침해도 같은 시점부터) */
  fold(plan: DrawPlan, ids: readonly string[], t: number): void {
    this.unfold();
    ids.forEach((id, i) => {
      const el = this.els.get(id);
      const tr = plan.tracks[i];
      if (!el || !tr) return;
      this.moves.get(id)?.cancel();
      const text = el.firstElementChild as HTMLElement | null;
      if (text) this.folds.push(text.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FOLD_TEXT_MS, delay: tr.foldAt - t, fill: 'forwards', easing: 'ease-in' }));
      this.folds.push(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1, delay: tr.morphAt - t, fill: 'forwards' }));
    });
  }

  unfold(): void {
    for (const a of this.folds) a.cancel();
    this.folds = [];
  }
}

function place(slot: Slot, w: number, h: number): string {
  return `translate(${(slot.cx - w / 2).toFixed(2)}px, ${(slot.cy - h / 2).toFixed(2)}px) rotate(${slot.rot.toFixed(3)}deg) scale(1, 1)`;
}

/** 새 칸 크기(w×h) 요소가 예전 모습(v)과 똑같이 보이게 하는 transform */
function invert(v: Visual, w: number, h: number): string {
  return `translate(${(v.cx - w / 2).toFixed(2)}px, ${(v.cy - h / 2).toFixed(2)}px) rotate(${v.rot.toFixed(3)}deg) scale(${(v.w / w).toFixed(4)}, ${(v.h / h).toFixed(4)})`;
}

/** 움직이는 중인 카드의 지금 모습(계산된 transform 행렬을 위치 · 크기 · 회전으로 풀어냄) */
function readVisual(el: HTMLElement, box: { w: number; h: number }): Visual {
  const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
  const sx = Math.hypot(m.a, m.b);
  const sy = Math.hypot(m.c, m.d);
  return { cx: m.e + box.w / 2, cy: m.f + box.h / 2, w: box.w * sx, h: box.h * sy, rot: (Math.atan2(m.b, m.a) * 180) / Math.PI };
}
