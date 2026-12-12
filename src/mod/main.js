const electron = require("electron");
const fs = require("fs");
const path = require("path");
const process = require("process");
const sanitize = require("sanitize-filename");
const axios = require("axios");
require("./playback-trace-store.cjs").install(electron);

// ffmpeg-static (либа которая бандлит бинарники ffmpeg)
const pathToFfmpeg = require("ffmpeg-static").replaceAll("app.asar", "app.asar.unpacked");
const { exec } = require("child_process");
console.log("bundled ffmpeg binary path:", pathToFfmpeg);

const appFolder = electron.app.getPath("userData");
const settingsFilePath = path.join(appFolder, "mod_settings.json");
const defaultDownloadPath = path.join(appFolder, "Downloads");

// Создание папки для хранения настроек пользователя
fs.mkdir(appFolder, { recursive: true }, (err) => {
  if (err) return console.error(err);
  console.log("mod_settings directory created successfully!");
});

// Создание папки для загрузки треков
fs.mkdir(defaultDownloadPath, { recursive: true }, (err) => {
  if (err) return console.error(err);
  console.log("Default download directory created successfully!");
});

if (!fs.existsSync(settingsFilePath)) {
  // Initialize settings with default download path on first run
  const initialSettings = {
    downloadFolderPath: defaultDownloadPath,
  };
  fs.writeFileSync(settingsFilePath, JSON.stringify(initialSettings, null, 2));
} else {
  try {
    const settings = JSON.parse(fs.readFileSync(settingsFilePath, "utf8"));
    // Set default download path if not already set
    if (!settings.downloadFolderPath) {
      settings.downloadFolderPath = defaultDownloadPath;
      fs.writeFileSync(settingsFilePath, JSON.stringify(settings, null, 2));
    }
  } catch (e) {
    // If settings file is corrupted, recreate with defaults
    const initialSettings = {
      downloadFolderPath: defaultDownloadPath,
    };
    fs.writeFileSync(settingsFilePath, JSON.stringify(initialSettings, null, 2));
  }
}

// window API - запрос настроек пользователя
electron.ipcMain.handle("yandexMusicMod.getStorageValue", (_ev, key) => {
  const settings = fs.readFileSync(settingsFilePath, "utf8") || "{}";
  const parsed = JSON.parse(settings);
  return parsed[key] !== undefined ? parsed[key] : null;
});

// window API - установка настроек пользователя
electron.ipcMain.on("yandexMusicMod.setStorageValue", (_ev, key, value) => {
  const settings = JSON.parse(fs.readFileSync(settingsFilePath, "utf8"));
  settings[key] = value;
  fs.writeFileSync(settingsFilePath, JSON.stringify(settings, null, 2));

  electron.BrowserWindow.getAllWindows().forEach((window) =>
    window.webContents.send("yandexMusicMod.storageValueUpdated", key, value),
  );
});

// window API - выбор папки для загрузки треков
electron.ipcMain.handle("yandexMusicMod.selectDownloadFolder", async (_ev) => {
  const result = await electron.dialog.showOpenDialog({
    properties: ["openDirectory"],
    title: "Выберите папку для загрузки треков",
  });

  if (result.canceled || !result.filePaths.length) {
    return { success: false, path: null };
  }

  return { success: true, path: result.filePaths[0] };
});

// window API - открытие папки для загрузки треков
electron.ipcMain.handle("yandexMusicMod.openFolder", async (_ev, folderPath) => {
  try {
    require("child_process").exec(`start "" "${folderPath}"`);
    return { success: true };
  } catch (error) {
    console.error("Failed to open folder:", error);
    return { success: false, error: error.message };
  }
});

// ===================== Загрузка треков =====================
// Файл качается потоком прямо на диск и сразу расшифровывается (AES-CTR), поэтому большие FLAC
// не держатся целиком в памяти. ffmpeg запускается без cmd.exe, аргументы передаются массивом:
// кавычки, %, & и прочие символы в названиях больше не ломают команду.

