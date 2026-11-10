// Типы статистики прослушиваний

/** Метаданные трека (короткие ключи, чтобы занимать меньше места в localStorage) */
export type TrackMeta = {
  /** Название (вместе с версией) */
  t: string;
  /** Айди исполнителей (без various и composer) */
  a: string[];
  /** Основной альбом, нужен чтобы запустить трек */
  al?: number;
  /** Шаблон обложки с "%%" */
  c?: string;
  /** Длительность в секундах */
  d?: number;
  /** Средний цвет обложки "#rrggbb" */
  col?: string;
  /** Не музыка (подкаст, аудиокнига): идёт в часы, но не в топы */
  k?: 1;
  /** Загрузить метаданные не удалось (трек удалён или недоступен) */
  x?: 1;
};

export type ArtistMeta = {
  /** Имя */
  n: string;
  /** Шаблон обложки с "%%" */
  c?: string;
};

export type StatsMeta = {
  v: 1;
  /** Когда начали собирать статистику (мс) */
  since: number;
  tracks: Record<string, TrackMeta>;
  artists: Record<string, ArtistMeta>;
};

/** [засчитанные прослушивания, секунды] */
export type DayEntry = [plays: number, sec: number];

/** День (YYYY-MM-DD) -> трек -> значения */
export type StatsMonth = Record<string, Record<string, DayEntry>>;

/** Календарный месяц: "month:2026-11" */
export type MonthPeriod = `month:${string}`;

/** Последние 7 дней, последние 30 дней, календарный месяц или всё время */
export type Period = "week" | "month" | "all" | MonthPeriod;

export type TrackStat = {
  id: string;
  title: string;
  artistIds: string[];
  artistNames: string[];
  albumId: number | undefined;
  cover: string | undefined;
  color: string | undefined;
  plays: number;
  sec: number;
};

export type ArtistStat = {
  id: string;
  name: string;
  cover: string | undefined;
  plays: number;
  sec: number;
};

export type Bucket = {
  key: string;
  label: string;
  title: string;
  sec: number;
  /** День ещё не наступил (календарный месяц, который идёт сейчас) */
  future?: boolean;
};

/** Один день в истории: сколько играла музыка и что именно */
export type HistoryDay = {
  key: string;
  date: number;
  sec: number;
  plays: number;
  tracks: TrackStat[];
  /** Сколько разных треков было за день, включая не попавшие в tracks */
  trackCount: number;
};

export type Summary = {
  period: Period;
  hasData: boolean;
  totalSec: number;
  totalPlays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  activeDays: number;
  topTracks: TrackStat[];
  topArtists: ArtistStat[];
  favoriteTrack: TrackStat | undefined;
  favoriteArtist: ArtistStat | undefined;
  buckets: Bucket[];
  /** Время за такой же предыдущий период, null если сравнивать не с чем */
  prevTotalSec: number | null;
  /** «к прошлой неделе», «к октябрю» */
  compareLabel: string;
  /** С каким отрезком сравниваем: «1–8 октября» */
  compareHint: string;
  /** Дни периода с музыкой, от последнего к первому */
  history: HistoryDay[];
  /** Когда начали собирать статистику (мс), 0 если данных ещё нет */
  since: number;
};

/** Объект прослушивания из POST /plays */
export type PlayObject = {
  playId?: string;
  trackId?: string | number;
  generativeStreamId?: string;
  albumId?: string | number;
  totalPlayedSeconds?: number;
  trackLengthSeconds?: number;
  changeReason?: string;
};
