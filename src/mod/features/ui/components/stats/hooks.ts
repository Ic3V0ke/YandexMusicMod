import { useEffect, useMemo, useRef, useState } from "react";

import { readPlaybackSnapshot, type PlaybackSnapshot } from "~/mod/features/stats/playback";
import { getSummary, subscribe } from "~/mod/features/stats/store";
import type { Period, Summary } from "~/mod/features/stats/types";

import { prefersReducedMotion } from "./format";

/** Плавный счётчик: при смене цели едет от текущего значения к новому */
export function useCountUp(target: number, duration = 1500): number {
  const [value, setValue] = useState(0);
  const valueRef = useRef(0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      valueRef.current = target;
      setValue(target);
      return;
    }

    const from = valueRef.current;
    // Небольшие приращения (идёт прослушивание) не должны растягиваться на полторы секунды
    const time = Math.abs(target - from) < 90 ? 500 : duration;
    const start = performance.now();
    let raf = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / time);
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      const next = from + (target - from) * eased;
      valueRef.current = next;
      setValue(next);
      if (t < 1) raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return value;
}

/** Сводка статистики за период. Обновляется, когда собираются новые данные */
export function useStatsSummary(period: Period): { summary: Summary; anyData: boolean } {
  const [version, setVersion] = useState(0);

  useEffect(() => subscribe(() => setVersion((v) => v + 1)), []);

  return useMemo(() => {
    const summary = getSummary(period);
    const anyData = period === "all" ? summary.hasData : getSummary("all").hasData;
    return { summary, anyData };
  }, [period, version]);
}

/** Что сейчас играет в плеере. Опрашиваем раз в секунду, пока панель открыта */
export function usePlayback(): PlaybackSnapshot | null {
  const [snapshot, setSnapshot] = useState<PlaybackSnapshot | null>(() => readPlaybackSnapshot());

  useEffect(() => {
    const id = setInterval(() => {
      const next = readPlaybackSnapshot();
      setSnapshot((prev) =>
        prev?.trackId === next?.trackId && prev?.playing === next?.playing ? prev : next,
      );
    }, 1000);
    return () => clearInterval(id);
  }, []);

  return snapshot;
}