const nodeCrypto = require("crypto");
const os = require("os");
const { spawn } = require("child_process");
const { pipeline } = require("stream/promises");

// Если данные перестали приходить на это время - соединение считается зависшим
const DOWNLOAD_STALL_TIMEOUT_MS = 30000;
// Сколько раз пробуем скачать файл по ссылкам из одного ответа get-file-info
const FILE_DOWNLOAD_ATTEMPTS = 3;
// Лимит на одну ffmpeg-команду
const FFMPEG_TIMEOUT_MS = 180000;
// Общий лимит на обработку одного трека в main процессе
const TRACK_TIMEOUT_MS = 8 * 60 * 1000;

const AUDIO_EXTENSIONS = ["flac", "mp3"];

class DownloadCancelled extends Error {
  constructor() {
    super("Загрузка отменена");
    this.name = "DownloadCancelled";
  }
}

// Текущие загрузки: по кнопке "Стоп" прерываем сетевые запросы и убиваем ffmpeg
const activeDownloadJobs = new Set();

function createDownloadJob() {
  const job = {
    cancelled: false,
    timedOut: false,
    controllers: new Set(),
    processes: new Set(),
    cancel() {
      if (job.cancelled) return;
      job.cancelled = true;
      job.controllers.forEach((controller) => {
        try {
          controller.abort();
        } catch (e) {}
      });
      job.processes.forEach((child) => {
        try {
          child.kill();
        } catch (e) {}
      });
    },
    throwIfCancelled() {
      if (job.cancelled) throw new DownloadCancelled();
    },
  };
  return job;
}

electron.ipcMain.handle("yandexMusicMod.cancelDownloads", () => {
  activeDownloadJobs.forEach((job) => job.cancel());
  return { ok: true };
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveSaveFolder(customDownloadPath) {
  if (customDownloadPath) return customDownloadPath;

  // Use saved download path from settings or fall back to legacy default
  try {
    const settings = JSON.parse(fs.readFileSync(settingsFilePath, "utf8"));
    return settings.downloadFolderPath || process.env.USERPROFILE + "\\YandexMod Download";
  } catch (e) {
    return process.env.USERPROFILE + "\\YandexMod Download";
  }
}

// Имя файла без расширения, по нему же определяется, что трек уже скачан
function getTrackFileName(trackMeta) {
  const artists = Array.isArray(trackMeta.artists) ? trackMeta.artists.map((a) => a.name).join(", ") : "";
  const name = sanitize(`${artists} - ${trackMeta.title} ${trackMeta.version || ""}`)
    .trim()
    .substring(0, 200)
    .trim();
  return name || `track-${trackMeta.id}`;
}

function findExistingTrack(saveFolder, trackMeta) {
  const trackFileName = getTrackFileName(trackMeta);
  for (const ext of AUDIO_EXTENSIONS) {
    const filePath = path.join(saveFolder, `${trackFileName}.${ext}`);
    try {
      if (fs.statSync(filePath).size > 0) return filePath;
    } catch (e) {}
  }
  return null;
}

// Скачивание с расшифровкой на лету. Таймер "зависания" сбрасывается при каждом полученном куске данных
async function downloadDecryptedFile(url, keyHex, destPath, job) {
  const controller = new AbortController();
  job.controllers.add(controller);

  let timer = null;
  let stalled = false;
  const resetTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, DOWNLOAD_STALL_TIMEOUT_MS);
  };
  resetTimer();

  try {
    const response = await axios.get(url, {
      responseType: "stream",
      signal: controller.signal,
      validateStatus: () => true,
      maxRedirects: 5,
    });

    if (response.status !== 200) {
      response.data.destroy();
      const error = new Error(`сервер с файлом ответил HTTP ${response.status}`);
      error.httpStatus = response.status;
      throw error;
    }

    const expectedSize = Number(response.headers["content-length"]) || 0;
    response.data.on("data", resetTimer);

    const stages = [response.data];
    if (keyHex) {
      const key = Buffer.from(String(keyHex), "hex");
      const algorithm = key.length === 32 ? "aes-256-ctr" : key.length === 24 ? "aes-192-ctr" : "aes-128-ctr";
      // Счётчик CTR начинается с нулей, как и в веб-плеере Яндекса
      stages.push(nodeCrypto.createDecipheriv(algorithm, key, Buffer.alloc(16, 0)));
    }
    stages.push(fs.createWriteStream(destPath));

    await pipeline(...stages);

    const size = fs.statSync(destPath).size;
    if (size < 1024) throw new Error("получен пустой файл");
    if (expectedSize && size !== expectedSize)
      throw new Error(`файл скачан не полностью (${size} из ${expectedSize} байт)`);
  } catch (err) {
    if (job.cancelled) throw new DownloadCancelled();
    if (stalled) throw new Error(`загрузка зависла: нет данных ${DOWNLOAD_STALL_TIMEOUT_MS / 1000} сек`);
    throw err;
  } finally {
    clearTimeout(timer);
    job.controllers.delete(controller);
  }
}

