// Закреп вайбов «Моей волны». У каждого вайба в колесе появляется кнопка с булавкой,
// закреплённые вайбы собираются в строку под плеером и запускаются оттуда в один клик,
// даже когда сервер перестал показывать их в колесе
import { getSonata } from "~/mod/features/stats/playback";

import "./vibe-pins.css";

const STORAGE_KEY = "vibePins/items";
const MAX_PINS = 12;
// Так же приложение подписывает запуск волны из колеса на главной
const FROM = "desktop-main-radio-wheel-default";

const WHEEL_ITEM = '[class*="WheelItem_root"]';
// Булавка сидит в углу обложки: правый край колеса приложение гасит маской, там кнопку было почти не видно
const WHEEL_COVER = '[class*="WheelItem_coverContainer"]';
const VIBE_META = '[class*="VibePage_meta__"]';

export type PinnedVibe = {
  id: string;
  seeds: string[];
  title: string;
  /** «Моя волна по жанру», «под занятие» */
  description?: string;
  /** Шаблон обложки с "%%" */
  cover?: string;
  color?: string;
};

let pins: PinnedVibe[] = [];

const sameSeeds = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

function coverSrc(uri: string | undefined, size = 100): string | undefined {
  if (!uri) return undefined;
  return "https://" + uri.replace(/^https?:\/\//, "").replace("%%", `${size}x${size}`);
}

// ---------- Данные вайба из колеса ----------

/** Данные пункта колеса лежат в props его react компонента: поднимаемся по fiber до prop item */
function readWheelItem(element: Element): PinnedVibe | null {
  const key = Object.keys(element).find((k) => k.startsWith("__reactFiber$"));
  if (!key) return null;
  let fiber = (element as any)[key];
  let item: any = null;
  for (let i = 0; i < 8 && fiber; i++, fiber = fiber.return) {
    if (fiber.memoizedProps?.item?.data) {
      item = fiber.memoizedProps.item;
      break;
    }
  }
  if (!item || item.type !== "WAVE") return null;

  const seeds: unknown = item.data.seeds;
  if (!Array.isArray(seeds) || seeds.length === 0 || !seeds.every((s) => typeof s === "string")) return null;
  // «Встряхнуть Мою волну» каждый раз получает новый сид со временем, закреплять его бессмысленно
  if (seeds.some((s: string) => s.includes("reshuffle"))) return null;

  return {
    id: String(item.id ?? seeds.join(",")),
    seeds: [...seeds],
    title: String(item.data.title ?? "Вайб"),
    description: item.data.description ? String(item.data.description) : undefined,
    cover: item.data.agent?.cover?.uri ?? item.data.imageUrl ?? undefined,
    color: item.data.agent?.cover?.color ?? item.data.backgroundColor ?? undefined,
  };
}

// ---------- Хранилище ----------

function savePins() {
  window.yandexMusicMod.setStorageValue(STORAGE_KEY, pins);
}

function isPinned(vibe: PinnedVibe) {
  return pins.some((pin) => pin.id === vibe.id || sameSeeds(pin.seeds, vibe.seeds));
}

function togglePin(vibe: PinnedVibe): boolean {
  if (isPinned(vibe)) {
    pins = pins.filter((pin) => !(pin.id === vibe.id || sameSeeds(pin.seeds, vibe.seeds)));
  } else {
    if (pins.length >= MAX_PINS) return false;
    pins = [...pins, vibe];
  }
  savePins();
  scheduleUpdate();
  return true;
}

// ---------- Запуск ----------

/** Сиды волны, которая играет сейчас, если играет именно волна */
function currentSeeds(): string[] | null {
  try {
    const context = getSonata()?.state?.currentContext?.value;
    const seeds = context?.observableActiveSession?.value?.wave?.seeds ?? context?.contextData?.seeds;
    return Array.isArray(seeds) ? seeds : null;
  } catch {
    return null;
  }
}

function isPlaying(): boolean {
  try {
    return getSonata()?.state?.playerState?.status?.value === "playing";
  } catch {
    return false;
  }
}

/** Тот же вызов, которым приложение запускает волну по клику на вайб в колесе */
async function playVibe(vibe: PinnedVibe): Promise<boolean> {
  const sonata = getSonata();
  if (!sonata) return false;
  try {
    await sonata.playContext({
      contextData: {
        type: "vibe",
        meta: { id: String([...vibe.seeds].sort()) },
        seeds: vibe.seeds,
        from: FROM,
        includeTracksInResponse: true,
        interactive: true,
      },
      loadContextMeta: true,
    });
    return true;
  } catch (e) {
    console.warn("[vibe-pins] не удалось запустить вайб", e);
    return false;
  }
}

// ---------- Булавка в колесе ----------

const PIN_PATH =
  "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z";

/** Булавка: в закреплённом вайбе стоит прямо и закрашена */
const PIN_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PIN_PATH}"/></svg>`;

