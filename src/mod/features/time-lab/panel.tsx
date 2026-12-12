import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, Clock3, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createMotionSpring } from "../app-animations/motion";
import { useLabDialog } from "../audio-lab/dialog-motion";
import { audioLab } from "../audio-lab";
import { Toggle } from "../audio-lab/toggle";
import { timeLab } from "./index";
import { DEFAULT_REVERB, MAX_RATE, MAX_TIME_PRESETS, MIN_RATE, TIME_NAME_LIMIT, TIME_PRESETS, timeRate } from "./profile";
import { TIME_LAB_ID, timeLabOpening } from "./trigger";
import "./time-lab.css";

const formatRate = (rate: number) => `${rate.toFixed(2)}×`;
const percent = (value: number) => `${value}%`;
const seconds = (value: number) => `${value.toFixed(1)} с`;

function Range({ label, value, min = 0, max = 100, step = 1, format = percent, disabled, onChange }: {
  label: string; value: number; min?: number; max?: number; step?: number; format?: (value: number) => string;
  disabled?: boolean; onChange: (value: number) => void;
}) {
  return <label className="ytl-range yal-band">
    <span className="yal-band-label"><span>{label}</span><output>{format(value)}</output></span>
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label} aria-valuetext={format(value)}
      disabled={disabled} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
  </label>;
}

function RateDial({ rate }: { rate: number }) {
  const needle = useRef<SVGGElement>(null);
  const spring = useRef<ReturnType<typeof createMotionSpring> | null>(null);
  const angle = (rate - MIN_RATE) / (MAX_RATE - MIN_RATE) * 188 - 94;
  const initialAngle = useRef(angle);
  useLayoutEffect(() => {
    const motion = createMotionSpring([initialAngle.current], "panel", ([value = 0]) =>
      needle.current?.setAttribute("transform", `rotate(${value} 60 60)`), .025, .06);
    spring.current = motion;
    return () => { motion.stop(); spring.current = null; };
  }, []);
  useLayoutEffect(() => { spring.current?.to([angle]); }, [angle]);
  return <div className="ytl-dial" aria-hidden="true">
    <svg viewBox="0 0 120 84" fill="none">
      <path d="M17 66a44 44 0 1 1 86 0" pathLength="48" strokeDasharray=".38 .62" />
      <path className="ytl-dial-arc" d="M21 66a40 40 0 1 1 78 0" />
      <g ref={needle} transform={`rotate(${initialAngle.current} 60 60)`}>
        <path className="ytl-dial-needle" d="M60 11v9" />
      </g>
    </svg>
    <span>{formatRate(rate)}</span>
  </div>;
}

