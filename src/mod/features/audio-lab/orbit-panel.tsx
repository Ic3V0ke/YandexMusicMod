import { ChevronDown, Headphones, Orbit, RotateCcw, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cancelMotionFrame, scheduleMotionFrame, subscribeMotion } from "../app-animations/motion";
import { audioLab } from "./index";
import { orbitIsActive, SPEEDS, type OrbitSettings, type OrbitSpeed } from "./orbit";
import { Toggle } from "./toggle";

export function OrbitPanel({ settings, available, comparing, animateThumbnail = true }: {
  settings: OrbitSettings; available: boolean; comparing: boolean; animateThumbnail?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [controlsMounted, setControlsMounted] = useState(false);
  const changeExpanded = () => { if (!expanded) setControlsMounted(true); setExpanded(!expanded); };
  const position = useRef<HTMLSpanElement>(null);
  const { enabled, depth, speed, direction, bassLock } = settings;
  const moving = animateThumbnail && orbitIsActive(settings) && available && !comparing;

  useEffect(() => {
    const render = (_seconds: number, settle: boolean) => {
      const phase = moving && !settle ? audioLab.orbitPhase() : 0;
      const radius = moving && !settle ? depth / 100 : 0;
      const x = 20 * radius * Math.sin(phase);
      const y = -10 * radius * Math.cos(phase);
      if (position.current) position.current.style.translate = `${x.toFixed(2)}px ${y.toFixed(2)}px`;
      return moving && !settle;
    };
    const refresh = () => scheduleMotionFrame(render);
    if (moving) refresh();
    else render(0, true);
    const unsubscribe = subscribeMotion(refresh);
    return () => { unsubscribe(); cancelMotionFrame(render); };
  }, [moving, depth]);

  return (
    <section className="yal-orbit" aria-label="8D ORBIT" data-active={moving}>
      <div className="yal-orbit-head">
        <button className="yal-orbit-expand" type="button" aria-expanded={expanded} aria-controls="yal-orbit-controls"
          onClick={changeExpanded}>
          <span className="yal-orbit-indicator" aria-hidden="true">
            <Orbit /><span className="yal-orbit-dot" ref={position} />
          </span>
          <span className="yal-orbit-title"><strong>8D ORBIT</strong><small>Стереодвижение в наушниках</small></span>
          <ChevronDown className="yal-orbit-chevron" aria-hidden="true" />
        </button>
        <Toggle checked={enabled} disabled={!available} labelHidden onChange={(value) => audioLab.setOrbit({ enabled: value })}>8D ORBIT</Toggle>
      </div>
      <div id="yal-orbit-controls" className="yal-disclosure" data-expanded={expanded} inert={!expanded}>
        <div>
          {controlsMounted && <fieldset className="yal-orbit-settings" disabled={!available}>
            <label className="yal-band yal-orbit-depth">
              <span className="yal-band-label"><span>Глубина движения</span><output>{depth}%</output></span>
              <input type="range" min="0" max="100" step="1" value={depth} aria-label="Глубина 8D ORBIT"
                aria-valuetext={`${depth}%`} onChange={(event) => audioLab.setOrbit({ depth: event.currentTarget.valueAsNumber })} />
            </label>
            <div className="yal-orbit-rates" aria-label="Скорость 8D ORBIT">
              {(Object.keys(SPEEDS) as OrbitSpeed[]).map((id) => (
                <button key={id} type="button" aria-pressed={id === speed} onClick={() => audioLab.setOrbit({ speed: id })}>
                  <span>{SPEEDS[id].label}</span><small>{SPEEDS[id].period} с</small>
                </button>
              ))}
            </div>
            <div className="yal-orbit-direction" aria-label="Направление 8D ORBIT">
              <button type="button" aria-pressed={direction === "clockwise"} onClick={() => audioLab.setOrbit({ direction: "clockwise" })}>По часовой</button>
              <button type="button" aria-pressed={direction === "counterclockwise"}
                onClick={() => audioLab.setOrbit({ direction: "counterclockwise" })}>Против часовой</button>
            </div>
            <div className="yal-orbit-controls-tail">
              <div className="yal-bass-lock" data-locked={bassLock}><ShieldCheck aria-hidden="true" />
                <Toggle checked={bassLock} onChange={(value) => audioLab.setOrbit({ bassLock: value })}>BASS LOCK</Toggle>
              </div>
              <button className="yal-text-button" type="button" onClick={audioLab.resetOrbit}><RotateCcw /> Сбросить 8D</button>
            </div>
            <p className="yal-orbit-note"><Headphones aria-hidden="true" /> BASS LOCK держит низкие частоты в центре.</p>
          </fieldset>}
        </div>
      </div>
    </section>
  );
}