function ensurePinButton(itemEl: HTMLElement, vibe: PinnedVibe) {
  const host = itemEl.querySelector<HTMLElement>(WHEEL_COVER) ?? itemEl;
  let button = itemEl.querySelector<HTMLButtonElement>(".ymm-pin");
  if (!button) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "ymm-pin";
    button.innerHTML = PIN_SVG;
  }
  if (button.parentElement !== host) host.append(button);
  const pinned = isPinned(vibe);
  if (button.dataset.vibeId !== vibe.id || button.getAttribute("aria-pressed") !== String(pinned)) {
    button.dataset.vibeId = vibe.id;
    button.setAttribute("aria-pressed", String(pinned));
    const label = pinned ? `Открепить «${vibe.title}»` : `Закрепить «${vibe.title}»`;
    button.setAttribute("aria-label", label);
    button.title = label;
  }
}

function playOnce(element: Element, className: string) {
  element.classList.remove(className);
  void (element as HTMLElement).offsetWidth;
  element.classList.add(className);
}

// Колесо - swiper, а пункт запускает волну по клику. Перехватываем события на window в фазе захвата,
// раньше swiper и обработчиков react, чтобы нажатие на булавку не листало колесо и не включало вайб
function interceptPinEvents() {
  const swallow = (e: Event) => {
    const target = e.target as Element | null;
    const button = target?.closest?.(".ymm-pin");
    if (!button) return;
    e.stopPropagation();
    if (e.type === "click") {
      e.preventDefault();
      const itemEl = button.closest(WHEEL_ITEM);
      const vibe = itemEl ? readWheelItem(itemEl) : null;
      if (!vibe) return;
      if (togglePin(vibe)) {
        ensurePinButton(itemEl as HTMLElement, vibe);
        playOnce(button, button.getAttribute("aria-pressed") === "true" ? "ymm-pin-drop" : "ymm-pin-lift");
      } else {
        playOnce(button, "ymm-pin-deny");
      }
    }
  };
  for (const type of ["pointerdown", "mousedown", "touchstart", "click", "dblclick"]) {
    window.addEventListener(type, swallow, { capture: true, passive: false });
  }
}

// ---------- Строка закреплённых ----------

let stripEl: HTMLElement | null = null;

