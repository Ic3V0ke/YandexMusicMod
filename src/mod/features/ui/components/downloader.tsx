import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";

import { getTrackMeta } from "~/mod/features/utils/player";
import {
  getAlbumTracks,
  getArtistTracks,
  getPlaylistTracks,
  getTrackDownloadInfo,
  getTracksInfo,
  QualityEnum,
} from "~/mod/features/utils/api";
import { getLyricsForDownload, type DownloadLyrics } from "~/mod/features/utils/track-lyrics";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Button } from "@ui/components/ui/button";
import { If } from "@ui/components/ui/if";
import { Progress } from "@ui/components/ui/progress";
import { SwitchRow } from "@ui/components/ui/switch-row";
import { toast } from "sonner";
import { Alert } from "@ui/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui/components/ui/select";

import { Info, FolderOpen, Folder, Download, Square } from "lucide-react";
import * as Sentry from "@sentry/react";

enum pageTypeEnum {
  OTHER,
  ARTIST,
  PLAYLIST,
  ALBUM,
}

const qualityLabels: Record<QualityEnum, string> = {
  [QualityEnum.LOSSLESS]: "Максимальное",
  [QualityEnum.NQ]: "Среднее",
  [QualityEnum.LQ]: "Низкое",
};

// Если в выбранном качестве трек недоступен, пробуем качество ниже
const QUALITY_FALLBACK: Record<QualityEnum, QualityEnum[]> = {
  [QualityEnum.LOSSLESS]: [QualityEnum.LOSSLESS, QualityEnum.NQ, QualityEnum.LQ],
  [QualityEnum.NQ]: [QualityEnum.NQ, QualityEnum.LQ],
  [QualityEnum.LQ]: [QualityEnum.LQ],
};

const EMBED_LYRICS_KEY = "downloader/embedLyrics";
const SAVE_LRC_KEY = "downloader/saveLrc";

/** Пауза между треками, чтобы не упираться в лимиты Яндекса */
const BETWEEN_TRACKS_MS = 600;
/** Попыток на один трек (каждая со свежей ссылкой) */
const TRACK_ATTEMPTS = 3;
const TRACK_RETRY_DELAYS_MS = [3000, 8000];
/** После стольких ошибок подряд делаем длинную паузу: похоже на ограничение со стороны Яндекса */
const FAILS_BEFORE_COOLDOWN = 3;
const COOLDOWN_MS = 45_000;
/** Пауза перед повторным проходом по трекам, которые не скачались */
const SECOND_PASS_DELAY_MS = 15_000;
/** Страховка на случай, если main процесс не ответил совсем */
const IPC_SAFETY_TIMEOUT_MS = 10 * 60 * 1000;
const TRACKS_INFO_CHUNK = 50;

type TrackOutcome =
  | { status: "downloaded"; lyrics: boolean }
  | { status: "skipped" }
  | { status: "cancelled" }
  | { status: "failed"; reason: string; retry: boolean };

type FailedTrack = { track: any; title: string; reason: string; retry: boolean };

type Counters = { downloaded: number; skipped: number; failed: number; lyrics: number };

const emptyCounters = (): Counters => ({ downloaded: 0, skipped: 0, failed: 0, lyrics: 0 });