function TimeLabDialog({ anchor }: { anchor: HTMLButtonElement }) {
  const { profile, inRoom, roomRate, legacy } = useSyncExternalStore(timeLab.subscribe, timeLab.snapshot);
  const { available } = useSyncExternalStore(audioLab.subscribe, audioLab.snapshot);
  const [advanced, setAdvanced] = useState(false);
  const [name, setName] = useState("");
  const [removing, setRemoving] = useState("");
  const closeButton = useRef<HTMLButtonElement>(null);
  const { setElement, close } = useLabDialog(anchor, timeLabOpening);
  const { enabled, sound, saved, selected } = profile;
  const rate = timeRate(profile, roomRate);
  const selectedPreset = [...TIME_PRESETS, ...saved].find((item) => item.id === selected);
  const setRate = (value: number) => timeLab.edit({ rate: value });
  const setReverb = (key: keyof typeof sound.reverb, value: number) => timeLab.edit({ reverb: { ...sound.reverb, [key]: value } });

  return <Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="yal-overlay" />
      <Dialog.Content id={TIME_LAB_ID} ref={setElement}
        className="yal-panel ytl-panel yavibe-ui-panel yavibe-ui-theme yavibe-glass-theme"
        onOpenAutoFocus={(event) => { event.preventDefault(); closeButton.current?.focus({ preventScroll: true }); }}
        onCloseAutoFocus={(event) => { event.preventDefault(); if (anchor.isConnected) anchor.focus({ preventScroll: true }); }}>
        <header className="yal-header">
          <span className="yal-mark" aria-hidden="true"><Clock3 /></span>
          <Dialog.Title>Time Lab</Dialog.Title>
          <Toggle checked={enabled} onChange={timeLab.setEnabled} disabled={!available}>Time Lab</Toggle>
          <button type="button" ref={closeButton} className="yal-icon yal-close" onClick={close} aria-label="Закрыть Time Lab"><X /></button>
        </header>
        <Dialog.Description className="sr-only">Скорость, тональность и реверберация</Dialog.Description>
        <div className="yal-scroll ytl-scroll">
          <section className="ytl-speed">
            <RateDial rate={rate} />
            <h3>{selectedPreset?.name ?? "CUSTOM"}</h3>
            <div className="ytl-speed-controls">
              <Range label="Скорость воспроизведения" value={roomRate ?? sound.rate} min={MIN_RATE} max={MAX_RATE} step={.01}
                format={formatRate} disabled={!available || roomRate !== undefined} onChange={setRate} />
              <button type="button" className="yal-icon" title="Сбросить скорость до 1.00×" aria-label="Сбросить скорость"
                disabled={!available || roomRate !== undefined || sound.rate === 1} onClick={() => setRate(1)}><RotateCcw /></button>
            </div>
          </section>
          {inRoom && <p className="ytl-room" role="status">{legacy ? "Для общей скорости всем нужна версия 2.0.1. Сейчас 1.00×." :
            roomRate !== undefined ? "Скорость задаёт ведущий." : "Вы задаёте скорость для всех."} Тональность и реверберация действуют только у вас.</p>}
          {!available && <p className="ytl-room" role="status">Плеер загружается.</p>}
          <div className="ytl-presets" role="group" aria-label="Пресеты Time Lab">
            {TIME_PRESETS.map(({ id, name, sound }) =>
              <button type="button" key={id} data-time-preset={id} aria-pressed={selected === id} disabled={!available}
                onClick={() => timeLab.select(id)}>
                <span>{name}</span><small>{formatRate(sound.rate)}</small>
              </button>)}
          </div>
          {saved.length > 0 && <div className="ytl-presets ytl-saved" role="group" aria-label="Мои пресеты Time Lab">
            {saved.map(({ id, name, sound }) =>
              <button type="button" key={id} aria-pressed={selected === id} disabled={!available}
                onClick={() => timeLab.select(id)}><span>{name}</span><small>{formatRate(sound.rate)}</small></button>)}
          </div>}
          <div className="ytl-actions">
            <button type="button" className="yal-secondary" aria-expanded={advanced} aria-controls="ytl-advanced"
              onClick={() => setAdvanced(!advanced)}><ChevronDown />Расширенные настройки</button>
            <button type="button" className="yal-secondary" disabled={!enabled && selected === "original"}
              onClick={timeLab.reset}><RotateCcw />Оригинал</button>
          </div>
          <div id="ytl-advanced" className="yal-disclosure" data-expanded={advanced} inert={!advanced}>
            <div>
              <div className="ytl-advanced">
                <Range label="Точная скорость" value={roomRate ?? sound.rate} min={MIN_RATE} max={MAX_RATE} step={.01}
                  format={formatRate} disabled={!available || roomRate !== undefined} onChange={setRate} />
                <Toggle checked={sound.preservePitch} disabled={!available}
                  onChange={(preservePitch) => timeLab.edit({ preservePitch })}>Сохранять оригинальную тональность</Toggle>
                <div className="ytl-reverb">
                  <Range label="Интенсивность реверберации" value={sound.reverb.level} onChange={(value) => setReverb("level", value)} />
                  <Range label="Dry/Wet" value={sound.reverb.mix} onChange={(value) => setReverb("mix", value)} />
                  <Range label="Размер пространства" value={sound.reverb.size} onChange={(value) => setReverb("size", value)} />
                  <Range label="Затухание" value={sound.reverb.decay} min={.3} max={3.8} step={.1}
                    format={seconds} onChange={(value) => setReverb("decay", value)} />
                </div>
                <button type="button" className="yal-secondary" onClick={() => timeLab.edit({ reverb: DEFAULT_REVERB })}><RotateCcw />Сбросить реверберацию</button>
                <form className="ytl-save" onSubmit={(event) => { event.preventDefault(); if (name.trim()) { timeLab.save(name); setName(""); } }}>
                  <input aria-label="Название пресета Time Lab" value={name} onChange={(event) => setName(event.currentTarget.value)}
                    maxLength={TIME_NAME_LIMIT} placeholder="Название пресета" />
                  <button className="yal-icon" type="submit" disabled={!name.trim() || saved.length >= MAX_TIME_PRESETS} aria-label="Сохранить пресет Time Lab"><Plus /></button>
                </form>
                {saved.some(({ id }) => id === selected) && (removing === selected
                  ? <div className="ytl-actions">
                    <button className="yal-secondary" type="button" onClick={() => { timeLab.remove(selected); setRemoving(""); }}>Удалить пресет</button>
                    <button className="yal-secondary" type="button" onClick={() => setRemoving("")}>Отмена</button>
                  </div>
                  : <button className="yal-secondary" type="button" onClick={() => setRemoving(selected)}><Trash2 />Удалить свой пресет</button>)}
              </div>
            </div>
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function TimeLabPanel() {
  const anchor = useSyncExternalStore(timeLabOpening.subscribe, timeLabOpening.snapshot);
  return anchor ? <TimeLabDialog anchor={anchor} /> : null;
}
