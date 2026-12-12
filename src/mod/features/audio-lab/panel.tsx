import { createPortal } from "react-dom";
import {
  Activity, AudioLines, Check, ChevronDown, Gem, Layers3, MicVocal, Pencil, Plus,
  RotateCcw, Trash2, Waves, X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLabDialog } from "./dialog-motion";
import { ResponseGraph } from "./graph";
import { GUARD_KNEE } from "./engine";
import { audioLab, classicName } from "./index";
import { meltdownIsActive } from "./meltdown";
import { MeltdownPanel } from "./meltdown-panel";
import { OrbitPanel } from "./orbit-panel";
import { NAME_LIMIT, type SavedPreset } from "./profile";
import { BAND_HZ, BAND_LIMIT, FACTORY, FLAT, PREAMP_MAX, PREAMP_MIN, bandCenter, clamp, dbLabel, frequencyLabel, gainToDb } from "./presets";
import { effectivePreamp, referenceLevel } from "./response";
import { Toggle } from "./toggle";
import { AUDIO_LAB_ID, labOpening } from "./triggers";
import "./audio-lab.css";

const PRESET_ICONS = [Activity, AudioLines, Waves, Layers3, Gem, MicVocal];

function GainControl({ label, db, min, max, onChange }: {
  label: string; db: number; min: number; max: number; onChange: (value: number) => void;
}) {
  return (
    <div className="yal-band">
      <label>
        <span className="yal-band-label"><span>{label}</span><output>{dbLabel(db)}</output></span>
        <input type="range" min={min} max={max} step=".5" value={db} aria-label={label}
          aria-valuetext={dbLabel(db)} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
      </label>
      <button className="yal-icon yal-band-reset" type="button" aria-label={`Сбросить ${label}`}
        title={`Сбросить ${label}`} disabled={db === 0} onClick={() => onChange(0)}><RotateCcw /></button>
    </div>
  );
}

function PeakMeter({ enabled }: { enabled: boolean }) {
  const meter = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    let peak = 0;
    function sync() {
      clearInterval(timer);
      const active = enabled && !document.hidden;
      audioLab.setMetering(active);
      const element = meter.current;
      if (!element || !active) return;
      timer = setInterval(() => {
        peak = Math.max(audioLab.samplePeak(), peak * .66);
        element.style.setProperty("--yal-peak", String(clamp((gainToDb(peak) + 32) / 32, 0, 1)));
        element.toggleAttribute("data-peak", peak >= GUARD_KNEE);
      }, 120);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
      audioLab.setMetering(false);
    };
  }, [enabled]);
  return (
    <div className="yal-meter" ref={meter} title="Уровень после фильтров до защиты от пиков">
      <span>Пики сигнала</span><span className="yal-meter-bar" aria-hidden="true"><span /></span>
    </div>
  );
}

type PresetEdit = { name: string; id?: string };

