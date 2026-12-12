import { getTrackMeta, getProgress, isPlaying } from "~/mod/features/utils/player";
import { getSonata } from "~/mod/features/stats/playback";
import { getPlayback } from "~/mod/features/lyrics/playback";
import { timeLab } from "../time-lab";

let isRpcEnabled = true;
let showModButton = true;

type RpcTrack = {
  id: string;
  title: string;
  version: string;
  artists: string[];
  albumId: number | string | null;
  albumTitle: string;
  coverUri: string;
  durationMs: number;
};

type RpcState = {
  enabled: boolean;
  showModButton: boolean;
  track: RpcTrack | null;
  playing: boolean;
  /** Позиция и длительность в секундах */
  position: number;
  duration: number;
  rate: number;
};

type PlayerState = Omit<RpcState, "enabled" | "showModButton" | "rate">;

function toRpcTrack(meta: any): RpcTrack | null {
  if (!meta?.id || meta.title === "Промокод Upgrade") return null;

  const artists = Array.from((meta.artists ?? []) as ArrayLike<any>)
    .filter((artist) => artist && !artist.composer)
    .map((artist) => String(artist.name ?? "").trim())
    .filter(Boolean);
  const album = meta.albums?.[0];
  const albumId = album?.id ?? meta.albumId ?? null;

  return {
    id: String(meta.id).split(":")[0]!,
    title: String(meta.title ?? "").trim(),
    version: String(meta.version ?? "").trim(),
    artists,
    albumId: albumId != null && albumId !== "" ? albumId : null,
    albumTitle: String(album?.title ?? "").trim(),
    coverUri: String(meta.coverUri ?? album?.coverUri ?? ""),
    durationMs: Number(meta.durationMs) || 0,
  };
}

// Основной источник: контроллер плеера (Sonata). Он обновляется и когда окно свёрнуто или скрыто в трей,
// и не требует обхода всего дерева React на каждом опросе
function readFromSonata(): PlayerState | null {
  const sonata = getSonata();
  const state = sonata?.state;
  if (!state) return null;

  const meta = state.queueState?.currentEntity?.value?.entity?.data?.meta;
  const status = state.playerState?.status?.value;
  const progress = state.playerState?.progress?.value;

  if (!meta?.id) return { track: null, playing: false, position: 0, duration: 0 };

  const track = toRpcTrack(meta);
  let duration = Number(progress?.duration) > 0 ? Number(progress.duration) : track ? track.durationMs / 1000 : 0;
  let position = Number(progress?.position) || 0;

  // Самая точная позиция - у самого <audio>: она идёт, даже когда интерфейс не перерисовывается.
  // Берём её, только если длительность элемента совпадает с текущим треком
  try {
    const audio = getPlayback();
    if (audio?.canSeek && audio.duration > 0 && (!duration || Math.abs(audio.duration - duration) < 3)) {
      position = audio.position;
      duration = audio.duration;
    }
  } catch {}

  return {
    track,
    playing: status === "playing",
    position,
    duration,
  };
}

// Запасной вариант: состояние из React fiber панели плеера
function readFromFiber(): PlayerState | null {
  const trackMeta = getTrackMeta();
  if (trackMeta.isErr()) {
    return trackMeta.error === "upgrade_promocode" ? { track: null, playing: false, position: 0, duration: 0 } : null;
  }

  const progress = getProgress();
  const playing = isPlaying();
  if (progress.isErr() || playing.isErr()) return null;

  return {
    track: toRpcTrack(trackMeta.value),
    playing: playing.value,
    position: progress.value.position,
    duration: progress.value.duration,
  };
}

// Функция для получения состояния плеера из окна приложения. Её раз в секунду вызывает main процесс - src\mod\features\utils\discordRPC.js
window.__getPlayerState = (): RpcState => {
  let player: PlayerState | null = null;

  try {
    player = readFromSonata();
  } catch (e) {
    console.warn("[discordRPC] не удалось прочитать состояние плеера", e);
  }

  if (!player) {
    try {
      player = readFromFiber();
    } catch {}
  }

  return {
    enabled: isRpcEnabled,
    showModButton,
    rate: timeLab.getProcessing().clock?.rate ?? 1,
    ...(player ?? { track: null, playing: false, position: 0, duration: 0 }),
  };
};

window.yandexMusicMod.onStorageChanged((key: string, value: any) => {
  if (key === "discordRPC/enabled") isRpcEnabled = value !== false;
  if (key === "discordRPC/showModButton") showModButton = value !== false;
});

(async () => {
  isRpcEnabled = (await window.yandexMusicMod.getStorageValue("discordRPC/enabled")) === false ? false : true;
  showModButton = (await window.yandexMusicMod.getStorageValue("discordRPC/showModButton")) === false ? false : true;
})();