function lastLines(text, count = 3) {
  return String(text || "")
    .trim()
    .split(/\r?\n/)
    .slice(-count)
    .join(" | ");
}

function runFfmpeg(args, job, timeoutMs = FFMPEG_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    if (job.cancelled) return reject(new DownloadCancelled());

    const fullArgs = ["-hide_banner", "-nostdin", "-loglevel", "error", ...args];
    console.log("[downloader] ffmpeg", fullArgs.join(" "));

    let child;
    try {
      child = spawn(pathToFfmpeg, fullArgs, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    } catch (e) {
      return reject(new Error(`не удалось запустить ffmpeg: ${e.message}`));
    }

    job.processes.add(child);

    let stderr = "";
    let timedOut = false;
    let done = false;

    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch (e) {}
    }, timeoutMs);

    const finish = (error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      job.processes.delete(child);
      if (error) reject(error);
      else resolve();
    };

    child.once("error", (e) => finish(new Error(`ffmpeg не запустился: ${e.message}`)));
    child.once("close", (code) => {
      if (job.cancelled) return finish(new DownloadCancelled());
      if (timedOut) return finish(new Error(`ffmpeg не уложился в ${Math.round(timeoutMs / 1000)} сек`));
      if (code !== 0) return finish(new Error(`ffmpeg завершился с кодом ${code}: ${lastLines(stderr)}`));
      finish();
    });
  });
}

