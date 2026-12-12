import { withChroma } from "../color/interpolation";
import { PaletteTransition } from "../color/palette-transition";
import { extractPalette, type Palette } from "../immersive-player/palette";
import { parseCover } from "../immersive-player/track-watch";
import { coverUrl, readNowPlaying } from "../stats/playback";
import { createAmbientView } from "./view";
import { buildVibeColors, renderVibeColors, type VibeColorFrame, type VibeColorMode } from "../visualizer/colors";
import { ambientSettings } from "./settings";

/** One palette and clock for all routes. The visualizer supplies the app's animation frames. */
export function startAmbientEngine(
  mode: VibeColorMode,
  shaderIntensity: number,
  shaderScale: number,
  paintScene: (colors: VibeColorFrame) => void,
  wake: () => void,
) {
  let settings = ambientSettings.get();
  let cover: Palette | null = null;
  let requested: string | undefined;
  let sequence = 0;
  let retryAfter = Infinity;
  let glow = 0;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function target() {
    const colors = renderVibeColors(buildVibeColors(cover, mode));
    if (settings.saturation < 100) {
      for (const role of Object.keys(colors) as Array<keyof VibeColorFrame>) {
        colors[role] = withChroma(colors[role], settings.saturation / 100);
      }
    }
    return colors;
  }

  const transition = new PaletteTransition(target());
  const view = createAmbientView(shaderIntensity, shaderScale, wake);

  function publish() {
    const colors = transition.colors;
    view.setColors(colors);
    paintScene(colors);
    document.documentElement.toggleAttribute("data-yavibe-palette-transition", transition.active);
  }

  function retarget() {
    const duration = reducedMotion.matches ? 0 : settings.duration;
    if (transition.retarget(target(), performance.now(), duration)) {
      publish();
      if (transition.active) wake();
    }
  }

  async function refresh() {
    if (document.hidden) return;
    const track = readNowPlaying();
    if (track?.playing && usesAudio()) wake();
    const url = coverUrl(track?.cover, 200);
    if (url === requested && Date.now() < retryAfter) return;
    requested = url;
    const request = ++sequence;
    retryAfter = Infinity;
    if (!url) return;

    const palette = await extractPalette(url, parseCover(url)?.key ?? url);
    if (request !== sequence) return;
    if (coverUrl(readNowPlaying()?.cover, 200) !== url) {
      retryAfter = 0;
      return;
    }
    if (!palette) {
      retryAfter = Date.now() + 10_000;
      return;
    }
    cover = palette;
    retarget();
  }

  function usesAudio() {
    return settings.global && settings.reactive && settings.intensity > 0 && !reducedMotion.matches;
  }

  function advance(time: number, dt: number, playing: boolean, energy: number) {
    view.sync();
    if (transition.advance(time)) publish();
    if (usesAudio()) {
      const desired = playing ? energy * .29 : 0;
      glow += (desired - glow) * (1 - Math.exp(-dt * (desired > glow ? 9 : 5)));
      if (glow < .001) glow = 0;
    } else {
      glow = 0;
    }
    view.setPulse(glow);
    return transition.active || (usesAudio() && (playing || glow > 0));
  }

  function applySettings() {
    const previous = settings;
    settings = ambientSettings.get();
    view.setOptions(settings);
    if (settings.saturation !== previous.saturation) retarget();
    wake();
  }

  view.setOptions(settings);
  publish();
  ambientSettings.subscribe(applySettings);
  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches && transition.active) {
      transition.finish();
      publish();
    }
    wake();
  });
  void refresh();
  window.setInterval(() => void refresh(), 400);

  return {
    get colors() { return transition.colors; },
    advance,
    usesAudio,
    refresh,
    setShaderIntensity: view.setShaderIntensity,
    setShaderScale: view.setShaderScale,
    setWaveColorMode(next: VibeColorMode) {
      if (next === mode) return;
      mode = next;
      retarget();
    },
  };
}