function AudioLabDialog({ anchor, active }: { anchor: HTMLButtonElement; active: boolean }) {
  const { profile, available, sampleRate, classics, compareOriginal } = useSyncExternalStore(audioLab.subscribe, audioLab.snapshot);
  const { enabled, selected, sound, autoHeadroom, owned, saved, bassIntensity, orbit, meltdown } = profile;
  const [advanced, setAdvanced] = useState(false);
  const [advancedMounted, setAdvancedMounted] = useState(false);
  function toggleAdvanced() {
    if (!advanced && !advancedMounted) setAdvancedMounted(true);
    setAdvanced(!advanced);
  }
  const [editing, setEditing] = useState<PresetEdit | null>(null);
  const [deleting, setDeleting] = useState<SavedPreset | null>(null);
  const { setElement, close } = useLabDialog<HTMLDialogElement>(anchor, labOpening);
  const closeButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element || !active) return;
    // Keep this prepared surface in the document rather than changing the
    // application's native inert state on every opening.
    setElement(element);
    const focusInside = () => closeButton.current?.focus({ preventScroll: true });
    const guard = (event: FocusEvent) => {
      if (event.target instanceof Node && !element.contains(event.target)) focusInside();
    };
    document.addEventListener("focusin", guard);
    const focus = requestAnimationFrame(focusInside);
    return () => {
      cancelAnimationFrame(focus);
      document.removeEventListener("focusin", guard);
      setElement(null);
      if (anchor.isConnected && !labOpening.snapshot()) anchor.focus({ preventScroll: true });
    };
  }, [active, anchor, setElement]);
  const preamp = useMemo(() => effectivePreamp(sound, autoHeadroom && owned, sampleRate, orbit),
    [sound, autoHeadroom, owned, sampleRate, orbit]);
  const originalLevel = compareOriginal && enabled ? Math.min(0, preamp + referenceLevel(sound, sampleRate)) : 0;
  const factory = FACTORY.find(({ id }) => id === selected);
  const user = saved.find(({ id }) => id === selected);
  const title = factory?.name ?? user?.name ?? (selected.startsWith("stock:") ? classicName(selected.slice(6)) : "CUSTOM");
  const description = factory?.description ?? (user ? "Ваш сохранённый профиль звучания." :
    selected.startsWith("stock:") ? "Классический пресет Яндекс Музыки." : "Ручная настройка частот и предусиления.");

  const openEditor = (next: PresetEdit) => { setDeleting(null); setEditing(next); };
  useEffect(() => {
    if (!active) audioLab.setCompareOriginal(false);
  }, [active]);

  return (
    createPortal(<>
      <div className="yal-overlay" hidden={!active} aria-hidden="true" onClick={close} />
      <dialog open id={AUDIO_LAB_ID} ref={dialog} inert={!active} data-lab-standby={!active ? "" : undefined}
        className="yal-panel yal-native-dialog yavibe-ui-panel yavibe-ui-theme yavibe-glass-theme"
        aria-modal={active || undefined} aria-labelledby="yal-dialog-title" aria-describedby="yal-dialog-description"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault(); event.stopPropagation(); close();
          } else if (event.key === "Tab") {
            const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
              'button, input, select, textarea, summary, a[href], [tabindex]',
            )).filter((node) => !node.matches(":disabled") && node.tabIndex >= 0 && node.checkVisibility({ checkVisibilityCSS: true }));
            const first = controls[0], last = controls.at(-1), focused = document.activeElement;
            if (first && last && (event.shiftKey ? focused === first : focused === last)) {
              event.preventDefault();
              (event.shiftKey ? last : first).focus({ preventScroll: true });
            }
          }
        }}>
          <header className="yal-header">
            <span className="yal-mark" aria-hidden="true"><AudioLines /></span>
            <h2 id="yal-dialog-title">Audio Lab</h2>
            <Toggle checked={enabled} onChange={audioLab.setEnabled} disabled={!available}>Эквалайзер</Toggle>
            <button type="button" ref={closeButton} className="yal-icon yal-close" onClick={close} aria-label="Закрыть Audio Lab"><X /></button>
          </header>
          <p id="yal-dialog-description" className="sr-only">Эквалайзер, пресеты и эффекты плеера</p>
          <div className="yal-scroll">
            <div className="yal-selection">
              <h3 key={title}>{title}</h3>
              <p>{available ? description : "Эквалайзер станет доступен после загрузки плеера."}</p>
            </div>
            <ResponseGraph sound={compareOriginal ? FLAT : sound} preamp={compareOriginal ? originalLevel : preamp}
              sampleRate={sampleRate} enabled={compareOriginal || enabled} editable={advanced && available && !compareOriginal}
              comparison={
                <div className="yal-ab" role="group" aria-label="Сравнить звучание A/B">
                  <button type="button" aria-pressed={compareOriginal} disabled={!available} onClick={() => audioLab.setCompareOriginal(true)}
                    title="Исходный звук с расчётным выравниванием уровня">A · Оригинал</button>
                  <button type="button" aria-pressed={!compareOriginal} disabled={!available} onClick={() => audioLab.setCompareOriginal(false)}>B · Обработка</button>
                </div>
              } />
            <div className="yal-presets" aria-label="Пресеты YAVIBE">
              {FACTORY.map(({ id, name, description: hint }, index) => {
                const Icon = PRESET_ICONS[index]!;
                return (
                  <button key={id} type="button" data-preset={id} aria-pressed={selected === id} disabled={!available}
                    title={hint} onClick={() => audioLab.select(id)}>
                    <Icon aria-hidden="true" /><span>{name}</span>{selected === id && <Check className="yal-choice-check" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            {selected === "bass-boost" && <label className="yal-band yal-bass-intensity">
              <span className="yal-band-label"><span>Интенсивность баса</span><output>{bassIntensity}% · {dbLabel(sound.bands[0] ?? 0)}</output></span>
              <input type="range" min="0" max="100" step="1" value={bassIntensity} aria-label="Интенсивность баса" disabled={!available}
                onChange={(event) => audioLab.setBassIntensity(event.currentTarget.valueAsNumber)} />
            </label>}
            <OrbitPanel settings={orbit} available={available} comparing={compareOriginal} animateThumbnail={active} />
            <MeltdownPanel settings={meltdown} available={available} comparing={compareOriginal} />
            <div className="yal-libraries">
              <details>
                <summary>Классические пресеты <ChevronDown aria-hidden="true" /></summary>
                <div className="yal-classics">
                  {classics.map(({ id }) => (
                    <button key={id} type="button" aria-pressed={selected === `stock:${id}`} disabled={!available}
                      onClick={() => audioLab.select(`stock:${id}`)}>{classicName(id)}</button>
                  ))}
                </div>
              </details>
              {!!saved.length && <details>
                <summary>Мои пресеты <ChevronDown aria-hidden="true" /></summary>
                <ul className="yal-saved">
                  {saved.map((preset) => (
                    <li key={preset.id}>
                      <button type="button" aria-pressed={selected === preset.id} disabled={!available} onClick={() => audioLab.select(preset.id)}>{preset.name}</button>
                      <button className="yal-icon" type="button" aria-label={`Переименовать ${preset.name}`} onClick={() => openEditor(preset)}><Pencil /></button>
                      <button className="yal-icon" type="button" aria-label={`Удалить ${preset.name}`} onClick={() => { setEditing(null); setDeleting(preset); }}><Trash2 /></button>
                    </li>
                  ))}
                </ul>
              </details>}
            </div>
            {editing && (
              <form className="yal-editor" onSubmit={(event) => {
                event.preventDefault();
                if (!editing.name.trim()) return;
                if (editing.id) audioLab.rename(editing.id, editing.name);
                else audioLab.saveAs(editing.name);
                setEditing(null);
              }}>
                <input autoFocus aria-label="Название пресета" placeholder="Название пресета" required maxLength={NAME_LIMIT}
                  value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
                <button type="submit" className="yal-text-button" disabled={!editing.name.trim()}>Сохранить</button>
                <button type="button" className="yal-icon" aria-label="Отменить" onClick={() => setEditing(null)}><X /></button>
              </form>
            )}
            {deleting && (
              <div className="yal-editor">
                <span>Удалить «{deleting.name}»?</span>
                <button type="button" className="yal-text-button" onClick={() => { audioLab.delete(deleting.id); setDeleting(null); }}>Удалить</button>
                <button type="button" className="yal-icon" aria-label="Отменить" onClick={() => setDeleting(null)}><X /></button>
              </div>
            )}
            <div id="yal-advanced" className="yal-disclosure" data-expanded={advanced} inert={!advanced}>
              <div>
                {advancedMounted && <fieldset className="yal-advanced" disabled={!available}>
                  <div className="yal-bands">
                    {BAND_HZ.map((hz, index) => <GainControl key={hz} label={frequencyLabel(bandCenter(index, sound.shape)) +
                      (sound.shape && (index === 0 || index === BAND_HZ.length - 1) ? " · полка" : "")} db={sound.bands[index] ?? 0}
                      min={-BAND_LIMIT} max={BAND_LIMIT} onChange={(db) => audioLab.setBand(index, db)} />)}
                  </div>
                  <div className="yal-dynamics">
                    <GainControl label="Preamp" db={sound.preamp} min={PREAMP_MIN} max={PREAMP_MAX} onChange={audioLab.setPreamp} />
                    <Toggle checked={autoHeadroom && owned} onChange={audioLab.setAutoHeadroom}>Автокомпенсация</Toggle>
                    <PeakMeter enabled={(enabled || orbit.enabled || meltdownIsActive(meltdown)) && advanced} />
                  </div>
                  <div className="yal-editor-actions">
                    <button className="yal-text-button" type="button" onClick={audioLab.reset}><RotateCcw /> Сбросить всё</button>
                    <button className="yal-text-button" type="button" onClick={() => openEditor({ name: "" })}><Plus /> Сохранить пресет</button>
                  </div>
                </fieldset>}
              </div>
            </div>
          </div>
          <footer className="yal-footer">
            <button className="yal-expand" type="button" aria-expanded={advanced} aria-controls="yal-advanced"
              onClick={toggleAdvanced}>Расширенные настройки <ChevronDown aria-hidden="true" /></button>
          </footer>
        </dialog></>, document.body)
  );
}

export function AudioLabPanel() {
  const active = useSyncExternalStore(labOpening.subscribe, labOpening.snapshot);
  return active && <AudioLabDialog anchor={active} active />;
}
