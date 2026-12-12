import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
  ArrowRight,
  ChartNoAxesColumnIncreasing,
  Check,
  ChevronDown,
  Clock3,
  Headphones,
  Info,
  Layers,
  Music2,
  Play,
  Repeat2,
  UserRound,
  X,
} from "lucide-react";

import { coverUrl, playTrackById } from "~/mod/features/stats/playback";
import { isStatsEnabled } from "~/mod/features/stats/settings";
import { currentMonthPeriod, getAvailableMonths, getTrackMeta } from "~/mod/features/stats/store";
import type { ArtistStat, Bucket, HistoryDay, Period, Summary, TrackStat } from "~/mod/features/stats/types";
import { cn } from "@ui/lib/utils";
import { useGlassActiveLens } from "../../glass/use-active-lens";
import { EASE_IN, EASE_OUT, duration, distance, motionTime, retargetAnimation, subscribeMotion } from "../../../app-animations/motion";

import { Cover } from "./cover";
import { formatDuration, formatHoursLong, formatPlays, MONTH_NAMES, plural } from "./format";
import { useCountUp, usePlayback, useStatsSummary } from "./hooks";
import { MiniPlayer, useNativePlayerBar } from "./mini-player";
import "./stats.css";

const PERIOD_STORAGE_KEY = "ymMod.stats.period";
/** Сохраняем выбор «текущий месяц» словом, чтобы в следующем месяце открывался уже он */
const CURRENT_MONTH = "current-month";
const EXIT_TIME = 170;
const getExitTime = () => motionTime(EXIT_TIME);

type View = "overview" | "tracks" | "artists" | "history";

const VIEWS: Array<{ id: View; label: string; icon: ReactNode }> = [
  { id: "overview", label: "Обзор", icon: <ChartNoAxesColumnIncreasing /> },
  { id: "tracks", label: "Треки", icon: <Music2 /> },
  { id: "artists", label: "Исполнители", icon: <UserRound /> },
  { id: "history", label: "История", icon: <Clock3 /> },
];

const cssVars = (vars: Record<string, string | number>) => vars as CSSProperties;
const pad2 = (n: number) => String(n).padStart(2, "0");

function loadPeriod(): Period {
  try {
    const saved = localStorage.getItem(PERIOD_STORAGE_KEY);
    if (saved === "week" || saved === "month" || saved === "all") return saved;
    if (saved?.startsWith("month:") && getAvailableMonths().includes(saved.slice(6))) return saved as Period;
  } catch {}
  return currentMonthPeriod();
}

function savePeriod(period: Period) {
  try {
    localStorage.setItem(PERIOD_STORAGE_KEY, period === currentMonthPeriod() ? CURRENT_MONTH : period);
  } catch {}
}

