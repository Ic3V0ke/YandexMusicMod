// Мини-плеер внизу панели статистики. Нужен на странице «Моя волна»: там приложение не рисует нижнюю панель
// плеера, и без него под открытой статистикой торчал кусок страницы
import { useEffect, useState, type CSSProperties } from "react";
import { Pause, Play, SkipBack, SkipForward } from "lucide-react";

import {
  coverUrl,
  readNowPlaying,
  seekTo,
  skipNext,
  skipPrevious,
  togglePlayback,
  type NowPlaying,
} from "~/mod/features/stats/playback";

import { Cover } from "./cover";

const NATIVE_PLAYER_BAR = 'section[data-test-id="PLAYERBAR_DESKTOP"]';

/** Есть ли сейчас на странице родная нижняя панель плеера */
export function useNativePlayerBar(): boolean {
  const [present, setPresent] = useState(() => !!document.querySelector(NATIVE_PLAYER_BAR));

  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setPresent(!!document.querySelector(NATIVE_PLAYER_BAR));
    };
    const observer = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(check);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    check();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  return present;
}

function sameNow(a: NowPlaying | null, b: NowPlaying | null) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.playing === b.playing &&
    a.title === b.title &&
    a.cover === b.cover &&
    Math.abs(a.position - b.position) < 0.2 &&
    a.duration === b.duration
  );
}

function useNowPlaying(): NowPlaying | null {
  const [now, setNow] = useState<NowPlaying | null>(() => readNowPlaying());

  useEffect(() => {
    const id = setInterval(() => {
      const next = readNowPlaying();
      setNow((prev) => (sameNow(prev, next) ? prev : next));
    }, 250);
    return () => clearInterval(id);
  }, []);

  return now;
}

function clock(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export function MiniPlayer() {
  const now = useNowPlaying();
  // Пока ползунок тянут, позиция из плеера его не дёргает
  const [dragValue, setDragValue] = useState<number | null>(null);

  const duration = now?.duration ?? 0;
  const position = dragValue ?? now?.position ?? 0;
  const percent = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
  const playing = !!now?.playing;

  const commitSeek = () => {
    if (dragValue === null) return;
    seekTo(dragValue);
    setDragValue(null);
  };

  return (
    <div
      className="ymm-dock"
      role="region"
      aria-label="Плеер"
      data-playing={playing}
      data-empty={!now}
      style={{ "--p": `${percent}%` } as CSSProperties}
    >
      <input
        className="ymm-dock-seek"
        type="range"
        min={0}
        max={Math.max(1, Math.round(duration))}
        step={1}
        value={Math.round(position)}
        disabled={!now || duration <= 0}
        aria-label="Перемотка"
        aria-valuetext={`${clock(position)} из ${clock(duration)}`}
        onChange={(e) => setDragValue(Number(e.currentTarget.value))}
        onPointerUp={commitSeek}
        onKeyUp={commitSeek}
        onBlur={commitSeek}
      />

      <div className="ymm-dock-track">
        <span className="ymm-dock-cover">
          <Cover src={coverUrl(now?.cover, 100)} alt="" className="size-full rounded-[11px]" />
          <span className="ymm-dock-eq" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </span>
        <span className="ymm-dock-text">
          <span className="ymm-dock-title" title={now?.title}>
            {now?.title ?? "Сейчас ничего не играет"}
          </span>
          <span className="ymm-dock-sub" title={now?.artists || undefined}>
            {now ? now.artists || "Неизвестный исполнитель" : "Включи трек, и он появится здесь"}
          </span>
        </span>
      </div>

      <div className="ymm-dock-controls">
        <button
          type="button"
          className="ymm-dock-skip"
          aria-label="Предыдущий трек"
          disabled={!now}
          onClick={() => skipPrevious()}
        >
          <SkipBack aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ymm-dock-play"
          aria-label={playing ? "Пауза" : "Играть"}
          disabled={!now}
          onClick={() => togglePlayback()}
        >
          {/* key перезапускает анимацию смены значка */}
          {playing ? <Pause key="pause" aria-hidden="true" /> : <Play key="play" aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="ymm-dock-skip"
          aria-label="Следующий трек"
          disabled={!now}
          onClick={() => skipNext()}
        >
          <SkipForward aria-hidden="true" />
        </button>
      </div>

      <div className="ymm-dock-time" aria-hidden="true">
        {now && duration > 0 ? (
          <>
            <b>{clock(position)}</b>
            <i>/</i>
            {clock(duration)}
          </>
        ) : null}
      </div>
    </div>
  );
}
