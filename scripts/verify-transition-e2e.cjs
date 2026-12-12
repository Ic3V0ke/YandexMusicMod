'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { app } = require('electron');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const trigger = 'button[data-yavibe-transition="wave"]';
const close = '#yavibe-transition-engine .yal-close';
const play = '[data-yavibe-wave-play][data-test-id="PLAY_BUTTON"]';
const pause = '[data-yavibe-wave-play][data-test-id="PAUSE_BUTTON"]';
const next = 'button[aria-label="Следующая песня"]';
const seek = 'input[aria-label="Управление таймкодом"]';

function install() {
  const bridge = window.__yavibeAudioLab;
  if (!bridge?.routeGraphs) return false;
  if (window.__transitionQa) return true;
  const meter = { decks: [], taps: new Map(), frames: [], seen: new Set(), last: undefined, attempts: [] };
  const route = bridge.routeGraphs;
  bridge.routeGraphs = function(...args) {
    meter.decks = [...args[1]];
    return route.apply(this, args);
  };
  const transition = window.__yavibeTransition;
  if (transition) {
    const prepare = transition.prepare;
    transition.prepare = function(player, args) {
      const current = player.currentAudioElement.value;
      const first = player.firstMediaPlayer.currentAudioElement.value;
      const second = player.secondMediaPlayer.currentAudioElement.value;
      const shape = pair => ({
        mediaType: pair?.entity?.data?.type, kind: pair?.entity?.data?.meta?.type, available: pair?.entity?.isAvailable,
        metadataDuration: pair?.entity?.data?.meta?.durationMs, preview: !!pair?.entity?.data?.meta?.smartPreviewParams,
        mixOnly: pair?.canBePlayedOnlyWithCrossing, context: pair?.context?.data?.type, fadeMode: pair?.getFadeMode?.(),
      });
      const record = {
        method: args.currentContextEntityPair.lastChangeMethod,
        position: args.currentContextEntityPair.positionSec,
        playerStatus: player.currentMediaPlayer.state.status.value,
        stockActive: player.isCrossfadeActive(),
        ready: current.readyState, paused: current.paused, remaining: current.duration - current.currentTime,
        nextPaused: (first === current ? second : first).paused, rate: current.playbackRate,
        current: shape(player.currentContextEntityPair), next: shape(args.currentContextEntityPair),
        deckSet: meter.decks.map(g => ({ state: g.context?.state, gain: g.config?.useGain })),
      };
      const result = prepare(player, args);
      meter.attempts.push({ ...record, prepared: !!result, plan: result?.token?.plan?.mode, reason: result?.token?.plan?.reason });
      return result;
    };
  }
  function frame(time) {
    if (meter.last !== undefined && meter.frames.length < 190000) meter.frames.push(time - meter.last);
    meter.last = time;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.__transitionQa = meter;
  return true;
}

function read() {
  const meter = window.__transitionQa;
  const bridge = window.__yavibeTransition?.diagnostics();
  const rpc = window.__getPlayerState?.();
  const tracks = [bridge?.current?.id, bridge?.next?.id];
  if (rpc?.track?.id != null) meter.seen.add(rpc.track.id);
  const segments = meter.decks
    .filter(graph => graph.config?.useGain && graph.config?.useAnalyser && graph.context?.state === 'running')
    .map(graph => {
      const source = graph.analyserNode;
      let tap = meter.taps.get(source);
      if (!tap) {
        tap = graph.context.createAnalyser();
        tap.fftSize = 1024;
        source.connect(tap);
        meter.taps.set(source, tap);
      }
      const data = new Float32Array(tap.fftSize);
      tap.getFloatTimeDomainData(data);
      const rms = Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length);
      const media = graph.audioElement;
      return { paused: media.paused, rms, at: media.currentTime, duration: Number.isFinite(media.duration) ? media.duration : null,
        ready: media.readyState, rate: media.playbackRate };
    });
  return {
    id: rpc?.track?.id ?? tracks[0] ?? null, seen: meter.seen.size, segments,
    phase: bridge?.phase, mode: bridge?.plan?.mode, reason: bridge?.reason, available: bridge?.available,
    planned: bridge?.plan?.duration, mixerPaths: bridge?.mixerPaths, analyserPaths: bridge?.analyserPaths,
    nativeGraphs: bridge?.nativeGraphs, completed: bridge?.completed, interruptions: bridge?.interruptions,
    timing: { analysis: bridge?.analysisMs, preparation: bridge?.preparationMs },
    trackInfo: tracks.map(Boolean), bpmPresent: !!bridge?.current?.analysis?.grid, hasAnalysis: !!bridge?.current?.analysis,
  };
}