function monthTitle(yearMonth: string): string {
  const [year, month] = yearMonth.split("-").map(Number) as [number, number];
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

function periodLabel(period: Period): string {
  if (period === "week") return "Последние 7 дней";
  if (period === "month") return "Последние 30 дней";
  if (period === "all") return "Всё время";
  return monthTitle(period.slice(6));
}

/** «за ноябрь», «за последние 7 дней» */
function periodCaption(period: Period): string {
  if (period === "week") return "за последние 7 дней";
  if (period === "month") return "за последние 30 дней";
  if (period === "all") return "за всё время";
  const [year, month] = period.slice(6).split("-").map(Number) as [number, number];
  const name = MONTH_NAMES[month - 1]!.toLowerCase();
  return year === new Date().getFullYear() ? `за ${name}` : `за ${name} ${year}`;
}

function Rise(props: { index: number; className?: string; children: ReactNode }) {
  return (
    <div className={cn("ymm-rise", props.className)} style={cssVars({ "--i": props.index })}>
      {props.children}
    </div>
  );
}

function AnimatedNumber(props: { value: number }) {
  const value = useCountUp(props.value, 1400);
  return <>{Math.round(value).toLocaleString("ru-RU")}</>;
}

function PlayingBars(props: { paused?: boolean; className?: string }) {
  return (
    <span className={cn("ymm-eq", props.className)} data-paused={!!props.paused} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

// ===================== Шапка: выбор периода =====================

function PeriodSelect(props: { period: Period; onChange: (period: Period) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const months = useMemo(() => getAvailableMonths(), [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const options: Array<Period | "sep"> = [
    "week",
    "month",
    "sep",
    ...months.map((m) => `month:${m}` as Period),
    "sep",
    "all",
  ];

  const choose = (next: Period) => {
    setOpen(false);
    if (next !== props.period) props.onChange(next);
  };

  return (
    <div ref={rootRef} className="ymm-select" data-open={open}>
      <button
        type="button"
        className="ymm-select-trigger yavibe-control"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span key={props.period} className="ymm-select-value">
          {periodLabel(props.period)}
        </span>
        <ChevronDown className="ymm-select-chevron" aria-hidden="true" />
      </button>

      {open && (
        <div className="ymm-select-menu yavibe-ui-panel" role="listbox" aria-label="Период">
          {options.map((option, i) =>
            option === "sep" ? (
              <div key={`sep${i}`} className="ymm-select-sep" />
            ) : (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={option === props.period}
                className="ymm-select-option"
                onClick={() => choose(option)}
              >
                {periodLabel(option)}
                {option === props.period && <Check className="size-4" aria-hidden="true" />}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

// ===================== Главная карточка: время и график =====================

/** Плавная кривая без выбросов ниже нуля (монотонная кубическая интерполяция) */
function monotonePath(points: Array<{ x: number; y: number }>): string {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) return `M${points[0]!.x},${points[0]!.y}`;

  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1]!.x - points[i]!.x);
    slope.push((points[i + 1]!.y - points[i]!.y) / (dx[i] || 1));
  }

  const tangent: number[] = new Array(n).fill(0);
  tangent[0] = slope[0]!;
  tangent[n - 1] = slope[n - 2]!;
  for (let i = 1; i < n - 1; i++) {
    const a = slope[i - 1]!;
    const b = slope[i]!;
    if (a * b <= 0) continue;
    tangent[i] = (3 * (dx[i - 1]! + dx[i]!)) / ((2 * dx[i]! + dx[i - 1]!) / a + (dx[i]! + 2 * dx[i - 1]!) / b);
  }

  let d = `M${points[0]!.x.toFixed(1)},${points[0]!.y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p = points[i]!;
    const q = points[i + 1]!;
    const h = dx[i]! / 3;
    d += ` C${(p.x + h).toFixed(1)},${(p.y + tangent[i]! * h).toFixed(1)} ${(q.x - h).toFixed(1)},${(q.y - tangent[i + 1]! * h).toFixed(1)} ${q.x.toFixed(1)},${q.y.toFixed(1)}`;
  }
  return d;
}

const CHART_HEIGHT = 84;
const CHART_TOP = 10;
const CHART_BOTTOM = 6;

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** График времени по дням: линия рисуется слева направо, наведение показывает точное значение */
function TimeChart(props: { buckets: Bucket[] }) {
  const { buckets } = props;
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const past = buckets.filter((bucket) => !bucket.future);
  const max = Math.max(1, ...past.map((bucket) => bucket.sec));
  const step = buckets.length > 1 ? width / (buckets.length - 1) : 0;
  const baseY = CHART_HEIGHT - CHART_BOTTOM;
  const points = past.map((bucket, i) => ({
    x: i * step,
    y: baseY - (bucket.sec / max) * (baseY - CHART_TOP),
  }));
  const line = width > 0 ? monotonePath(points) : "";
  const last = points[points.length - 1];
  const area = line && last ? `${line} L${last.x.toFixed(1)},${baseY} L0,${baseY} Z` : "";
  const live = buckets.length > past.length || buckets[buckets.length - 1]?.key.length === 10;

  const middle = Math.floor((buckets.length - 1) / 2);
  const labels = buckets.length > 2 ? [0, middle, buckets.length - 1] : buckets.map((_, i) => i);

  const onMove = (e: React.PointerEvent) => {
    if (!step || past.length === 0) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const index = Math.round((e.clientX - rect.left) / step);
    setHover(Math.max(0, Math.min(past.length - 1, index)));
  };

  const hovered = hover !== null ? past[hover] : undefined;
  const hoverPoint = hover !== null ? points[hover] : undefined;

  return (
    <div className="ymm-chart">
      <div
        ref={ref}
        className="ymm-chart-plot"
        style={{ height: CHART_HEIGHT }}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {width > 0 && (
          <svg width={width} height={CHART_HEIGHT} className="ymm-chart-svg" aria-hidden="true">
            <defs>
              <linearGradient id="ymm-chart-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--ymm-amber)" stopOpacity="0.27" />
                <stop offset="100%" stopColor="var(--ymm-amber)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <line x1="0" x2={width} y1={baseY + 0.5} y2={baseY + 0.5} className="ymm-chart-base" />
            {labels.map((i) => (
              <line key={i} x1={i * step} x2={i * step} y1={baseY - 3} y2={baseY + 4} className="ymm-chart-tick" />
            ))}
            <path d={area} fill="url(#ymm-chart-fill)" className="ymm-chart-area" />
            <path d={line} pathLength={1} className="ymm-chart-line" />
            {hoverPoint && (
              <g className="ymm-chart-cursor">
                <line x1={hoverPoint.x} x2={hoverPoint.x} y1={CHART_TOP - 6} y2={baseY} />
                <circle cx={hoverPoint.x} cy={hoverPoint.y} r="4.5" />
              </g>
            )}
            {live && last && !hoverPoint && (
              <g className="ymm-chart-now" style={cssVars({ "--x": `${last.x}px`, "--y": `${last.y}px` })}>
                <circle cx={last.x} cy={last.y} r="9" className="ymm-chart-now-ring" />
                <circle cx={last.x} cy={last.y} r="3.5" />
              </g>
            )}
          </svg>
        )}

        {hovered && hoverPoint && (
          <div
            className="ymm-chart-tip"
            style={{
              left: Math.max(70, Math.min(width - 70, hoverPoint.x)),
              top: Math.max(0, hoverPoint.y - 12),
            }}
          >
            <span>{hovered.title}</span>
            <b>{hovered.sec > 0 ? formatDuration(hovered.sec) : "тишина"}</b>
          </div>
        )}
      </div>

      <div className="ymm-chart-labels" aria-hidden="true">
        {labels.map((i, n) => (
          <span
            key={i}
            style={{ left: `${(i / Math.max(1, buckets.length - 1)) * 100}%` }}
            data-edge={n === 0 ? "start" : i === buckets.length - 1 ? "end" : undefined}
          >
            {buckets[i]?.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Главное число: часы крупно, минуты рядом. Единицы выбираются по итогу, чтобы разметка не прыгала во время счёта */
function BigTime(props: { totalSec: number }) {
  const value = Math.floor(useCountUp(props.totalSec, 1500));
  const { totalSec } = props;

  let big: number;
  let rest: string;
  if (totalSec >= 3600) {
    big = Math.floor(value / 3600);
    rest = `ч ${Math.floor((value % 3600) / 60)} мин`;
  } else if (totalSec >= 60) {
    big = Math.floor(value / 60);
    rest = "мин";
  } else {
    big = value;
    rest = "сек";
  }

  return (
    <div className="ymm-bigtime" role="img" aria-label={formatDuration(totalSec)}>
      <span className="ymm-bigtime-num" aria-hidden="true">
        {big}
      </span>
      <span className="ymm-bigtime-rest" aria-hidden="true">
        {rest}
      </span>
    </div>
  );
}

function DeltaPill(props: { summary: Summary }) {
  const { prevTotalSec, totalSec, compareLabel, compareHint } = props.summary;
  if (!prevTotalSec || !compareLabel) return null;
  const pct = Math.round(((totalSec - prevTotalSec) / prevTotalSec) * 100);
  const text =
    pct === 0
      ? `как и ${compareLabel.replace(/^к /, "по ")}`
      : `${pct > 0 ? "+" : "−"}${Math.abs(pct)}% ${compareLabel}`;

  return (
    <span className="ymm-delta" data-down={pct < 0} title={`${compareHint}: ${formatDuration(prevTotalSec)}`}>
      {text}
    </span>
  );
}

function HeroCard(props: { summary: Summary }) {
  const { summary } = props;
  const art = coverUrl(summary.favoriteTrack?.cover, 800);

  return (
    <section className="ymm-card yavibe-card ymm-hero">
      {art && (
        <div className="ymm-hero-art" aria-hidden="true">
          <img src={art} alt="" draggable={false} />
        </div>
      )}
      <div className="relative">
        <h3 className="ymm-card-title">
          <Headphones aria-hidden="true" />
          Время прослушивания
        </h3>
        <div className="ymm-hero-figure">
          <BigTime totalSec={summary.totalSec} />
          <DeltaPill summary={summary} />
        </div>
      </div>
      <TimeChart buckets={summary.buckets} />
    </section>
  );
}

function StatCard(props: { icon: ReactNode; label: string; value: number }) {
  return (
    <section className="ymm-card yavibe-card ymm-stat">
      <h3 className="ymm-card-title ymm-card-title-light">
        {props.icon}
        {props.label}
      </h3>
      <div className="ymm-stat-value">
        <AnimatedNumber value={props.value} />
      </div>
    </section>
  );
}

// ===================== Любимое =====================

function PlayCircle(props: {
  track: TrackStat;
  current: boolean;
  playing: boolean;
  onPlay: (track: TrackStat) => void;
}) {
  const active = props.current && props.playing;
  return (
    <button
      type="button"
      className="ymm-play"
      data-active={active}
      aria-label={active ? "Сейчас играет" : `Включить «${props.track.title}»`}
      onClick={() => props.onPlay(props.track)}
    >
      {active ? <PlayingBars /> : <Play aria-hidden="true" />}
    </button>
  );
}

function FavoriteTrackCard(props: {
  track: TrackStat;
  current: boolean;
  playing: boolean;
  onPlay: (track: TrackStat) => void;
}) {
  const { track } = props;
  return (
    <section className="ymm-card yavibe-card ymm-fav" style={cssVars({ "--tint": track.color ?? "#3a3f48" })}>
      <div className="ymm-fav-cover">
        <Cover src={coverUrl(track.cover, 400)} alt={track.title} className="size-full rounded-[14px]" />
        <PlayCircle track={track} current={props.current} playing={props.playing} onPlay={props.onPlay} />
      </div>
      <div className="ymm-fav-body">
        <p className="ymm-fav-label">Любимый трек</p>
        <h3 className="ymm-fav-title" title={track.title}>
          {track.title}
        </h3>
        <p className="ymm-fav-sub" title={track.artistNames.join(", ") || undefined}>
          {track.artistNames.join(", ") || "Неизвестный исполнитель"}
        </p>
        <p className="ymm-fav-meta">
          <Headphones aria-hidden="true" />
          <b>{Math.round(track.plays).toLocaleString("ru-RU")}</b>
          <span>{plural(Math.round(track.plays), "прослушивание", "прослушивания", "прослушиваний")}</span>
        </p>
      </div>
    </section>
  );
}

function FavoriteArtistCard(props: { artist: ArtistStat }) {
  const { artist } = props;
  const photo = coverUrl(artist.cover, 400);
  return (
    <section className="ymm-card yavibe-card ymm-artist">
      {photo && (
        <div className="ymm-artist-photo" aria-hidden="true">
          <img src={photo} alt="" draggable={false} />
        </div>
      )}
      <div className="ymm-artist-body">
        <p className="ymm-fav-label">Любимый исполнитель</p>
        <h3 className="ymm-fav-title" title={artist.name}>
          {artist.name}
        </h3>
        <p className="ymm-artist-time">
          <Headphones aria-hidden="true" />
          {formatHoursLong(artist.sec)} вместе
        </p>
        <p className="ymm-artist-note">В твоих наушниках чаще всех</p>
      </div>
    </section>
  );
}

// ===================== Списки =====================

function TrackRow(props: {
  track: TrackStat;
  rank: number;
  index: number;
  wide?: boolean;
  ratio?: number;
  current: boolean;
  playing: boolean;
  onPlay: (track: TrackStat) => void;
}) {
  const { track } = props;
  return (
    <li className="ymm-row" data-current={props.current} style={cssVars({ "--i": Math.min(props.index, 14) })}>
      <span className="ymm-row-rank">{pad2(props.rank)}</span>
      <button
        type="button"
        className="ymm-row-cover"
        aria-label={`Включить «${track.title}»`}
        onClick={() => props.onPlay(track)}
      >
        <Cover src={coverUrl(track.cover, 100)} alt="" className="size-full rounded-[8px]" />
        <span className="ymm-row-cover-over" aria-hidden="true">
          {props.current ? <PlayingBars paused={!props.playing} /> : <Play />}
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <div className="ymm-row-title">{track.title}</div>
        <div className="ymm-row-sub">{track.artistNames.join(", ") || "Неизвестный исполнитель"}</div>
      </div>
      {props.wide && (
        <>
          <div className="ymm-row-share" aria-hidden="true">
            <i style={cssVars({ "--w": `${Math.max(3, (props.ratio ?? 0) * 100)}%` })} />
          </div>
          <div className="ymm-row-time">{formatDuration(track.sec)}</div>
        </>
      )}
      <div className="ymm-row-plays" title={formatPlays(track.plays)}>
        <Headphones aria-hidden="true" />
        {track.plays.toLocaleString("ru-RU")}
      </div>
    </li>
  );
}

function RepeatCard(props: {
  tracks: TrackStat[];
  playingId: string | null;
  playing: boolean;
  onPlay: (track: TrackStat) => void;
  onAll: () => void;
}) {
  return (
    <section className="ymm-card yavibe-card ymm-list">
      <header className="ymm-list-head">
        <h3 className="ymm-card-title">
          <Repeat2 aria-hidden="true" />
          На повторе
        </h3>
        <button type="button" className="ymm-link" onClick={props.onAll}>
          Все треки
          <ArrowRight aria-hidden="true" />
        </button>
      </header>
      <ol className="ymm-rows">
        {props.tracks.map((track, i) => (
          <TrackRow
            key={track.id}
            track={track}
            rank={i + 1}
            index={i}
            current={props.playingId === track.id}
            playing={props.playing}
            onPlay={props.onPlay}
          />
        ))}
      </ol>
    </section>
  );
}

function ArtistTile(props: { artist: ArtistStat; rank: number; index: number }) {
  const { artist } = props;
  return (
    <li className="ymm-card yavibe-card ymm-tile" style={cssVars({ "--i": Math.min(props.index, 14) })}>
      <div className="ymm-tile-photo">
        <Cover round={false} src={coverUrl(artist.cover, 400)} alt="" className="size-full rounded-none" />
        <span className="ymm-tile-rank">{pad2(props.rank)}</span>
      </div>
      <div className="ymm-tile-body">
        <div className="ymm-tile-name" title={artist.name}>
          {artist.name}
        </div>
        <div className="ymm-tile-meta">
          <span>
            <Headphones aria-hidden="true" />
            {formatHoursLong(artist.sec)}
          </span>
          <span>{formatPlays(artist.plays)}</span>
        </div>
      </div>
    </li>
  );
}

// ===================== История =====================

const WEEKDAY = new Intl.DateTimeFormat("ru-RU", { weekday: "long" });
const DAY_MONTH = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });

function dayName(date: number): { title: string; sub: string } {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const diff = Math.round((today.getTime() - date) / 86_400_000);
  const weekday = WEEKDAY.format(date);
  if (diff === 0) return { title: "Сегодня", sub: DAY_MONTH.format(date) };
  if (diff === 1) return { title: "Вчера", sub: DAY_MONTH.format(date) };
  return { title: DAY_MONTH.format(date), sub: weekday };
}

const HISTORY_PAGE = 30;

function HistoryList(props: {
  days: HistoryDay[];
  playingId: string | null;
  playing: boolean;
  onPlay: (track: TrackStat) => void;
}) {
  const [limit, setLimit] = useState(HISTORY_PAGE);
  const maxSec = Math.max(1, ...props.days.map((day) => day.sec));
  let lastMonth = "";

  return (
    <div className="ymm-history">
      {props.days.slice(0, limit).map((day, i) => {
        const name = dayName(day.date);
        const month = day.key.slice(0, 7);
        const showMonth =
          month !== lastMonth && (lastMonth !== "" || props.days.some((d) => d.key.slice(0, 7) !== month));
        lastMonth = month;
        const more = day.trackCount - day.tracks.length;

        return (
          <div key={day.key} className="contents">
            {showMonth && <h4 className="ymm-history-month">{monthTitle(month)}</h4>}
            <section className="ymm-card yavibe-card ymm-day" style={cssVars({ "--i": Math.min(i, 12) })}>
              <div className="ymm-day-date">
                <b>{name.title}</b>
                <span>{name.sub}</span>
              </div>
              <ul className="ymm-day-covers">
                {day.tracks.map((track) => (
                  <li key={track.id}>
                    <button
                      type="button"
                      className="ymm-day-cover"
                      data-current={props.playingId === track.id}
                      title={`${track.title} · ${track.artistNames.join(", ")} · ${formatDuration(track.sec)}`}
                      onClick={() => props.onPlay(track)}
                    >
                      <Cover src={coverUrl(track.cover, 100)} alt={track.title} className="size-full rounded-[8px]" />
                      <span className="ymm-row-cover-over" aria-hidden="true">
                        {props.playingId === track.id ? <PlayingBars paused={!props.playing} /> : <Play />}
                      </span>
                    </button>
                  </li>
                ))}
                {more > 0 && <li className="ymm-day-more">+{more}</li>}
              </ul>
              <div className="ymm-day-total">
                <b>{formatDuration(day.sec)}</b>
                <span>
                  {day.plays} {plural(day.plays, "прослушивание", "прослушивания", "прослушиваний")}
                </span>
                <i className="ymm-day-bar" style={cssVars({ "--w": `${(day.sec / maxSec) * 100}%` })} />
              </div>
            </section>
          </div>
        );
      })}
      {props.days.length > limit && (
        <button type="button" className="ymm-more" onClick={() => setLimit((value) => value + HISTORY_PAGE)}>
          Показать ещё
        </button>
      )}
    </div>
  );
}

// ===================== Разделы =====================

type ViewProps = {
  summary: Summary;
  playingId: string | null;
  playing: boolean;
  onPlay: (track: TrackStat) => void;
  onView: (view: View) => void;
};

function OverviewView(props: ViewProps) {
  const { summary } = props;
  return (
    <div className="ymm-overview">
      <Rise index={0} className="ymm-area-hero">
        <HeroCard summary={summary} />
      </Rise>
      <div className="ymm-area-stats">
        <Rise index={1}>
          <StatCard
            icon={<ChartNoAxesColumnIncreasing aria-hidden="true" />}
            label="Прослушиваний"
            value={summary.totalPlays}
          />
        </Rise>
        <Rise index={2}>
          <StatCard icon={<Layers aria-hidden="true" />} label="Уникальных треков" value={summary.uniqueTracks} />
        </Rise>
      </div>
      {summary.favoriteTrack && (
        <Rise index={3} className="ymm-area-fav">
          <FavoriteTrackCard
            track={summary.favoriteTrack}
            current={props.playingId === summary.favoriteTrack.id}
            playing={props.playing}
            onPlay={props.onPlay}
          />
        </Rise>
      )}
      {summary.favoriteArtist && (
        <Rise index={4} className="ymm-area-artist">
          <FavoriteArtistCard artist={summary.favoriteArtist} />
        </Rise>
      )}
      {summary.topTracks.length > 0 && (
        <Rise index={5} className="ymm-area-list">
          <RepeatCard
            tracks={summary.topTracks.slice(0, 5)}
            playingId={props.playingId}
            playing={props.playing}
            onPlay={props.onPlay}
            onAll={() => props.onView("tracks")}
          />
        </Rise>
      )}
    </div>
  );
}

function TracksView(props: ViewProps) {
  const { topTracks } = props.summary;
  const max = topTracks[0]?.plays ?? 1;
  if (topTracks.length === 0) return <Quiet text="Названия треков ещё загружаются" />;
  return (
    <Rise index={0}>
      <section className="ymm-card yavibe-card ymm-list">
        <ol className="ymm-rows">
          {topTracks.map((track, i) => (
            <TrackRow
              key={track.id}
              wide
              track={track}
              rank={i + 1}
              index={i}
              ratio={track.plays / max}
              current={props.playingId === track.id}
              playing={props.playing}
              onPlay={props.onPlay}
            />
          ))}
        </ol>
      </section>
    </Rise>
  );
}

function ArtistsView(props: ViewProps) {
  const { topArtists } = props.summary;
  if (topArtists.length === 0) return <Quiet text="Информация об исполнителях ещё загружается" />;
  return (
    <ol className="ymm-tiles">
      {topArtists.map((artist, i) => (
        <ArtistTile key={artist.id} artist={artist} rank={i + 1} index={i} />
      ))}
    </ol>
  );
}

function Quiet(props: { text: string }) {
  return <p className="ymm-quiet">{props.text}</p>;
}

function EmptyState(props: { collecting: boolean; anyData: boolean }) {
  let title = "Пока здесь тихо";
  let text = "Включи музыку, и статистика начнёт копиться. Прослушивание засчитывается после 30 секунд.";

  if (!props.collecting && !props.anyData) {
    title = "Сбор статистики выключен";
    text = "Включи его в меню мода, в разделе «Статистика прослушиваний».";
  } else if (props.anyData) {
    title = "За этот период тишина";
    text = "Выбери другой период справа сверху или включи что-нибудь послушать.";
  }

  return (
    <div className="ymm-empty">
      <Rise index={0}>
        <span className="ymm-empty-icon" aria-hidden="true">
          <Headphones />
        </span>
      </Rise>
      <Rise index={1}>
        <h3 className="ymm-heading text-[28px]">{title}</h3>
      </Rise>
      <Rise index={2}>
        <p className="max-w-md text-[15px] text-[var(--ymm-muted)]">{text}</p>
      </Rise>
    </div>
  );
}

const HEADINGS: Record<View, { title: string; sub: (summary: Summary, period: Period) => string }> = {
  overview: { title: "Твоя музыка в цифрах", sub: () => "" },
  tracks: {
    title: "Треки",
    sub: (s, p) =>
      `${s.uniqueTracks.toLocaleString("ru-RU")} ${plural(s.uniqueTracks, "трек", "трека", "треков")} ${periodCaption(p)}`,
  },
  artists: {
    title: "Исполнители",
    sub: (s, p) =>
      `${s.uniqueArtists.toLocaleString("ru-RU")} ${plural(s.uniqueArtists, "исполнитель", "исполнителя", "исполнителей")} ${periodCaption(p)}`,
  },
  history: {
    title: "История",
    sub: (s, p) => `${s.activeDays} ${plural(s.activeDays, "день", "дня", "дней")} с музыкой ${periodCaption(p)}`,
  },
};

// ===================== Боковая панель =====================

function SideNav(props: { view: View; onChange: (view: View) => void }) {
  const rail = useGlassActiveLens<HTMLElement>(props.view);
  return (
    <nav ref={rail} className="ymm-nav" aria-label="Разделы статистики">
      {VIEWS.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-label={item.label}
          className="ymm-nav-item"
          aria-current={item.id === props.view ? "page" : undefined}
          onClick={() => props.onChange(item.id)}
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

/** Низ боковой панели: что играет сейчас, а если ничего - как идёт сбор статистики */
function SideFoot(props: { since: number; collecting: boolean }) {
  const playback = usePlayback();
  const meta = playback?.trackId ? getTrackMeta(playback.trackId) : undefined;

  if (meta && playback?.trackId) {
    return (
      <div className="ymm-side-foot">
        <Cover src={coverUrl(meta.c, 100)} alt="" className="size-10 rounded-full" />
        <div className="min-w-0 flex-1">
          <div className="ymm-side-foot-title">{meta.t}</div>
          <div className="ymm-side-foot-sub">
            {playback.playing ? <PlayingBars className="ymm-eq-sm" /> : null}
            {playback.playing ? "Сейчас играет" : "На паузе"}
          </div>
        </div>
      </div>
    );
  }

  const since = props.since
    ? `с ${new Date(props.since).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })}`
    : "ещё нет данных";

  return (
    <div className="ymm-side-foot">
      <span className="ymm-side-dot" data-on={props.collecting} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="ymm-side-foot-title">{props.collecting ? "Статистика собирается" : "Сбор выключен"}</div>
        <div className="ymm-side-foot-sub">{since}</div>
      </div>
    </div>
  );
}

// ===================== Панель =====================

function PanelContent(props: { closing: boolean; onClose: () => void }) {
  const { closing, onClose } = props;
  const [period, setPeriod] = useState<Period>(loadPeriod);
  const [view, setView] = useState<View>("overview");
  const { summary, anyData } = useStatsSummary(period);
  const playback = usePlayback();
  const nativePlayerBar = useNativePlayerBar();
  const rootRef = useRef<HTMLDivElement>(null);
  const motionRef = useRef<Animation | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const collecting = isStatsEnabled();
  const heading = HEADINGS[view];
  const subtitle = heading.sub(summary, period);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    motionRef.current = retargetAnimation(root, motionRef.current,
      { opacity: closing ? 1 : 0, translate: closing ? "0 0" : `0 ${distance(7)}px` },
      { opacity: closing ? 0 : 1, translate: closing ? `0 ${distance(4)}px` : "0 0" },
      { duration: duration(closing ? EXIT_TIME : 235), easing: closing ? EASE_IN : EASE_OUT,
        fill: "both", id: "yavibe-statistics-surface" });
  }, [closing]);

  useLayoutEffect(() => () => {
    motionRef.current?.cancel();
    motionRef.current = null;
  }, []);

  // Забираем фокус для клавиатуры и возвращаем его, когда панель закрывается
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    rootRef.current?.focus({ preventScroll: true });
    return () => previous?.focus?.({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || closing) return;
      // Открытый список периодов закрывается сам, панель остаётся
      if (rootRef.current?.querySelector('.ymm-select[data-open="true"]')) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [closing, onClose]);

  const changePeriod = (next: Period) => {
    setPeriod(next);
    savePeriod(next);
  };

  const changeView = (next: View) => {
    setView(next);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const handlePlay = (track: TrackStat) => {
    if (playTrackById(track.id, track.albumId)) return;
    toast.error("Плеер ещё не готов", { description: "Подожди немного и попробуй снова" });
  };

  const viewProps: ViewProps = {
    summary,
    playingId: playback?.trackId ?? null,
    playing: !!playback?.playing,
    onPlay: handlePlay,
    onView: changeView,
  };

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label="Статистика прослушиваний"
      tabIndex={-1}
      data-closing={closing}
      inert={closing}
      data-dock={!nativePlayerBar}
      className="ymm-stats-root yavibe-page yavibe-ui-theme fixed inset-x-0 z-[99980] flex overflow-hidden outline-none"
      style={{
        top: "0px",
        // Родную панель плеера оставляем открытой. Там, где её нет («Моя волна»), панель доходит до низа
        // и показывает свой мини-плеер
        bottom: nativePlayerBar ? "calc(var(--player-bar-height, 5rem) + var(--gap-between-contents, 0.75rem))" : "0px",
      }}
    >
      <div className="ymm-backdrop" aria-hidden="true" />

      <aside className="ymm-side">
        <div className="ymm-brand" aria-label="На репите">
          <span className="ymm-brand-full">на репите</span>
          <span className="ymm-brand-short">н</span>
          <i>.</i>
        </div>
        <SideNav view={view} onChange={changeView} />
        <SideFoot since={summary.since} collecting={collecting} />
      </aside>

      <div className="ymm-main">
        <header className="ymm-head yavibe-section-head">
          <div key={view} className="ymm-head-text">
            <h2 className="ymm-heading ymm-head-title yavibe-section-title">{heading.title}</h2>
            {subtitle && <p className="ymm-head-sub">{subtitle}</p>}
          </div>
          <div className="ymm-head-actions">
            <PeriodSelect period={period} onChange={changePeriod} />
            <button type="button" aria-label="Закрыть статистику" className="ymm-close yavibe-control" onClick={onClose}>
              <X aria-hidden="true" />
            </button>
          </div>
        </header>

        <div ref={scrollRef} className="ymm-scroll">
          <div className="ymm-content">
            {!collecting && anyData && (
              <div className="ymm-banner">
                <Info aria-hidden="true" />
                Сбор статистики выключен, новые прослушивания не учитываются
              </div>
            )}

            {summary.hasData ? (
              <div key={`${view}:${period}`} className="ymm-view">
                {view === "overview" && <OverviewView {...viewProps} />}
                {view === "tracks" && <TracksView {...viewProps} />}
                {view === "artists" && <ArtistsView {...viewProps} />}
                {view === "history" && (
                  <HistoryList
                    days={summary.history}
                    playingId={viewProps.playingId}
                    playing={viewProps.playing}
                    onPlay={handlePlay}
                  />
                )}
              </div>
            ) : (
              <EmptyState key={period} collecting={collecting} anyData={anyData} />
            )}
          </div>
        </div>
      </div>

      {!nativePlayerBar && <MiniPlayer />}
    </div>
  );
}

/** Полноэкранная панель статистики. Сама следит за анимацией появления и ухода */
export function StatsPanel(props: { open: boolean; onClose: () => void }) {
  const [rendered, setRendered] = useState(props.open);
  const [closing, setClosing] = useState(false);
  const exitTime = useSyncExternalStore(subscribeMotion, getExitTime);

  useEffect(() => {
    if (props.open) {
      setRendered(true);
      setClosing(false);
      return;
    }

    if (!rendered) return;

    if (!exitTime) {
      setRendered(false);
      return;
    }

    setClosing(true);
    const timer = setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, exitTime + 24);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open, exitTime]);

  if (!rendered) return null;

  return createPortal(<PanelContent closing={closing} onClose={props.onClose} />, document.body);
}
