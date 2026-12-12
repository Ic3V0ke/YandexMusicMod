import { useId, useLayoutEffect, useMemo, useRef, type PointerEvent, type ReactNode } from "react";
import { createMotionSpring } from "../app-animations/motion";
import { audioLab } from "./index";
import { BAND_HZ, bandCenter, dbLabel, type Sound } from "./presets";
import { logFrequencies, responseSampler } from "./response";

const WIDTH = 504;
const HEIGHT = 124;
const EDGE = 10;
const MIN_HZ = 20;
const MAX_HZ = 20000;
const MARKS = [20, 100, 500, 1000, 5000, 20000];
const FREQS = logFrequencies(MIN_HZ, MAX_HZ, 97);
const xAt = (hz: number) => EDGE + (WIDTH - EDGE * 2) * Math.log(hz / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ);
const yAt = (db: number, range: number) => HEIGHT / 2 - (HEIGHT / 2 - EDGE) * db / range;
const CURVE_X = FREQS.map((hz) => xAt(hz).toFixed(2));

export function ResponseGraph({ sound, preamp, sampleRate, enabled, editable, comparison }: {
  sound: Sound; preamp: number; sampleRate: number; enabled: boolean; editable: boolean; comparison?: ReactNode;
}) {
  const gradient = useId();
  const svg = useRef<SVGSVGElement>(null);
  const line = useRef<SVGPathElement>(null);
  const fill = useRef<SVGPathElement>(null);
  const handles = useRef<Array<SVGGElement | null>>([]);
  const appliedRange = useRef(12);
  const sampler = useMemo(() => responseSampler(FREQS, sampleRate), [sampleRate]);
  const points = useMemo(() => sampler(sound.bands, sound.shape).map((db) => db + preamp), [sampler, sound.bands, sound.shape, preamp]);
  const range = Math.max(12, Math.ceil(Math.max(...points.map(Math.abs)) / 6) * 6);
  const spring = useRef<ReturnType<typeof createMotionSpring> | null>(null);

  function draw(values: readonly number[]) {
    const displayedRange = values.at(-1) ?? range;
    appliedRange.current = displayedRange;
    const path = CURVE_X.map((x, index) =>
      `${index ? "L" : "M"}${x},${yAt(values[index] ?? 0, displayedRange).toFixed(2)}`).join("");
    line.current?.setAttribute("d", path);
    fill.current?.setAttribute("d", `${path}V${HEIGHT}H${EDGE}Z`);
    handles.current.forEach((element, index) => {
      element?.setAttribute("transform", `translate(${values[FREQS.length + BAND_HZ.length + index]},${yAt(values[FREQS.length + index] ?? 0, displayedRange)})`);
    });
  }

  useLayoutEffect(() => {
    const target = [...points, ...sound.bands, ...BAND_HZ.map((_, index) => xAt(bandCenter(index, sound.shape))), range];
    if (!spring.current) {
      draw(target);
      spring.current = createMotionSpring(target, "panel", draw, .023, .26);
    } else spring.current.to(target);
  // The graph uses the DOM directly so display-rate animation does not re-render the panel.
  }, [points, sound.bands, sound.shape, range, editable]);
  useLayoutEffect(() => () => spring.current?.stop(), []);

  function moveBand(event: PointerEvent<SVGCircleElement>, index: number) {
    const box = svg.current?.getBoundingClientRect();
    if (!box || !box.height) return;
    const y = (event.clientY - box.top) * HEIGHT / box.height;
    audioLab.setBand(index, (HEIGHT / 2 - y) * appliedRange.current / (HEIGHT / 2 - EDGE));
  }

  return (
    <figure className="yal-response" data-enabled={enabled}>
      <figcaption className="yal-response-heading">
        <span title="Частотная характеристика">АЧХ</span>
        <span>{enabled ? dbLabel(preamp) + " Preamp" : "Предпросмотр"}</span>
        {comparison}
      </figcaption>
      <div className="yal-plot">
        <div className="yal-db-axis" aria-hidden="true"><span>+{range}</span><span>0</span><span>−{range}</span></div>
        <div>
          <svg ref={svg} className="yal-curve" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={gradient} x2="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity=".26" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            {MARKS.map((hz) => <line key={hz} className="yal-chart-grid" x1={xAt(hz)} x2={xAt(hz)} y1={EDGE} y2={HEIGHT - EDGE} />)}
            {[EDGE, HEIGHT / 2, HEIGHT - EDGE].map((y) =>
              <line key={y} className={y === HEIGHT / 2 ? "yal-chart-zero" : "yal-chart-grid"} x1={EDGE} x2={WIDTH - EDGE} y1={y} y2={y} />)}
            <path ref={fill} fill={`url(#${gradient})`} />
            <path ref={line} className="yal-chart-line" />
            {editable && BAND_HZ.map((hz, index) => (
              <g key={hz} ref={(element) => { handles.current[index] = element; }}>
                <circle className="yal-chart-dot" r="3.5" />
                <circle className="yal-chart-hit" r="10" onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  moveBand(event, index);
                }} onPointerMove={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) moveBand(event, index);
                }} />
              </g>
            ))}
          </svg>
          <div className="yal-hz-axis" aria-hidden="true">
            {MARKS.map((hz) => <span key={hz} style={{ left: `${xAt(hz) * 100 / WIDTH}%` }}>{hz < 1000 ? hz : `${hz / 1000}к`}</span>)}
          </div>
        </div>
      </div>
    </figure>
  );
}