function anonymize({ id, ...snapshot }) { return { ...snapshot, hasTrack: id !== null }; }

function frameMetrics(values) {
  const sorted = values.filter(x => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const percentile = q => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1)];
  const fps = sample => 1000 * sample.length / sample.reduce((sum, x) => sum + x, 0);
  return { frames: sorted.length, fps: fps(sorted), low1: fps(sorted.slice(-Math.ceil(sorted.length * .01))),
    p50: percentile(.5), p95: percentile(.95), p99: percentile(.99), max: sorted.at(-1) };
}

async function runPlaybackE2E(window, report) {
  const wc = window.webContents, checks = [], samples = [];
  let latest;
  const page = (fn, ...args) => {
    const url = new URL(wc.getURL());
    if (url.protocol !== 'music-application:' || url.hostname !== 'desktop') throw Error('Expected the desktop product screen');
    return wc.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`, true);
  };
  async function poll(label, predicate, timeout = 12000, interval = 105) {
    const until = performance.now() + timeout;
    while (performance.now() < until) {
      const result = await predicate();
      if (result) return result;
      await delay(interval);
    }
    throw Error(`Timed out: ${label}`);
  }
  const measure = async () => { const row = await page(read); latest = anonymize(row); return row; };
  const visible = selector => page(sel => Array.from(document.querySelectorAll(sel)).some(el => el.checkVisibility() && !el.disabled), selector);
  async function click(selector, fraction = .5) {
    const at = await poll(selector, () => page((sel, fraction) => {
      const element = Array.from(document.querySelectorAll(sel)).find(el => el.checkVisibility() && !el.disabled &&
        el.getBoundingClientRect().width > 0);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      const x = Math.round(box.left + fraction * box.width), y = Math.round(box.top + box.height / 2);
      return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    }, selector, fraction), 5000);
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 });
  }
  async function check(name, run) {
    const at = performance.now();
    try {
      const evidence = await run();
      checks.push({ name, status: 'PASS', elapsedMs: Math.round(performance.now() - at), evidence });
    }
    catch (error) { checks.push({ name, status: 'FAIL', elapsedMs: Math.round(performance.now() - at), evidence: String(error.message).slice(0, 170) }); }
  }
  const kind = process.env.YAVIBE_TEST_KIND ?? 'transition';
  const pictures = process.env.YAVIBE_TEST_PICTURES;
  async function image(name) {
    if (!pictures) return;
    await fs.mkdir(pictures, { recursive: true });
    const bitmap = await wc.capturePage();
    assert.ok(!bitmap.isEmpty() && bitmap.getSize().width > 100, 'Empty screenshot');
    await fs.writeFile(path.join(pictures, name + '.png'), bitmap.toPNG());
  }
  function sounding(row) { return row?.segments.some(deck => deck.rms > .001 && !deck.paused && deck.at > .26); }
  async function ensurePlayback() {
    if (await visible(play)) await click(play);
    let confirmed;
    try { confirmed = await poll('native signal', async () => { const row = await measure(); return sounding(row) && row; }, 12000); }
    catch {
      if (kind === 'timelab') {
        await click('button[data-yavibe-audio-lab="wave"]');
        await click('#yavibe-audio-lab [data-preset="pure"]');
        await page(() => document.querySelector('#yavibe-audio-lab .yal-close')?.click());
        await poll('Audio Lab closed', async () => !await visible('#yavibe-audio-lab .yal-close'));
      } else {
        await click('button[data-yavibe-time-lab="wave"]');
        await click('#yavibe-time-lab [data-time-preset="hyperspeed"]');
        await delay(250);
        await click('#yavibe-time-lab [data-time-preset="original"]');
        await page(() => document.querySelector('#yavibe-time-lab .yal-close')?.click());
        await poll('Time Lab closed', async () => !await visible('#yavibe-time-lab .yal-close'));
      }
      confirmed = await poll('native signal after meter binding', async () => { const row = await measure(); return sounding(row) && row; }, 16000);
    }
    return confirmed;
  }
  async function selectMode(mode) {
    await click(trigger);
    await poll('mode dialog', () => visible(close));
    await page(mode => {
      const select = document.querySelector('#yavibe-transition-engine select');
      select.value = mode;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }, mode);
    await poll('mode persisted', async () => page(async mode =>
      (await window.yandexMusicMod.getStorageValue('transitionEngine/profile'))?.mode === mode, mode));
    await click(close);
    await poll('close mode dialog', async () => !await visible(close));
  }
  async function moveToSteadyPlayback() {
    const initial = await measure();
    const duration = initial.segments.find(deck => !deck.paused)?.duration;
    assert.ok(duration > 25, 'Expected a playable track long enough for a seek');
    await click(seek, .40);
    await poll('middle of the original track after native startup fade', async () => {
      const current = await measure();
      return current.id === initial.id && current.segments.some(deck =>
        !deck.paused && deck.at >= duration * .36 && deck.at <= duration * .47);
    });
  }
  let started;
  try {
    await poll('authenticated Wave', async () => await visible(play) || await visible(pause), 45000);
    await poll('meter install', () => page(install));
    if (kind === 'perf') {
      started = await ensurePlayback();
      const duration = Number(process.env.YAVIBE_TEST_MS ?? 120000), at = performance.now();
      await page(() => { window.__transitionQa.frames.length = 0; });
      while (performance.now() - at < duration) {
        const row = await measure();
        samples.push({ elapsed: Math.round(performance.now() - at), ...anonymize(row), processes: app.getAppMetrics().map(p => ({
          type: p.type, pid: p.pid, cpu: p.cpu.percentCPUUsage, workingKB: p.memory.workingSetSize,
          privateKB: p.memory.privateBytes,
        })) });
        await delay(1800);
      }
      assert.ok(samples.some(sounding), 'No audio during measurement');
      checks.push({ name: 'Sustained native playback', status: 'PASS', evidence: { duration, count: samples.length, audibleTracks: latest.seen } });
    } else {
      await check('Native audio, timecode and Transition Engine availability', async () => {
        started = await ensurePlayback();
        assert.ok(started.available && started.nativeGraphs === 2, 'The licensed playback could not bind both native decks');
        return anonymize(started);
      });
      await check('Wave Liquid Glass panel and current/next information', async () => {
        await click(trigger);
        await poll('Transition dialog', () => visible(close));
        await delay(300);
        await image('Моя волна · Transition Engine');
        const names = await page(() => [...document.querySelectorAll('.yte-track strong')].map(e => e.textContent !== 'Неизвестна'));
        assert.equal(names.length, 2);
        await click(close);
        await poll('dismiss', async () => !await visible(close));
        return { currentAndNextAvailable: names };
      });
      if (kind === 'visual') {
        await check('Footer entry and narrow viewport', async () => {
          window.setContentSize(1280, 720);
          await click('aside [data-yavibe-nav="search"], aside a[href="/search"]');
          await poll('search', () => page(() => location.pathname === '/search'));
          await click('button[data-yavibe-transition="player"]');
          await delay(350);
          await image('Нижний плеер · 1280 × 720');
          await click('#yavibe-transition-engine button[aria-controls="yte-advanced"]');
          await delay(350);
          await image('Нижний плеер · расширенные настройки');
          await click(close);
          await poll('dismiss footer', async () => !await visible(close));
          return await page(() => ({ width: innerWidth, height: innerHeight, motion: document.documentElement.dataset.yavibeMotion }));
        });
        await check('Search results and navigation to the licensed collection', async () => {
          const field = '[data-test-id="SEARCH_PAGE_SEARCH_INPUT"]';
          await poll('search field', () => visible(field));
          await click(field);
          await wc.insertText('Daft Punk');
          const searchRows = await poll('native catalog search results', () => page(() =>
            document.querySelectorAll('[data-test-id="SEARCH_PAGE_RESULTS_TOP"] a[href]').length || null), 15000);
          await click('aside [data-yavibe-nav="collection"], aside a[href="/collection"]');
          await poll('collection', () => page(() => location.pathname === '/collection' && !!document.querySelector('[data-yavibe-collection-links]')));
          await click('[data-yavibe-collection-links] a[href="/collection/playlists"]');
          const playlists = await poll('native playlist cards', () => page(() => location.pathname === '/collection/playlists' &&
            !!document.querySelector('[data-yavibe-catalog="playlists"]')));
          return { searchRows, playlists };
        });
        await check('Native queue: Shuffle, Repeat One and Previous', async () => {
          const favorites = await poll('favorites link', () => page(() =>
            document.querySelector('[data-yavibe-nav=favorites]')?.getAttribute('href') || null));
          await page(route => window.next.router.push(route), favorites);
          const first = '[data-test-id="TRACK_PLAYLIST"] button[data-test-id="PLAY_BUTTON"]:not(:disabled)';
          await poll('playable licensed track list', () => visible(first), 18000);
          await page(selector => document.querySelector(selector)?.click(), first);
          const footer = 'section[data-test-id="PLAYERBAR_DESKTOP"]';
          const shuf = footer + ' button:is([data-test-id*="SHUFFLE"], [aria-label*="еремеш"])';
          const repeat = footer + ' button[data-test-id^="REPEAT_BUTTON"]';
          const value = selector => page(selector => {
            const button = document.querySelector(selector);
            return button ? [button.dataset.testId, button.getAttribute('aria-label'), button.getAttribute('aria-pressed')].join('|') : null;
          }, selector);
          await poll('native favorite playing', async () => sounding(await measure()));
          const original = await poll('shuffle action', () => value(shuf));
          await click(shuf);
          const shuffled = await poll('shuffle toggled', async () => { const changed = await value(shuf); return changed !== original && changed; });
          await click(shuf);
          await poll('shuffle restored', async () => await value(shuf) === original);
          const state = await poll('repeat action', () => value(repeat));
          for (let tries = 0; tries < 3 && !(await value(repeat))?.includes('REPEAT_ONE'); tries++) {
            const before = await value(repeat);
            await click(repeat);
            await poll('repeat changed', async () => await value(repeat) !== before);
          }
          assert.ok((await value(repeat))?.includes('REPEAT_ONE'));
          for (let tries = 0; tries < 3 && await value(repeat) !== state; tries++) {
            const before = await value(repeat);
            await click(repeat);
            await poll('repeat restored step', async () => await value(repeat) !== before);
          }
          assert.equal(await value(repeat), state);
          const initial = await measure();
          await click(next);
          await poll('track advanced in playlist', async () => { const row = await measure(); return row.id !== initial.id && sounding(row); });
          await click('button[aria-label="Предыдущая песня"]');
          await poll('native previous returns to the original track', async () => { const row = await measure(); return row.id === initial.id && sounding(row); });
          return { shuffleChanged: !!shuffled, repeatOneSelected: true, repeatRestored: true, previousReturned: true };
        });
      } else if (kind === 'resilience') {
        await check('Vibes panel opens during native playback', async () => {
          const button = 'button.yavibe-wave-vibes';
          await poll('available Vibes carousel', () => visible(button), 16000);
          await click(button);
          await poll('open Vibes', () => page(() => !!document.querySelector('[data-yavibe-wave-vibes-open]')));
          const whileOpen = await measure();
          await click(button);
          await poll('closed Vibes', () => page(() => !document.querySelector('[data-yavibe-wave-vibes-open]')));
          assert.ok(sounding(whileOpen));
          return anonymize(whileOpen);
        });
        await check('Seeking while overlapping releases both mixer paths', async () => {
          await moveToSteadyPlayback();
          await click(next);
          const mixed = await poll('seek test overlap', async () => {
            const row = await measure(); return row.phase === 'mixing' && row && row.mixerPaths === 2 && row;
          }, 12000, 50);
          await click(seek, .35);
          const after = await poll('seek preserved audible input with one deck', async () => {
            const row = await measure();
            return row.mixerPaths === 0 && row.interruptions > mixed.interruptions &&
              row.segments.some(deck => !deck.paused && deck.at > deck.duration * .31 && deck.at < deck.duration * .44) &&
              sounding(row) && row;
          });
          return { mix: anonymize(mixed), after: anonymize(after) };
        });
      } else if (kind === 'timelab') {
        await check('Time Lab owns tempo during DJ fallback', async () => {
          await moveToSteadyPlayback();
          const before = await poll('nonunit native rate', async () => {
            const row = await measure(); return row.segments.some(deck => !deck.paused && deck.rate === 1.25 && deck.at > .5) && row;
          });
          await click(next);
          const trace = new Set();
          const mixed = await poll('DJ request downgraded safely', async () => {
            const row = await measure();
            trace.add(`${row.phase}/${row.mode ?? "none"}/${row.reason ?? "none"}/${row.id !== before.id ? "next" : "same"}/${row.segments.map(deck => deck.rate).join(",")}`);
            return row.phase === 'mixing' && row.mode === 'smart' && row.reason === 'time-lab' && row;
          }).catch(error => { throw Error(`${error.message} [${[...trace].slice(0, 6).join('; ')}]`); });
          for (const deck of mixed.segments) assert.equal(deck.rate, 1.25);
          const after = await poll('new track retains one user rate', async () => {
            const row = await measure();
            return row.completed > before.completed && row.mixerPaths === 0 && sounding(row) && row;
          });
          assert.equal(after.segments.find(deck => !deck.paused).rate, 1.25);
          return { mix: anonymize(mixed), after: anonymize(after) };
        });
      } else if (kind === 'effects') {
        for (const mode of ['bass', 'reverb']) {
          await check(`${mode} uses the native decks and releases its audio nodes`, async () => {
            await selectMode(mode);
            await moveToSteadyPlayback();
            const before = await measure();
            await click(next);
            const mixed = await poll(`${mode} overlap`, async () => {
              const row = await measure();
              return row.phase === 'mixing' && row.mode === mode && row.segments.every(deck => deck.rms > .0001) && row;
            }, 13000);
            const after = await poll(`${mode} native cleanup`, async () => {
              const row = await measure();
              return row.completed > before.completed && row.mixerPaths === 0 && sounding(row) && row;
            }, 9000);
            return { mix: anonymize(mixed), after: anonymize(after) };
          });
        }
        await check('Audio Lab presets keep PCM alive in the native graph', async () => {
          await click('button[data-yavibe-audio-lab="wave"]');
          const tested = [];
          for (const preset of ['pure', 'bass-boost', 'subzero', 'signature', 'crystal-hd', 'vocal-hd']) {
            const selector = `#yavibe-audio-lab [data-preset="${preset}"]`;
            await click(selector);
            await poll('preset is selected', () => page(selector => document.querySelector(selector)?.getAttribute('aria-pressed') === 'true', selector));
            await delay(190);
            const row = await poll('post-effects PCM', async () => { const row = await measure(); return sounding(row) && row; });
            tested.push({ preset, rms: row.segments.find(deck => !deck.paused)?.rms });
          }
          await click('#yavibe-audio-lab .yal-close');
          return tested;
        });
      } else if (kind === 'persistence') {
        await check('Profile survived a full isolated restart', async () => {
          const stored = await page(() => window.yandexMusicMod.getStorageValue('transitionEngine/profile'));
          assert.equal(stored.mode, 'reverb');
          assert.equal(stored.enabled, true);
          assert.equal(stored.manual, true);
          assert.equal(stored.seconds, 5);
          return { mode: stored.mode, engine: stored.enabled, manual: stored.manual, seconds: stored.seconds };
        });
      } else {
        let overlap;
        await check('Hands-free auto-Next with simultaneous decoded PCM', async () => {
          const before = await measure();
          const audible = before.segments.find(deck => !deck.paused && deck.duration > 20);
          assert.ok(audible, 'No suitable outgoing music');
          // Prefer the actual native slider. The fraction begins ahead of the selected overlap.
          await click(seek, 1 - 14 / audible.duration);
          await poll('seek near transition', async () => (await measure()).segments.some(deck => deck.at > audible.duration - 22), 8000);
          overlap = await poll('two active decks with audible PCM after mixer', async () => {
            const row = await measure();
            return row.phase === 'mixing' && row.segments.filter(deck => deck.rms > .0005 && !deck.paused).length === 2 && row;
          }, 28000, 50);
          assert.equal(overlap.mode, 'classic');
          const final = await poll('one audible deck, released mixer, changed track', async () => {
            const row = await measure();
            return row.completed > (before.completed ?? 0) && row.id !== before.id && row.mixerPaths === 0 && sounding(row) && row;
          }, 10000);
          return { overlap: anonymize(overlap), after: anonymize(final) };
        });
        await check('Manual Next and Pause release the overlap without losing Resume', async () => {
          const before = await measure();
          await click(next);
          const mixed = await poll('manual mixing', async () => { const row = await measure(); return row.phase === 'mixing' && row; }, 12000, 45);
          await click(pause);
          const paused = await poll('pause and release', async () => {
            const row = await measure(); return row.mixerPaths === 0 && row.segments.every(deck => deck.paused) && row;
          }, 10000);
          await click(play);
          const playing = await poll('new track retains playback after resume', async () => {
            const row = await measure(); return row.id !== before.id && sounding(row) && row;
          });
          return { overlap: anonymize(mixed), paused: anonymize(paused), resumed: anonymize(playing) };
        });
      }
    }
  } catch (error) {
    checks.push({ name: 'Preflight', status: 'BLOCKED', evidence: String(error.message).slice(0, 170) });
  }
  const frames = await page(() => window.__transitionQa?.frames ?? []).catch(() => []);
  const attempts = ['effects', 'timelab'].includes(kind) ? await page(() => window.__transitionQa?.attempts ?? []).catch(() => []) : undefined;
  const result = { kind, passed: checks.length > 0 && checks.every(item => item.status === 'PASS'), checks, latest,
    frames: frameMetrics(frames), attempts, samples };
  await fs.writeFile(report, JSON.stringify(result, null, 2), 'utf8');
  return result;
}

module.exports = { runPlaybackE2E };
