const { BrowserWindow } = require("electron");
const { Client } = require("@xhayper/discord-rpc");

// Discord Rich Presence.
// Состояние плеера опрашивается раз в секунду, а в Discord уходит только когда что-то поменялось:
// другой трек, пауза/воспроизведение или перемотка. Discord сам рисует полосу прогресса и секунды
// по startTimestamp/endTimestamp, поэтому слать обновление каждую секунду не нужно.

const CLIENT_ID = "1283109459463377011";
const POLL_INTERVAL_MS = 1000;
// Минимальный промежуток между запросами в Discord: защищает от лимитов при быстром переключении треков
const MIN_UPDATE_INTERVAL_MS = 1500;
// Насколько должна сдвинуться позиция, чтобы считать это перемоткой
const SEEK_THRESHOLD_MS = 2500;
const REQUEST_TIMEOUT_MS = 8000;
const STATE_TIMEOUT_MS = 3000;
const RECONNECT_MIN_MS = 3000;
const RECONNECT_MAX_MS = 30000;

let client = null;
let ready = false;
let connecting = false;
let reconnectTimer = null;
let reconnectDelay = RECONNECT_MIN_MS;

// Что сейчас показано в Discord: { cleared: true } или { key, startMs }
let shown = null;
let lastRequestAt = 0;
let ticking = false;
// Новые поля активности (ссылка на трек, что показывать в статусе). Если Discord их не примет - отключаем
let useExtendedFields = true;
let extendedTimeouts = 0;
let preferredWindowId = null;

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message || "timeout")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
}

async function destroyClient() {
  const old = client;
  client = null;
  ready = false;
  shown = null;
  if (!old) return;
  try {
    old.removeAllListeners();
  } catch (e) {}
  try {
    await withTimeout(old.destroy(), 3000);
  } catch (e) {}
}

// Одно подключение на всё приложение. Старое закрывается перед созданием нового,
// иначе Discord продолжает показывать трек от "забытого" подключения
async function connect() {
  if (connecting) return;
  connecting = true;

  try {
    await destroyClient();

    const instance = new Client({ clientId: CLIENT_ID });
    client = instance;

    instance.on("ready", () => {
      if (client !== instance) return;
      ready = true;
      shown = null;
      reconnectDelay = RECONNECT_MIN_MS;
      console.log("[DISCORD RPC] Подключено:", instance.user?.username);
      tick();
    });

    instance.on("disconnected", () => {
      if (client !== instance) return;
      console.log("[DISCORD RPC] Отключено");
      ready = false;
      shown = null;
      scheduleReconnect();
    });

    instance.on("error", (e) => console.warn("[DISCORD RPC] Ошибка:", e?.message ?? e));

    try {
      await instance.login();
    } catch (e) {
      if (client === instance) {
        ready = false;
        scheduleReconnect();
      }
    }
  } finally {
    connecting = false;
  }
}

async function forceReconnect(reason) {
  console.warn("[DISCORD RPC] Переподключение:", reason);
  await destroyClient();
  scheduleReconnect();
}

// Состояние плеера из окна приложения (window.__getPlayerState из src/mod/features/discord-RPC/discordRPC.ts)
async function getPlayerState() {
  const windows = BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed());
  windows.sort((a, b) => (a.id === preferredWindowId ? -1 : b.id === preferredWindowId ? 1 : 0));

  for (const win of windows) {
    try {
      const state = await withTimeout(
        win.webContents.executeJavaScript(
          "typeof window.__getPlayerState === 'function' ? window.__getPlayerState() : null",
        ),
        STATE_TIMEOUT_MS,
        "renderer timeout",
      );
      if (state) {
        preferredWindowId = win.id;
        return state;
      }
    } catch (e) {}
  }
  return null;
}

// Discord принимает строки длиной от 2 до 128 символов
function fitText(value, fallback) {
  let text = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) text = String(fallback ?? "").trim();
  if (text.length > 128) text = text.slice(0, 127) + "…";
  while (text.length < 2) text += "⠀";
  return text;
}

