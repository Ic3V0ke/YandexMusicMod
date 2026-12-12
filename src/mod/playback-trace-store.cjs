const fs = require("node:fs/promises");
const path = require("node:path");

const stages = new Set((
  "command selected descriptor-start descriptor-ready descriptor-error hook-start hook-end core-play core-ready core-error " +
  "release-start release-end release-error descriptor-refresh startup-retry canplay-wait canplay-end element-play loadstart canplay playing waiting stalled error emptied " +
  "mirror-preload mirror-promote mirror-release mirror-failed " +
  "seeked decoder-network renderer-network preview preview-wait preview-released preview-timeout transition-recovery clock pcm output timeout"
).split(" "));
const actions = new Set(["play", "next", "previous", "auto", "native"]);
const results = new Set(["waiting", "started", "superseded", "cancelled", "timeout", "error"]);
const number = value => Number.isSafeInteger(value) ? value : undefined;
const track = value => typeof value === "string" && /^\d{1,20}$/.test(value) ? value : undefined;

function sanitize(report) {
  if (!report || !number(report.session) || !number(report.op) || number(report.elapsed) < 2500 ||
      number(report.elapsed) === undefined || !actions.has(report.action) || !results.has(report.result) ||
      !Array.isArray(report.events) || report.events.length > 384) return;
  const events = report.events.flatMap(event => event && stages.has(event.stage) &&
      number(event.ms) !== undefined && number(event.op) !== undefined
    ? [{ ms: event.ms, stage: event.stage, op: event.op, a: number(event.a), b: number(event.b), c: number(event.c) }]
    : []);
  return { schema: 1, session: report.session, origin: number(report.origin), op: report.op, elapsed: report.elapsed,
    action: report.action, result: report.result, from: track(report.from), to: track(report.to), events };
}

function install({ app, ipcMain, session }) {
  const folder = path.join(app.getPath("userData"), "playback-diagnostics");
  const queue = new Map();
  const network = new Array(768);
  let networkHead = 0;
  const ranges = ["https://*.strm.yandex.net/*", "https://*.strm.yandex.ru/*", "https://strm.yandex.ru/*"];
  void app.whenReady().then(() => {
    const request = session.defaultSession.webRequest;
    function record(stage, details) {
      if (!Number.isSafeInteger(details.id)) return;
      const host = new URL(details.url).hostname;
      if (!/^(?:[a-z0-9-]+\.)*strm\.yandex\.(?:net|ru)$/.test(host)) return;
      const failure = /^net::ERR_[A-Z_]{1,48}$/.test(details.error ?? "") ? details.error : undefined;
      network[networkHead++ % network.length] = { at: Math.round(performance.timeOrigin + performance.now()),
        id: details.id, stage, host, status: number(details.statusCode), failure, cached: details.fromCache === true };
    }
    request.onSendHeaders({ urls: ranges }, details => record("send", details));
    request.onResponseStarted({ urls: ranges }, details => record("headers", details));
    request.onCompleted({ urls: ranges }, details => record("end", details));
    request.onErrorOccurred({ urls: ranges }, details => record("error", details));
  }).catch(() => undefined);
  let writing = false;
  async function flush() {
    if (writing) return;
    writing = true;
    try {
      await fs.mkdir(folder, { recursive: true });
      while (queue.size) {
        const [name, report] = queue.entries().next().value;
        queue.delete(name);
        const file = path.join(folder, name);
        await fs.writeFile(file + ".pending", JSON.stringify(report, null, 2));
        await fs.rename(file + ".pending", file);
        const all = (await fs.readdir(folder)).filter(entry => /^start-\d+-\d+\.json$/.test(entry));
        all.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        await Promise.all(all.slice(12).map(entry => fs.unlink(path.join(folder, entry)).catch(() => undefined)));
      }
    } catch (error) {
      queue.clear();
      console.warn("[YAVIBE] Playback trace could not be saved", error?.code);
    } finally { writing = false; }
  }
  ipcMain.on("yandexMusicMod.playbackTrace", (event, report) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent) return;
    try {
      const location = new URL(frame.url);
      if (location.protocol !== "music-application:" || location.hostname !== "desktop") return;
    } catch { return; }
    const safe = sanitize(report);
    if (!safe || safe.op <= 0 || safe.session <= 0) return;
    const last = safe.events.at(-1)?.ms;
    const first = safe.events[0]?.ms;
    if (safe.origin && first !== undefined && last !== undefined) {
      safe.network = network.filter(entry => entry.at >= safe.origin + first - 200 &&
        entry.at <= safe.origin + last + 250).sort((a, b) => a.at - b.at)
        .map(({ at, ...entry }) => ({ ms: at - safe.origin, ...entry }));
    }
    if (queue.size >= 16) queue.delete(queue.keys().next().value);
    queue.set(`start-${safe.session}-${safe.op}.json`, safe);
    void flush();
  });
}

module.exports = { install, sanitize };
