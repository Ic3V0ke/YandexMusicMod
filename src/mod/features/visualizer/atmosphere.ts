export const VIBE_ANIMATION = '[class*="VibePage_vibeAnimation__"]';
const VIBE_PAGE = '[class*="VibePage_root__"]';
const VIEWPORT = '[class*="Content_root__"]';

/** Растушёвывает анимацию до фактических границ обрезки, включая панель заголовка. */
export function startVibeAtmosphere(intensity: number) {
  let active: { animation: HTMLElement; viewport: HTMLElement } | undefined;
  let currentIntensity = intensity;
  let lastGeometry = "";

  function updateGeometry() {
    if (!active) return;
    const { animation, viewport } = active;
    const clip = viewport.getBoundingClientRect();
    const bounds = animation.getBoundingClientRect();
    if (!bounds.width || !bounds.height || !clip.width || !clip.height) return;

    const left = Math.max(0, clip.left) - bounds.left;
    const right = Math.min(window.innerWidth, clip.right) - bounds.left;
    const top = Math.max(0, clip.top) - bounds.top;
    const bottom = Math.min(window.innerHeight, clip.bottom) - bounds.top;
    const width = Math.max(0, right - left);
    const height = Math.max(0, bottom - top);
    const stops = {
      "left-start": left,
      "left-end": left + width * 0.48,
      "right-start": right - Math.min(200, width * 0.24),
      "right-end": right,
      "top-start": top,
      "top-end": top + Math.min(125, height * 0.16),
      "bottom-start": bottom - Math.min(145, height * 0.19),
      "bottom-end": bottom,
    };

    const geometry = Object.values(stops).map(Math.round).join("|");
    if (geometry === lastGeometry) return;
    lastGeometry = geometry;
    for (const [stop, value] of Object.entries(stops)) {
      animation.style.setProperty(`--ymv-${stop}`, `${Math.round(value)}px`);
    }
    animation.setAttribute("data-ymv-atmosphere", "");
  }

  function setIntensity(value: number) {
    currentIntensity = value;
    active?.animation.style.setProperty("--ymv-native-intensity", String(value / 100));
  }

  const resize = new ResizeObserver(updateGeometry);
  function sync() {
    const animation = document.querySelector<HTMLElement>(`${VIBE_PAGE} ${VIBE_ANIMATION}`);
    const viewport = animation?.closest<HTMLElement>(VIEWPORT);
    if (!active && (!animation || !viewport)) return;
    if (animation === active?.animation && viewport === active?.viewport) return;

    resize.disconnect();
    active?.animation.removeAttribute("data-ymv-atmosphere");
    active = undefined;
    lastGeometry = "";
    if (!animation || !viewport) return;

    active = { animation, viewport };
    setIntensity(currentIntensity);
    updateGeometry();
    resize.observe(animation);
    resize.observe(viewport);
  }

  new MutationObserver(sync).observe(document.body, { subtree: true, childList: true });
  window.addEventListener("resize", updateGeometry);
  sync();
  return setIntensity;
}