function trackTitle(track: any): string {
  const artists = Array.isArray(track?.artists) ? track.artists.map((a: any) => a.name).join(", ") : "";
  return artists ? `${artists} - ${track?.title ?? ""}` : String(track?.title ?? track?.id ?? "трек");
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Превышено время ожидания (${label})`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function Downloader() {
  const [downloadType, setDownloadType] = useState(pageTypeEnum.OTHER);
  const [downloadQuality, setDownloadQuality] = useState(QualityEnum.LOSSLESS);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadStatusText, setDownloadStatusText] = useState("");
  const [downloadDetailText, setDownloadDetailText] = useState("");
  const [counters, setCounters] = useState<Counters>(emptyCounters);
  const [downloadFolderPath, setDownloadFolderPath] = useState<string | null>(null);
  const [embedLyrics, setEmbedLyrics] = useState(true);
  const [saveLrc, setSaveLrc] = useState(false);
  const downloadCancelledRef = useRef(false);

  // Load saved settings on component mount
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const savedPath = await window.yandexMusicMod.getStorageValue("downloadFolderPath");
        if (savedPath) setDownloadFolderPath(savedPath);
        setEmbedLyrics((await window.yandexMusicMod.getStorageValue(EMBED_LYRICS_KEY)) === false ? false : true);
        setSaveLrc((await window.yandexMusicMod.getStorageValue(SAVE_LRC_KEY)) === true);
      } catch (error) {
        console.warn("Failed to load downloader settings:", error);
      }
    };
    loadSettings();
  }, []);

  // Save download folder path when it changes
  const saveDownloadPath = async (path: string | null) => {
    try {
      await window.yandexMusicMod.setStorageValue("downloadFolderPath", path);
      setDownloadFolderPath(path);
    } catch (error) {
      console.error("Failed to save download folder path:", error);
      toast.error("Не удалось сохранить путь к папке");
    }
  };

  // Handle folder selection
  const handleSelectFolder = async () => {
    try {
      const result = await window.yandexMusicMod.selectDownloadFolder();
      if (result.success && result.path) {
        await saveDownloadPath(result.path);
        toast.success("Папка для загрузки выбрана", {
          description: result.path,
        });
      }
    } catch (error) {
      console.error("Failed to select folder:", error);
      toast.error("Не удалось выбрать папку");
    }
  };

  // Handle opening folder
  const handleOpenFolder = async () => {
    if (!downloadFolderPath) {
      toast.warning("Папка не выбрана");
      return;
    }

    try {
      const result = await window.yandexMusicMod.openFolder(downloadFolderPath);
      if (!result.success) {
        toast.error("Не удалось открыть папку", {
          description: result.error || "Неизвестная ошибка",
        });
      }
    } catch (error) {
      console.error("Failed to open folder:", error);
      toast.error("Не удалось открыть папку");
    }
  };

  const pageType = window.location.href.includes("/artist")
    ? pageTypeEnum.ARTIST
    : window.location.href.includes("/playlists")
      ? pageTypeEnum.PLAYLIST
      : window.location.href.includes("/album")
        ? pageTypeEnum.ALBUM
        : pageTypeEnum.OTHER;

  useEffect(() => {
    setDownloadType(pageType);
  }, [pageType]);

  const urlParams = new URLSearchParams(window.location.search);

  const collectionId =
    pageType === pageTypeEnum.ARTIST
      ? urlParams.get("artistId")
      : pageType === pageTypeEnum.ALBUM
        ? urlParams.get("albumId")
        : pageType === pageTypeEnum.PLAYLIST
          ? urlParams.get("playlistUuid")
          : null;

  const getTrackMetaQuery = useQuery({
    queryKey: ["player-test-track-meta"],
    queryFn: async () => {
      const data = getTrackMeta();
      if (data.isErr()) throw data.error;
      return data.value;
    },
    enabled: true,
    retry: false,
    staleTime: 500,
    refetchInterval: 500,
  });

  const isCancelled = () => downloadCancelledRef.current;

  // Ожидание, которое прерывается кнопкой "Стоп"
  async function pause(ms: number) {
    const until = Date.now() + ms;
    while (Date.now() < until && !isCancelled()) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(250, until - Date.now())));
    }
  }

  async function countdown(ms: number, text: (secondsLeft: number) => string) {
    const until = Date.now() + ms;
    while (Date.now() < until && !isCancelled()) {
      setDownloadDetailText(text(Math.ceil((until - Date.now()) / 1000)));
      await pause(Math.min(1000, until - Date.now()));
    }
  }

  async function loadTracksInfo(trackIds: string[]): Promise<any[] | null> {
    const tracks: any[] = [];

    for (let i = 0; i < trackIds.length; i += TRACKS_INFO_CHUNK) {
      if (isCancelled()) return null;
      setDownloadStatusText(`Получение информации о треках ${Math.min(i + TRACKS_INFO_CHUNK, trackIds.length)} / ${trackIds.length}`);
      setDownloadProgress((i / trackIds.length) * 100);

      const chunk = trackIds.slice(i, i + TRACKS_INFO_CHUNK);
      let lastError = "";

      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await pause(2000 * attempt);
        if (isCancelled()) return null;

        const result = await getTracksInfo(chunk, true);
        if (result.isOk()) {
          tracks.push(...result.value);
          lastError = "";
          break;
        }
        lastError = result.error;
        console.error("[Downloader] get tracks info", result.error);
      }

      if (lastError) {
        toast.error("Не удалось получить информацию о треках", {
          description: `Треки ${i + 1}–${i + chunk.length} из ${trackIds.length}: ${lastError}`,
        });
        return null;
      }

      await pause(300);
    }

    return tracks;
  }

  async function getDownloadInfo(track: any, quality: QualityEnum) {
    let lastError = { message: "не удалось получить ссылку", retryable: true };

    for (const q of QUALITY_FALLBACK[quality]) {
      const info = await getTrackDownloadInfo(String(track.id), q, isCancelled);
      if (info.isOk()) return { ok: true as const, info: info.value };
      lastError = info.error;
      // Временная ошибка (лимит, сеть) не связана с качеством: понижать его бессмысленно
      if (info.error.retryable || isCancelled()) break;
    }

    return { ok: false as const, error: lastError };
  }

  async function processTrack(
    track: any,
    quality: QualityEnum,
    options: { embedLyrics: boolean; saveLrc: boolean },
    onStep: (text: string) => void,
  ): Promise<TrackOutcome> {
    if (track.available === false) {
      return { status: "failed", reason: "трек недоступен в Яндекс Музыке", retry: false };
    }

    // Трек уже есть в папке - не качаем второй раз
    try {
      const existsResult = await window.yandexMusicMod.trackExists(track, downloadFolderPath || "");
      if (existsResult?.exists) return { status: "skipped" };
    } catch {}

    // Текст ищем параллельно с получением ссылки
    let lyricsPromise: Promise<DownloadLyrics | null> | null = null;
    const getLyrics = () => {
      if (!options.embedLyrics) return Promise.resolve(null);
      lyricsPromise ??= getLyricsForDownload(track).catch(() => null);
      return lyricsPromise;
    };
    getLyrics();

    let lastReason = "";

    for (let attempt = 0; attempt < TRACK_ATTEMPTS; attempt++) {
      if (isCancelled()) return { status: "cancelled" };

      if (attempt > 0) {
        onStep(`Повтор ${attempt + 1} из ${TRACK_ATTEMPTS}: ${lastReason}`);
        await pause(TRACK_RETRY_DELAYS_MS[attempt - 1] ?? 8000);
        if (isCancelled()) return { status: "cancelled" };
      }

      onStep("Получение ссылки…");
      const info = await getDownloadInfo(track, quality);
      if (!info.ok) {
        lastReason = info.error.message;
        if (!info.error.retryable) return { status: "failed", reason: lastReason, retry: false };
        continue;
      }

      onStep(options.embedLyrics ? "Поиск текста песни…" : "Скачивание…");
      const lyrics = await getLyrics();
      if (isCancelled()) return { status: "cancelled" };

      onStep("Скачивание…");
      let result;
      try {
        result = await withTimeout(
          window.yandexMusicMod.downloadTrack(info.info, track, downloadFolderPath || "", {
            lyrics,
            saveLrc: options.saveLrc,
          }),
          IPC_SAFETY_TIMEOUT_MS,
          "скачивание",
        );
      } catch (error: any) {
        window.yandexMusicMod.cancelDownloads?.();
        lastReason = String(error?.message ?? error);
        continue;
      }

      if (result?.ok) {
        if (result.skipped) return { status: "skipped" };
        Sentry.metrics.count("tracks_downloaded", 1);
        return { status: "downloaded", lyrics: !!result.lyrics };
      }
      if (result?.cancelled) return { status: "cancelled" };

      lastReason = result?.error || "неизвестная ошибка";
      console.error("[Downloader] error while downloading track", track, lastReason);
      if (result?.retryable === false) return { status: "failed", reason: lastReason, retry: false };
    }

    return { status: "failed", reason: lastReason || "неизвестная ошибка", retry: true };
  }

  async function downloadTracks(trackIds: string[], quality: QualityEnum) {
    const tracks = await loadTracksInfo(trackIds);
    if (!tracks || isCancelled()) return;

    console.log("[Downloader] tracks info", tracks);

    const options = { embedLyrics, saveLrc };
    const total = tracks.length;
    const stats = emptyCounters();
    const update = () => setCounters({ ...stats });
    update();

    let failed: FailedTrack[] = [];
    let consecutiveFails = 0;

    const runPass = async (list: any[], passLabel: string) => {
      const passFailed: FailedTrack[] = [];

      for (let i = 0; i < list.length; i++) {
        if (isCancelled()) return passFailed;

        const track = list[i]!;
        const title = trackTitle(track);
        setDownloadStatusText(`${passLabel}${i + 1} / ${list.length}: ${title}`);
        setDownloadProgress((i / list.length) * 100);
        setDownloadDetailText("");

        const outcome = await processTrack(track, quality, options, setDownloadDetailText);

        if (outcome.status === "cancelled") return passFailed;

        if (outcome.status === "failed") {
          passFailed.push({ track, title, reason: outcome.reason, retry: outcome.retry });
          stats.failed++;
          update();
          setDownloadDetailText(`Не удалось: ${outcome.reason}`);

          if (outcome.retry) consecutiveFails++;
          if (consecutiveFails >= FAILS_BEFORE_COOLDOWN && i < list.length - 1) {
            await countdown(
              COOLDOWN_MS,
              (s) => `Несколько ошибок подряд — похоже, Яндекс ограничил скорость. Продолжим через ${s} сек`,
            );
            consecutiveFails = 0;
          }
        } else {
          consecutiveFails = 0;
          if (outcome.status === "skipped") stats.skipped++;
          if (outcome.status === "downloaded") {
            stats.downloaded++;
            if (outcome.lyrics) stats.lyrics++;
          }
          update();
        }

        await pause(BETWEEN_TRACKS_MS);
      }

      return passFailed;
    };

    failed = await runPass(tracks, "Скачивание ");

    // Второй проход: временные ошибки (лимиты, сеть) часто проходят через несколько секунд
    const retryList = failed.filter((item) => item.retry);
    if (retryList.length > 0 && total > 1 && !isCancelled()) {
      setDownloadStatusText(`Повторная попытка для ${retryList.length} трек(ов)`);
      await countdown(SECOND_PASS_DELAY_MS, (s) => `Начнём через ${s} сек`);

      if (!isCancelled()) {
        stats.failed -= retryList.length;
        update();
        const stillFailed = await runPass(
          retryList.map((item) => item.track),
          "Повтор ",
        );
        failed = [...failed.filter((item) => !item.retry), ...stillFailed];
        stats.failed = failed.length;
        update();
      }
    }

    setDownloadProgress(100);

    if (isCancelled()) {
      toast.info("Загрузка остановлена", {
        description: `Скачано: ${stats.downloaded}, уже были в папке: ${stats.skipped}`,
      });
      return;
    }

    const summary = [
      `Скачано: ${stats.downloaded}`,
      embedLyrics ? `с текстом: ${stats.lyrics}` : null,
      `уже были в папке: ${stats.skipped}`,
      `не удалось: ${failed.length}`,
    ]
      .filter(Boolean)
      .join(", ");

    if (failed.length > 0) {
      const list = failed
        .slice(0, 5)
        .map((item) => `• ${item.title} — ${item.reason}`)
        .join("\n");
      const more = failed.length > 5 ? `\n…и ещё ${failed.length - 5}` : "";
      console.warn("[Downloader] не удалось скачать:", failed);
      if (total === 1) {
        toast.error("Не удалось скачать трек", {
          description: `${failed[0]!.title}: ${failed[0]!.reason}`,
          duration: 15000,
        });
      } else {
        toast.warning("Загрузка завершена с ошибками", {
          description: <div style={{ whiteSpace: "pre-line" }}>{`${summary}\n${list}${more}`}</div>,
          duration: 20000,
        });
      }
    } else if (total > 1) {
      toast.success("Загрузка завершена", { description: summary, duration: 10000 });
    } else if (stats.downloaded === 1) {
      toast.success("Трек скачан", { description: trackTitle(tracks[0]) });
    } else if (stats.skipped === 1) {
      toast.info("Трек уже есть в папке", { description: trackTitle(tracks[0]) });
    }
  }

  async function collectTrackIds(): Promise<string[] | null> {
    switch (downloadType) {
      case pageTypeEnum.OTHER: {
        const id = getTrackMetaQuery.data?.id;
        return id ? [String(id)] : null;
      }
      case pageTypeEnum.ALBUM:
      case pageTypeEnum.ARTIST:
      case pageTypeEnum.PLAYLIST: {
        if (!collectionId) return null;
        setDownloadStatusText("Получение списка треков…");
        const loader =
          downloadType === pageTypeEnum.ALBUM
            ? getAlbumTracks
            : downloadType === pageTypeEnum.ARTIST
              ? getArtistTracks
              : getPlaylistTracks;
        const trackIds = await loader(collectionId);
        if (trackIds.isErr()) {
          toast.error("Не удалось получить список треков", { description: trackIds.error });
          return null;
        }
        return trackIds.value.map(String);
      }
      default:
        toast.error("Неизвестный тип загрузки");
        return null;
    }
  }

  async function downloadButtonClick() {
    if (isDownloading) {
      downloadCancelledRef.current = true;
      setDownloadStatusText("Остановка…");
      setDownloadDetailText("");
      window.yandexMusicMod.cancelDownloads?.();
      return;
    }

    downloadCancelledRef.current = false;
    setIsDownloading(true);
    setDownloadProgress(0);
    setDownloadStatusText("");
    setDownloadDetailText("");
    setCounters(emptyCounters());

    try {
      const trackIds = await collectTrackIds();
      if (trackIds && trackIds.length > 0 && !isCancelled()) {
        await downloadTracks(trackIds, downloadQuality);
      } else if (trackIds && trackIds.length === 0) {
        toast.warning("Здесь нет треков для загрузки");
      }
    } catch (error: any) {
      // Любая непредвиденная ошибка не должна оставлять загрузчик в состоянии "качаю"
      console.error("[Downloader] unexpected error", error);
      toast.error("Загрузка прервана из-за ошибки", { description: String(error?.message ?? error) });
    } finally {
      downloadCancelledRef.current = false;
      setIsDownloading(false);
      setDownloadStatusText("");
      setDownloadDetailText("");
      setDownloadProgress(0);
    }
  }

  return (
    <ExpandableCard
      title="Скачать треки"
      subtitle="Трек, альбом, плейлист или артист целиком"
      badge={isDownloading ? <span className="font-mono">{Math.round(downloadProgress)}%</span> : undefined}
      icon={<Download />}
      opened={true}
    >
      <div className="flex flex-col gap-5 pt-2 px-3">
        <If condition={isDownloading}>
          <div className="flex flex-col gap-2">
            <span className="text-sm text-foreground text-center break-words">{downloadStatusText}</span>
            <Progress value={downloadProgress} />
            <If condition={!!downloadDetailText}>
              <span className="text-xs text-muted-foreground text-center break-words">{downloadDetailText}</span>
            </If>
            <span className="text-xs text-muted-foreground text-center font-mono">
              скачано {counters.downloaded} · уже были {counters.skipped} · ошибки {counters.failed}
              {embedLyrics ? ` · с текстом ${counters.lyrics}` : ""}
            </span>
          </div>
        </If>

        <div className="flex flex-col gap-1.5">
          <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Скачать</span>
          <Select
            value={downloadType.toString()}
            onValueChange={(value) => setDownloadType(parseInt(value, 10))}
            disabled={isDownloading}
          >
            <SelectTrigger className="text-foreground w-full">
              <SelectValue className="text-foreground" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={pageTypeEnum.OTHER.toString()}>Текущий трек</SelectItem>

              <If condition={pageType === pageTypeEnum.ALBUM}>
                <SelectItem value={pageTypeEnum.ALBUM.toString()}>Весь альбом</SelectItem>
              </If>
              <If condition={pageType === pageTypeEnum.PLAYLIST}>
                <SelectItem value={pageTypeEnum.PLAYLIST.toString()}>Весь плейлист</SelectItem>
              </If>
              <If condition={pageType === pageTypeEnum.ARTIST}>
                <SelectItem value={pageTypeEnum.ARTIST.toString()}>Все треки артиста</SelectItem>
              </If>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Качество</span>
          <Select
            value={downloadQuality}
            onValueChange={(value) => setDownloadQuality(value as QualityEnum)}
            disabled={isDownloading}
          >
            <SelectTrigger className="text-foreground w-full">
              <SelectValue className="text-foreground" />
            </SelectTrigger>
            <SelectContent>
              {Object.values(QualityEnum).map((quality) => (
                <SelectItem key={quality} value={quality}>
                  {qualityLabels[quality]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col">
          <SwitchRow
            id="downloader-embed-lyrics"
            label="Добавлять текст песни в файл"
            checked={embedLyrics}
            disabled={isDownloading}
            onCheckedChange={(value) => {
              setEmbedLyrics(value);
              window.yandexMusicMod.setStorageValue(EMBED_LYRICS_KEY, value);
            }}
          />
          <If condition={embedLyrics}>
            <SwitchRow
              id="downloader-save-lrc"
              label="Сохранять синхронизированный текст отдельным .lrc"
              checked={saveLrc}
              disabled={isDownloading}
              onCheckedChange={(value) => {
                setSaveLrc(value);
                window.yandexMusicMod.setStorageValue(SAVE_LRC_KEY, value);
              }}
            />
          </If>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Папка для загрузки</span>
          <div
            className="flex h-12 min-w-0 items-center gap-2.5 rounded-[14px] bg-secondary px-3.5 font-mono text-xs text-foreground/85"
            title={downloadFolderPath || undefined}
          >
            <Folder className="size-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{downloadFolderPath || "Папка не выбрана"}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="yavibe-control" onClick={handleSelectFolder} disabled={isDownloading}>
            <Folder />
            Выбрать папку
          </Button>
          <Button variant="outline" className="yavibe-control" onClick={handleOpenFolder} disabled={!downloadFolderPath}>
            <FolderOpen />
            Открыть папку
          </Button>
        </div>

        <Button
          variant="default"
          size="lg"
          className="ymd-download-action w-full"
          disabled={
            !isDownloading &&
            (!getTrackMetaQuery.isSuccess || !getTrackMetaQuery.data?.id) &&
            downloadType === pageTypeEnum.OTHER
          }
          onClick={downloadButtonClick}
        >
          {isDownloading ? <Square className="fill-current" /> : <Download />}
          {isDownloading ? "Стоп" : "Скачать"}
        </Button>

        <Alert variant="default" className="cursor-default">
          <Info />
          <div className="text-sm text-muted-foreground">
            Для загрузки всех треков артиста, плейлиста или альбома - откройте соответствующую страницу. Если Яндекс
            ограничит скорость, загрузка подождёт и продолжит сама, а неудачные треки попробует ещё раз в конце.
          </div>
        </Alert>
      </div>
    </ExpandableCard>
  );
}