function renderStrip(meta: Element) {
  if (pins.length === 0) {
    stripEl?.remove();
    return;
  }

  if (!stripEl) {
    stripEl = document.createElement("section");
    stripEl.className = "ymm-pins";
    stripEl.setAttribute("aria-label", "Закреплённые вайбы");
    stripEl.addEventListener("click", onStripClick);
  }
  if (stripEl.parentElement !== meta || stripEl.nextElementSibling) meta.append(stripEl);

  const current = currentSeeds();
  const playing = isPlaying();
  const key = JSON.stringify([pins.map((p) => p.id), current, playing]);
  if (stripEl.dataset.key === key) return;
  const firstRender = !stripEl.dataset.key;
  stripEl.dataset.key = key;

  const chips = pins
    .map((pin, i) => {
      const active = !!current && sameSeeds(current, pin.seeds);
      const src = coverSrc(pin.cover, 100);
      const color = pin.color && /^#[0-9a-f]{3,8}$/i.test(pin.color) ? pin.color : "#888888";
      return `<div class="ymm-pins-chip${active ? " is-active" : ""}${active && playing ? " is-playing" : ""}" style="--c:${color};--n:${i}" data-index="${i}">
        <button type="button" class="ymm-pins-play" data-action="play" data-index="${i}" title="${escapeHtml(pin.description ? `${pin.description} ${pin.title}` : pin.title)}">
          <span class="ymm-pins-cover">${src ? `<img src="${src}" alt="" draggable="false">` : ""}</span>
          <span class="ymm-pins-title">${escapeHtml(pin.title)}</span>
          <span class="ymm-pins-eq" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        <button type="button" class="ymm-pins-unpin" data-action="unpin" data-index="${i}" aria-label="Открепить «${escapeHtml(pin.title)}»" title="Открепить">
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        </button>
      </div>`;
    })
    .join("");

  stripEl.dataset.enter = String(firstRender);
  stripEl.innerHTML = `<div class="ymm-pins-head">${PIN_SVG}<span>Закреплённые вайбы</span><span class="ymm-pins-count">${pins.length}</span></div>
    <div class="ymm-pins-row">${chips}</div>`;
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

async function onStripClick(e: MouseEvent) {
  const button = (e.target as Element).closest<HTMLButtonElement>("button[data-action]");
  if (!button) return;
  const pin = pins[Number(button.dataset.index)];
  if (!pin) return;
  const chip = button.closest(".ymm-pins-chip");

  if (button.dataset.action === "unpin") {
    togglePin(pin);
    return;
  }

  const current = currentSeeds();
  if (current && sameSeeds(current, pin.seeds) && isPlaying()) {
    if (chip) playOnce(chip, "is-bump");
    return;
  }
  chip?.classList.add("is-loading");
  const ok = await playVibe(pin);
  chip?.classList.remove("is-loading");
  if (!ok && chip) playOnce(chip, "is-deny");
  setTimeout(scheduleUpdate, 400);
}

// ---------- Обход страницы ----------

let raf = 0;

function update() {
  raf = 0;
  document.querySelectorAll<HTMLElement>(WHEEL_ITEM).forEach((element) => {
    const vibe = readWheelItem(element);
    if (vibe) ensurePinButton(element, vibe);
    else element.querySelector(".ymm-pin")?.remove();
  });

  const meta = document.querySelector(VIBE_META);
  if (meta) renderStrip(meta);
  else if (stripEl?.isConnected) stripEl.remove();
}

function scheduleUpdate() {
  if (!raf) raf = requestAnimationFrame(update);
}

async function init() {
  const stored = await window.yandexMusicMod.getStorageValue(STORAGE_KEY);
  if (Array.isArray(stored)) {
    pins = stored.filter((pin) => pin && typeof pin.id === "string" && Array.isArray(pin.seeds)).slice(0, MAX_PINS);
  }

  window.yandexMusicMod.onStorageChanged((key: string, value: any) => {
    if (key !== STORAGE_KEY || !Array.isArray(value)) return;
    pins = value;
    scheduleUpdate();
  });

  interceptPinEvents();

  const observer = new MutationObserver(scheduleUpdate);
  observer.observe(document.body, { childList: true, subtree: true });
  // Играет ли закреплённый вайб: состояние плеера меняется без изменений в DOM, проверяем раз в пару секунд
  setInterval(() => {
    if (stripEl?.isConnected) scheduleUpdate();
  }, 2000);
  scheduleUpdate();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void init());
else void init();
