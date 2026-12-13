// 마라톤 타임라인 받기. 출발할 때 한 번만 받아 두면 그 뒤로는 통신이 끊겨도 경기가 끝까지 이어집니다.
import { useEffect, useState } from 'react';
import type { LiveMarathon, RaceFile } from '../../../shared/types.ts';
import { prepareRace, type RaceData } from '../../screen/scenes/marathon/timeline.ts';

export interface LoadedRace {
  url: string;
  data: RaceData;
  names: string[]; // 줄 순서
}

const files = new Map<string, Promise<RaceFile>>();

async function load(url: string): Promise<RaceFile> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`race ${res.status}`);
      return (await res.json()) as RaceFile;
    } catch (err) {
      if (attempt >= 8) throw err;
      await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
    }
  }
}

export function useRace(race: LiveMarathon['race']): LoadedRace | null {
  const [loaded, setLoaded] = useState<LoadedRace | null>(null);
  const url = race?.url;
  const startAt = race?.startAt ?? 0;
  useEffect(() => {
    if (!url) return;
    let alive = true;
    let job = files.get(url);
    if (!job) {
      job = load(url);
      files.set(url, job);
      job.catch(() => files.delete(url)); // 끝내 못 받았으면 다음에 다시
    }
    job.then(
      (file) => alive && setLoaded({ url, data: prepareRace({ ...file, startAt }), names: file.names }),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [url, startAt]);
  return loaded && loaded.url === url ? loaded : null;
}
