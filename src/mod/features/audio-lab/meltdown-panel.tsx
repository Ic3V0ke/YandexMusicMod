import { ChevronDown, Flame } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createMotionSpring } from "../app-animations/motion";
import { audioLab } from "./index";
import { DEFAULT_MELTDOWN, MELTDOWN_MODES, meltdownIsActive, meltdownPreview, meltdownTier, type MeltdownMode, type MeltdownSettings } from "./meltdown";
import { Toggle } from "./toggle";

const WIDTH = 224;
const HEIGHT = 42;
const drySamples = Array.from(meltdownPreview(0, DEFAULT_MELTDOWN.mode, 0));

function wavePath(samples: readonly number[]) {
  return samples.map((sample, index) => {
    const x = WIDTH * index / (samples.length - 1);
    const y = HEIGHT / 2 - 38 * sample;
    return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(2)}`;
  }).join(" ");
}

const dryPath = wavePath(drySamples);

function MeltdownPreview({ settings, active, expanded }: {
  settings: MeltdownSettings; active: boolean; expanded: boolean;
}) {
  const trace = useRef<SVGPathElement>(null);
  const motion = useRef<ReturnType<typeof createMotionSpring>>(null);
  const { intensity, mode, mix } = settings;
  const target = useMemo(() => active && expanded ? Array.from(meltdownPreview(intensity, mode, mix)) : drySamples,
    [active, expanded, intensity, mode, mix]);

  useEffect(() => {
    const spring = createMotionSpring(drySamples, "panel", (samples) => {
      trace.current?.setAttribute("d", wavePath(samples));
    }, .0003, .015);
    motion.current = spring;
    return () => { spring.stop(); motion.current = null; };
  }, []);

  useEffect(() => {
    motion.current?.to(target, !expanded);
  }, [target, expanded]);

  return (
    <figure className="yal-meltdown-preview">
      <figcaption>Форма сигнала · тестовый тон</figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        <path className="yal-meltdown-axis" d={`M0 ${HEIGHT / 2}H${WIDTH}`} />
        <path className="yal-meltdown-dry" d={dryPath} />
        <path className="yal-meltdown-trace" ref={trace} d={dryPath} />
      </svg>
    </figure>
  );
}

export function MeltdownPanel({ settings, available, comparing }: {
  settings: MeltdownSettings; available: boolean; comparing: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [controlsMounted, setControlsMounted] = useState(false);
  const changeExpanded = (next: boolean) => { if (next) setControlsMounted(true); setExpanded(next); };
  const [mixOpen, setMixOpen] = useState(false);
  const { enabled, intensity, mode, mix } = settings;
  const active = meltdownIsActive(settings) && available && !comparing;
  const tier = meltdownTier(intensity);

  return (
    <section className="yal-meltdown" aria-label="BASS MELTDOWN" data-active={active}>
      <div className="yal-meltdown-head">
        <button className="yal-meltdown-expand" type="button" aria-expanded={expanded}
          aria-controls="yal-meltdown-controls" onClick={() => changeExpanded(!expanded)}>
          <span className="yal-orbit-indicator" aria-hidden="true"><Flame /></span>
          <span className="yal-orbit-title">
            <strong>BASS MELTDOWN</strong>
            <small>{!enabled ? "Выкл." : comparing ? "Оригинал A" : mix === 0 ? "Чистый сигнал" : `${tier} · ${intensity}%`}</small>
          </span>
          <ChevronDown className="yal-orbit-chevron" aria-hidden="true" />
        </button>
        <Toggle checked={enabled} disabled={!available} labelHidden onChange={(value) => {
          audioLab.setMeltdown({ enabled: value });
          if (value) changeExpanded(true);
        }}>BASS MELTDOWN</Toggle>
      </div>
      <div id="yal-meltdown-controls" className="yal-disclosure" data-expanded={expanded} inert={!expanded}>
        <div>
          {controlsMounted && <fieldset className="yal-orbit-settings yal-meltdown-settings" disabled={!available}>
            <label className="yal-band yal-meltdown-intensity">
              <span className="yal-band-label"><span>Степень перегруза</span><output>{intensity}%</output></span>
              <input type="range" min="0" max="100" step="1" value={intensity} aria-label="Степень перегруза"
                aria-valuetext={`${intensity}% · ${tier}`}
                onChange={(event) => audioLab.setMeltdown({ intensity: event.currentTarget.valueAsNumber })} />
            </label>
            <div className="yal-meltdown-character">
              <span id="yal-meltdown-mode-label">Характер перегруза</span>
              <div role="group" aria-labelledby="yal-meltdown-mode-label" className="yal-meltdown-modes">
                {(Object.keys(MELTDOWN_MODES) as MeltdownMode[]).map((id) => (
                  <button type="button" key={id} aria-pressed={mode === id}
                    onClick={() => audioLab.setMeltdown({ mode: id })}>{MELTDOWN_MODES[id]}</button>
                ))}
              </div>
            </div>
            <MeltdownPreview settings={settings} active={active} expanded={expanded} />
            <button type="button" className="yal-meltdown-details" aria-expanded={mixOpen}
              aria-controls="yal-meltdown-mix" onClick={() => setMixOpen(!mixOpen)}>
              Дополнительно <ChevronDown className="yal-orbit-chevron" aria-hidden="true" />
            </button>
            <div id="yal-meltdown-mix" className="yal-disclosure" data-expanded={mixOpen} inert={!mixOpen}>
              <div>
                <label className="yal-band yal-meltdown-intensity">
                  <span className="yal-band-label"><span>Dry/Wet</span><output>{mix}% Wet</output></span>
                  <input type="range" min="0" max="100" step="1" value={mix} aria-label="Dry/Wet"
                    aria-valuetext={`${mix}% Wet`}
                    onChange={(event) => audioLab.setMeltdown({ mix: event.currentTarget.valueAsNumber })} />
                </label>
              </div>
            </div>
          </fieldset>}
        </div>
      </div>
    </section>
  );
}