function coverUrl(coverUri, size) {
  if (!coverUri) return undefined;
  return "https://" + String(coverUri).replace(/^https?:\/\//, "").replaceAll("%%", `${size}x${size}`);
}

function buildActivity(state) {
  if (!state || !state.enabled || !state.track || !state.playing) return null;

  const track = state.track;
  const title = track.version ? `${track.title} (${track.version})` : track.title;
  const artists = Array.isArray(track.artists) ? track.artists.filter(Boolean).join(", ") : "";

  const durationSec = Number(state.duration) > 0 ? Number(state.duration) : Number(track.durationMs) / 1000 || 0;
  const positionSec = Math.max(0, Number(state.position) || 0);
  const rate = Number.isFinite(state.rate) && state.rate > 0 ? state.rate : 1;
  const durationMs = Math.round(durationSec * 1000 / rate);
  const elapsedMs = positionSec * 1000 / rate;
  const positionMs = Math.round(durationMs > 0 ? Math.min(elapsedMs, durationMs) : elapsedMs);
  const startMs = Date.now() - positionMs;

  const trackUrl =
    track.albumId != null
      ? `https://music.yandex.ru/album/${track.albumId}/track/${track.id}`
      : `https://music.yandex.ru/track/${track.id}`;

  const activity = {
    type: 2, // "Слушает"
    details: fitText(title, "Без названия"),
    state: fitText(artists, "Яндекс Музыка"),
    startTimestamp: startMs,
    instance: false,
    buttons: [{ label: "🎵 Открыть", url: trackUrl }],
  };

  // Полоса прогресса с секундами "1:23 / 3:45" появляется, когда заданы и начало, и конец
  if (durationMs > 0) activity.endTimestamp = startMs + durationMs;

  const cover = coverUrl(track.coverUri, 400);
  if (cover) {
    activity.largeImageKey = cover;
    if (track.albumTitle) activity.largeImageText = fitText(track.albumTitle);
  }

  if (useExtendedFields) {
    activity.statusDisplayType = 2; // в списке участников: "Слушает <название трека>"
    activity.detailsUrl = trackUrl;
  }

  return { key: `${track.id}|${title}|${artists}|${durationMs}|${rate}|${state.showModButton ? 1 : 0}`, startMs, activity };
}

async function apply(desired) {
  if (!ready || !client?.user) return;

  const now = Date.now();
  if (now - lastRequestAt < MIN_UPDATE_INTERVAL_MS) return; // повторим на следующем тике с актуальным состоянием

  if (!desired) {
    if (shown?.cleared) return;
    lastRequestAt = now;
    await withTimeout(client.user.clearActivity(), REQUEST_TIMEOUT_MS, "clearActivity timeout");
    shown = { cleared: true };
    return;
  }

  const changed =
    !shown || shown.cleared || shown.key !== desired.key || Math.abs(shown.startMs - desired.startMs) > SEEK_THRESHOLD_MS;
  if (!changed) return;

  lastRequestAt = now;
  try {
    await withTimeout(client.user.setActivity(desired.activity), REQUEST_TIMEOUT_MS, "setActivity timeout");
  } catch (e) {
    if (String(e?.message).includes("timeout")) {
      // Если Discord молча не отвечает на активность с новыми полями, после двух таймаутов подряд шлём без них
      if (useExtendedFields && ++extendedTimeouts >= 2) {
        console.warn("[DISCORD RPC] Discord не отвечает на активность с дополнительными полями, отключаем их");
        useExtendedFields = false;
      }
      throw e;
    }
    if (useExtendedFields) {
      // Старый клиент Discord может не знать новые поля - пробуем без них
      console.warn("[DISCORD RPC] Discord отклонил активность, отключаем дополнительные поля:", e?.message ?? e);
      useExtendedFields = false;
      lastRequestAt = 0;
      return;
    }
    throw e;
  }
  extendedTimeouts = 0;
  shown = { key: desired.key, startMs: desired.startMs };
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    if (!ready || !client?.user) return;
    const state = await getPlayerState();
    // Окно не ответило (например, занято): оставляем то, что уже показано, без мигания статуса
    if (!state) return;
    await apply(buildActivity(state));
  } catch (e) {
    const message = String(e?.message ?? e);
    console.warn("[DISCORD RPC]", message);
    // Discord перестал отвечать на запросы: подключение считаем сломанным
    if (message.includes("timeout")) await forceReconnect(message);
  } finally {
    ticking = false;
  }
}

connect();
setInterval(tick, POLL_INTERVAL_MS);