// Файл метаданных ffmpeg: так не нужно экранировать значения для командной строки,
// а многострочный текст песни передаётся без потерь
function escapeFfmetadata(value) {
  return String(value)
    .replace(/\r\n?/g, "\n")
    .replace(/[\\=;#\n]/g, (char) => "\\" + char);
}

function writeFfmetadata(filePath, tags) {
  const lines = [";FFMETADATA1"];
  for (const [key, value] of Object.entries(tags)) {
    if (value === undefined || value === null || String(value).trim() === "") continue;
    lines.push(`${key}=${escapeFfmetadata(value)}`);
  }
  fs.writeFileSync(filePath, lines.join("\n") + "\n", "utf8");
}

// ffmpeg пишет текст песни в mp3 как TXXX, его видят не все плееры.
// Поэтому в mp3 добавляем стандартный кадр USLT (unsynchronised lyrics) сами.
function readSyncsafe(buffer, offset) {
  return (
    ((buffer[offset] & 0x7f) << 21) |
    ((buffer[offset + 1] & 0x7f) << 14) |
    ((buffer[offset + 2] & 0x7f) << 7) |
    (buffer[offset + 3] & 0x7f)
  );
}

function writeSyncsafe(buffer, offset, value) {
  buffer[offset] = (value >> 21) & 0x7f;
  buffer[offset + 1] = (value >> 14) & 0x7f;
  buffer[offset + 2] = (value >> 7) & 0x7f;
  buffer[offset + 3] = value & 0x7f;
}

function utf16WithBom(text) {
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
}

function addId3Lyrics(filePath, lyricsText) {
  const data = fs.readFileSync(filePath);
  const language = /[а-яё]/i.test(lyricsText) ? "rus" : "eng";

  const body = Buffer.concat([
    Buffer.from([0x01]), // UTF-16 с BOM
    Buffer.from(language, "latin1"),
    utf16WithBom(""),
    Buffer.from([0x00, 0x00]), // пустое описание
    utf16WithBom(lyricsText.replace(/\r\n?/g, "\n")),
  ]);

  const hasTag = data.length >= 10 && data.toString("latin1", 0, 3) === "ID3";
  const version = hasTag ? data[3] : 3;
  const flags = hasTag ? data[5] : 0;

  // Несинхронизированные теги и теги с футером не трогаем, ffmpeg таких не пишет
  if (hasTag && (flags & 0x80 || flags & 0x10 || (version !== 3 && version !== 4))) return false;

  const frameHeader = Buffer.alloc(10);
  frameHeader.write("USLT", 0, "latin1");
  if (version === 4) writeSyncsafe(frameHeader, 4, body.length);
  else frameHeader.writeUInt32BE(body.length, 4);
  const frame = Buffer.concat([frameHeader, body]);

  const oldTagSize = hasTag ? readSyncsafe(data, 6) : 0;
  const tagContent = hasTag ? data.subarray(10, 10 + oldTagSize) : Buffer.alloc(0);
  const audio = hasTag ? data.subarray(10 + oldTagSize) : data;

  // Кадры идут подряд, после них может быть заполнитель из нулей: новый кадр вставляем перед ним
  let framesEnd = 0;
  let offset = flags & 0x40 ? 4 + (version === 4 ? readSyncsafe(tagContent, 0) : tagContent.readUInt32BE(0)) : 0;
  framesEnd = offset;
  while (offset + 10 <= tagContent.length) {
    const id = tagContent.toString("latin1", offset, offset + 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const size = version === 4 ? readSyncsafe(tagContent, offset + 4) : tagContent.readUInt32BE(offset + 4);
    if (size <= 0 || offset + 10 + size > tagContent.length) break;
    offset += 10 + size;
    framesEnd = offset;
  }

  const newContent = Buffer.concat([tagContent.subarray(0, framesEnd), frame, tagContent.subarray(framesEnd)]);
  const header = Buffer.alloc(10);
  header.write("ID3", 0, "latin1");
  header[3] = version;
  header[4] = 0;
  header[5] = flags;
  writeSyncsafe(header, 6, newContent.length);

  const tempPath = filePath + ".lyrics";
  fs.writeFileSync(tempPath, Buffer.concat([header, newContent, audio]));
  fs.renameSync(tempPath, filePath);
  return true;
}

function detectImageExtension(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return "jpg";
  if (buffer[0] === 0x89 && buffer.toString("latin1", 1, 4) === "PNG") return "png";
  return null;
}

async function downloadCover(trackMeta, tempDir, job) {
  if (!trackMeta.coverUri) return null;

  const controller = new AbortController();
  job.controllers.add(controller);
  try {
    const base = String(trackMeta.coverUri).replace(/^https?:\/\//, "");
    const response = await axios.get(`https://${base.replaceAll("%%", "orig")}`, {
      responseType: "arraybuffer",
      timeout: 20000,
      signal: controller.signal,
      validateStatus: (status) => status === 200,
    });
    const buffer = Buffer.from(response.data);
    const extension = detectImageExtension(buffer);
    if (!extension) return null;
    const coverPath = path.join(tempDir, `cover.${extension}`);
    fs.writeFileSync(coverPath, buffer);
    return coverPath;
  } catch (err) {
    if (job.cancelled) throw new DownloadCancelled();
    console.warn("[downloader] не удалось скачать обложку:", err?.message ?? err);
    return null;
  } finally {
    job.controllers.delete(controller);
  }
}

function moveFile(from, to) {
  try {
    fs.renameSync(from, to);
  } catch (err) {
    // Временная папка и папка загрузок могут быть на разных дисках
    fs.copyFileSync(from, to);
    fs.rmSync(from, { force: true });
  }
}

function buildTrackTags(trackMeta) {
  const album = trackMeta.albums?.[0] || {};
  const artists = Array.isArray(trackMeta.artists) ? trackMeta.artists.map((a) => a.name).filter(Boolean) : [];
  return {
    title: trackMeta.title,
    subtitle: trackMeta.version,
    artist: artists.join("/"),
    album: album.title,
    genre: album.genre,
    track: album.trackPosition?.index,
    disc: album.trackPosition?.volume,
    date: album.year,
    releaseDate: album.releaseDate,
    encoded_by: "yandexMusicMod",
  };
}

async function processTrackDownload(job, downloadInfo, trackMeta, customDownloadPath, options) {
  if (!downloadInfo || !trackMeta) throw new Error("нет данных о треке");

  const saveFolder = resolveSaveFolder(customDownloadPath);
  fs.mkdirSync(saveFolder, { recursive: true });

  const existingTrackPath = findExistingTrack(saveFolder, trackMeta);
  if (existingTrackPath) {
    console.log("[downloader] трек уже скачан, пропускаем:", existingTrackPath);
    return { ok: true, skipped: true };
  }

  const codec = String(downloadInfo.codec || "").toLowerCase();
  const isFlac = codec.includes("flac");
  const isMp3Source = codec === "mp3";
  const fileExtension = isFlac ? "flac" : "mp3";
  const trackFileName = getTrackFileName(trackMeta);
  const trackFilePath = path.join(saveFolder, `${trackFileName}.${fileExtension}`);

  const urls = [downloadInfo.url, ...(Array.isArray(downloadInfo.urls) ? downloadInfo.urls : [])].filter(
    (url, index, list) => typeof url === "string" && url.length > 0 && list.indexOf(url) === index,
  );
  if (urls.length === 0) {
    const error = new Error("в ответе Яндекса нет ссылки на файл");
    error.retryable = true;
    throw error;
  }

  // Временные файлы лежат отдельно: оборванная загрузка не оставит мусор в папке с музыкой
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ymmod-dl-"));

  try {
    // 1. Скачивание и расшифровка
    const sourcePath = path.join(tempDir, "source.bin");
    let lastError = null;
    for (let attempt = 0; attempt < FILE_DOWNLOAD_ATTEMPTS; attempt++) {
      job.throwIfCancelled();
      const url = urls[attempt % urls.length];
      try {
        await downloadDecryptedFile(url, downloadInfo.key, sourcePath, job);
        lastError = null;
        break;
      } catch (err) {
        if (err instanceof DownloadCancelled) throw err;
        lastError = err;
        console.warn(`[downloader] попытка ${attempt + 1} не удалась:`, err?.message ?? err);
        // Ссылка протухла или запрещена: повторять по ней бессмысленно, renderer запросит новую
        if (err.httpStatus && [401, 403, 404, 410].includes(err.httpStatus) && urls.length === 1) break;
        if (attempt < FILE_DOWNLOAD_ATTEMPTS - 1) await sleep(1500 * (attempt + 1));
      }
    }
    if (lastError) {
      lastError.retryable = true;
      throw lastError;
    }

    job.throwIfCancelled();

    // 2. Обложка и метаданные
    const coverPath = await downloadCover(trackMeta, tempDir, job);
    const lyrics =
      options.lyrics && typeof options.lyrics.text === "string" && options.lyrics.text.trim() ? options.lyrics : null;

    const tags = buildTrackTags(trackMeta);
    // В FLAC текст пишется в стандартный тег LYRICS (Vorbis comment), в mp3 - отдельным кадром USLT ниже
    if (isFlac && lyrics) tags.LYRICS = lyrics.text;

    const metaPath = path.join(tempDir, "meta.txt");
    writeFfmetadata(metaPath, tags);

    // 3. Сборка итогового файла. Если что-то не получилось, пробуем проще: без обложки, затем с перекодированием
    const outputPath = path.join(tempDir, `out.${fileExtension}`);
    const variants = [];
    if (coverPath) variants.push({ cover: true, copyAudio: isFlac || isMp3Source });
    variants.push({ cover: false, copyAudio: isFlac || isMp3Source });
    if (isFlac || isMp3Source) variants.push({ cover: false, copyAudio: false });

    let ffmpegError = null;
    for (const variant of variants) {
      job.throwIfCancelled();
      const args = ["-i", sourcePath];
      if (variant.cover) args.push("-i", coverPath);
      args.push("-i", metaPath);
      args.push("-map", "0:a:0");
      if (variant.cover) args.push("-map", "1:v:0");
      args.push("-map_metadata", variant.cover ? "2" : "1", "-map_chapters", "-1");

      if (variant.copyAudio) args.push("-c:a", "copy");
      else if (isFlac) args.push("-c:a", "flac");
      else args.push("-c:a", "libmp3lame", "-q:a", "0");

      if (variant.cover) {
        args.push("-c:v", "copy", "-disposition:v:0", "attached_pic");
        args.push("-metadata:s:v", "title=Album cover", "-metadata:s:v", "comment=Cover (front)");
      }
      if (!isFlac) args.push("-id3v2_version", "3");
      args.push("-y", outputPath);

      try {
        await runFfmpeg(args, job);
        ffmpegError = null;
        break;
      } catch (err) {
        if (err instanceof DownloadCancelled) throw err;
        ffmpegError = err;
        console.warn("[downloader] ffmpeg не справился, пробуем другой вариант:", err?.message ?? err);
        fs.rmSync(outputPath, { force: true });
      }
    }
    if (ffmpegError) throw ffmpegError;

    // 4. Текст песни в mp3
    let lyricsEmbedded = !!(isFlac && lyrics);
    if (!isFlac && lyrics) {
      try {
        lyricsEmbedded = addId3Lyrics(outputPath, lyrics.text);
      } catch (err) {
        console.warn("[downloader] не удалось вшить текст в mp3:", err);
      }
    }

    job.throwIfCancelled();
    moveFile(outputPath, trackFilePath);

    // 5. Синхронизированный текст отдельным .lrc рядом с треком (по желанию)
    if (lyrics && lyrics.synced && options.saveLrc) {
      try {
        fs.writeFileSync(
          path.join(saveFolder, `${trackFileName}.lrc`),
          "﻿" + lyrics.text.replace(/\r\n?/g, "\n"),
          "utf8",
        );
      } catch (err) {
        console.warn("[downloader] не удалось сохранить .lrc:", err);
      }
    }

    console.log("[downloader] готово:", trackFilePath);
    return { ok: true, lyrics: lyricsEmbedded };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch (e) {}
  }
}

// window API - проверка, скачан ли уже трек в выбранной папке
electron.ipcMain.handle("yandexMusicMod.trackExists", async (_ev, trackMeta, customDownloadPath = null) => {
  try {
    return { exists: !!findExistingTrack(resolveSaveFolder(customDownloadPath), trackMeta) };
  } catch (e) {
    return { exists: false };
  }
});

// window API - загрузка трека. Всегда возвращает ответ: { ok, skipped?, lyrics?, error?, retryable?, cancelled? }
electron.ipcMain.handle(
  "yandexMusicMod.downloadTrack",
  async (_ev, downloadInfo, trackMeta, customDownloadPath = null, options = null) => {
    const job = createDownloadJob();
    activeDownloadJobs.add(job);

    const hardTimer = setTimeout(() => {
      job.timedOut = true;
      job.cancel();
    }, TRACK_TIMEOUT_MS);

    try {
      return await processTrackDownload(job, downloadInfo, trackMeta, customDownloadPath, options || {});
    } catch (err) {
      if (job.timedOut) {
        return { ok: false, retryable: true, error: `трек обрабатывался дольше ${TRACK_TIMEOUT_MS / 60000} мин` };
      }
      if (job.cancelled || err instanceof DownloadCancelled)
        return { ok: false, cancelled: true, error: "Загрузка отменена" };

      console.error("[downloader] ошибка загрузки:", err);
      return { ok: false, retryable: err?.retryable !== false, error: String(err?.message ?? err) };
    } finally {
      clearTimeout(hardTimer);
      activeDownloadJobs.delete(job);
    }
  },
);

// window API - открытие папки для загрузки треков
electron.ipcMain.on("yandexMusicMod.openDownloadDirectory", (_ev) => {
  let saveFolder;
  try {
    const settings = JSON.parse(fs.readFileSync(settingsFilePath, "utf8"));
    saveFolder = settings.downloadFolderPath || process.env.USERPROFILE + "\\YandexMod Download";
  } catch (e) {
    saveFolder = process.env.USERPROFILE + "\\YandexMod Download";
  }
  require("child_process").exec('start "" "' + saveFolder + '"');
});

// window API - универсальный axios запрос
electron.ipcMain.handle("yandexMusicMod.axios", async (_ev, config) => {
  const client = axios.create({
    validateStatus: () => true,
  });

  const response = await client(config);

  return {
    success: true,
    data: response.data,
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  };
});

// ===================== Резервная копия статистики =====================
// Основное хранилище статистики - localStorage окна. Его копия лежит рядом с настройками мода:
// mod_stats.json переживает очистку localStorage, переустановку мода и смену версии приложения.
// Раз в сутки дополнительно сохраняется mod_stats.daily.json.
const statsBackupPath = path.join(appFolder, "mod_stats.json");
const statsDailyBackupPath = path.join(appFolder, "mod_stats.daily.json");
const DAY_MS = 24 * 60 * 60 * 1000;

function readTextIfExists(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (e) {
    return null;
  }
}

function writeFileAtomic(filePath, contents) {
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, contents, "utf8");
  fs.renameSync(tempPath, filePath);
}

// window API - чтение копии статистики (основной файл, а если он испорчен - суточный)
electron.ipcMain.handle("yandexMusicMod.readStatsBackup", () => {
  for (const filePath of [statsBackupPath, statsDailyBackupPath]) {
    const contents = readTextIfExists(filePath);
    if (!contents) continue;
    try {
      JSON.parse(contents);
      return contents;
    } catch (e) {
      console.warn("[stats] файл копии статистики повреждён:", filePath);
    }
  }
  return null;
});

// window API - запись копии статистики
electron.ipcMain.on("yandexMusicMod.writeStatsBackup", (_ev, contents) => {
  try {
    if (typeof contents !== "string" || contents.length < 2) return;
    JSON.parse(contents);

    writeFileAtomic(statsBackupPath, contents);

    let dailyAge = Infinity;
    try {
      dailyAge = Date.now() - fs.statSync(statsDailyBackupPath).mtimeMs;
    } catch (e) {}
    if (dailyAge > DAY_MS) writeFileAtomic(statsDailyBackupPath, contents);
  } catch (e) {
    console.error("[stats] не удалось сохранить копию статистики:", e);
  }
});

// window API - сброс статистики пользователем. Старые файлы не удаляются, а переименовываются
electron.ipcMain.handle("yandexMusicMod.resetStatsBackup", () => {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  for (const filePath of [statsBackupPath, statsDailyBackupPath]) {
    try {
      if (fs.existsSync(filePath)) fs.renameSync(filePath, filePath.replace(/\.json$/, `.before-reset-${stamp}.json`));
    } catch (e) {
      console.warn("[stats] не удалось переименовать копию статистики:", e);
    }
  }
  return { ok: true };
});

// Discord RPC (из-за того, что main.js не бандлится а просто добавляется в оригинальный index.js, все импорты приходится делать вручную. Строчка ниже просто заменится на содержимое файла src\mod\features\utils\discordRPC.js)
mod_require("discordRPC");

electron.ipcMain.handle("yandexMusicMod.decodeQrc", (_event, hex) => {
  try {
    return { ok: true, text: require("./lyrics-codec.cjs").decodeQrc(hex) };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
});

// ===================== Обновления мода из GitHub Releases =====================
const updatesDirectory = path.join(appFolder, "Updates");
const verifiedInstallers = new Set();
const UPDATE_DOWNLOAD_PREFIX = "https://github.com/Ic3V0ke/YandexMusicMod/releases/download/";
const RELEASE_PAGE_PREFIX = "https://github.com/Ic3V0ke/YandexMusicMod/releases/";

electron.ipcMain.handle("yandexMusicMod.downloadUpdate", async (_event, asset) => {
  const url = String(asset?.url ?? "");
  const fileName = path.basename(String(asset?.name ?? ""));
  if (!url.startsWith(UPDATE_DOWNLOAD_PREFIX) || !/^(?:YAVIBE|YandexMusicMod)-Setup-\d+\.\d+\.\d+\.exe$/i.test(fileName)) {
    return { ok: false, error: "Недоверенный установщик" };
  }

  fs.mkdirSync(updatesDirectory, { recursive: true });
  const filePath = path.join(updatesDirectory, fileName);
  const tempPath = `${filePath}.download`;
  const hash = nodeCrypto.createHash("sha256");
  let loaded = 0;
  let lastProgressAt = 0;

  try {
    const response = await axios.get(url, {
      responseType: "stream",
      timeout: 45000,
      maxRedirects: 5,
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      validateStatus: (status) => status === 200,
    });
    const total = Number(response.headers["content-length"]) || Number(asset.size) || 0;
    response.data.on("data", (chunk) => {
      loaded += chunk.length;
      hash.update(chunk);
      const now = Date.now();
      if (now - lastProgressAt > 400) {
        lastProgressAt = now;
        _event.sender.send("yandexMusicMod.updateProgress", { loaded, total });
      }
    });
    await pipeline(response.data, fs.createWriteStream(tempPath));

    if (total > 0 && loaded !== total) throw new Error("Установщик скачан не полностью");
    if (asset.sha256 && hash.digest("hex").toLowerCase() !== String(asset.sha256).toLowerCase()) {
      throw new Error("SHA-256 установщика не совпадает с GitHub");
    }
    fs.renameSync(tempPath, filePath);
    verifiedInstallers.add(filePath);
    _event.sender.send("yandexMusicMod.updateProgress", { loaded, total });
    return { ok: true, path: filePath };
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {}
    return { ok: false, error: String(error?.message ?? error) };
  }
});

electron.ipcMain.handle("yandexMusicMod.installUpdate", async (_event, filePath) => {
  try {
    if (!verifiedInstallers.has(filePath) || !fs.existsSync(filePath)) {
      return { ok: false, error: "Установщик не найден или не прошёл проверку" };
    }
    const child = spawn(filePath, ["/S"], { detached: true, stdio: "ignore", windowsHide: true });
    child.unref();
    setTimeout(() => electron.app.quit(), 1000);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
});

electron.ipcMain.handle("yandexMusicMod.openRelease", async (_event, url) => {
  if (typeof url !== "string" || !url.startsWith(RELEASE_PAGE_PREFIX))
    return { ok: false, error: "Недоверенная ссылка" };
  await electron.shell.openExternal(url);
  return { ok: true };
});
