import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, ChevronDown, GitMerge, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLabDialog } from "../audio-lab/dialog-motion";
import { Toggle } from "../audio-lab/toggle";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/components/ui/select";
import { transitionEngine } from "./index";
import type { TransitionStatus } from "./playback";
import { DJ_STRATEGY_LABEL, type Fallback } from "./plan";
import { AVAILABLE_MODES, DJ_MIX_AVAILABLE, MODE_LABEL, type Profile } from "./profile";
import { TRANSITION_ID, transitionOpening } from "./trigger";
import "./transition.css";

const NOTES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const descriptions = {
  classic: "Плавное перекрытие, не зависит от музыкального анализа.",
  dj: "Выбирает сведение по ритму или музыкальной фразе для каждой пары.",
} as const;
const reasons: Record<Fallback, string> = {
  "no-analysis": "Для следующего трека пока мало данных.",
  "next-analyzing": "Предварительный анализ следующего трека ещё не завершён.",
  "uncertain-grid": "Сетка ударов определена с низкой достоверностью.",
  "tempo-difference": "Темп разнится сильнее выбранного предела.",
  "harmonic-conflict": "Тональности могут конфликтовать.",
  "competing-vocals": "Громкие партии могут перекрыть друг друга.",
  "no-drop": "Подходящая граница дропа пока неизвестна.",
  "time-lab": "Приоритет у действующего эффекта Time Lab.",
  "disabled-effect": "Этот эффект отключён в расширенных настройках.",
  "late-start": "Следующая дорожка подготовилась поздно.",
  "short-track": "Для перекрытия слишком мало времени.",
  "no-next": "Плеер ещё не получил следующий трек.",
  "together": "В комнате «Вместе» действует штатное воспроизведение.",
  "native-player": "Этот источник воспроизводится штатным плеером.",
  "playback-error": "Плеер продолжает воспроизведение штатным способом.",
  "interrupted": "Переход прерван действием в плеере.",
  "smart-preview": "В этом режиме действует штатный предпросмотр.",
  "unavailable-track": "Штатный плеер отметил композицию как недоступную.",
  offline: "Нет подключения для подготовки следующей дорожки.",
  repeat: "Включён повтор одной композиции.",
  "scope-disabled": "Переходы отключены для этого источника или интенсивность равна нулю.",
  "native-crossfade": "Идёт переход, начатый штатным плеером.",
  "auto-disabled": "Автоматические переходы выключены.",
  "manual-disabled": "Переход по кнопке «Следующая» выключен.",
  "outgoing-ended": "Исходящая дорожка закончилась до перекрытия.",
  "deck-unavailable": "Вторая дорожка ещё не готова к сведению.",
  "requested-position": "Сохранена позиция запуска следующей композиции.",
};

function Range({ label, min, max, value, disabled, suffix = "%", onChange }: {
  label: string; min: number; max: number; value: number; disabled?: boolean; suffix?: string;
  onChange: (value: number) => void;
}) {
  return <label className="ytl-range yal-band">
    <span className="yal-band-label"><span>{label}</span><output>{value}{suffix}</output></span>
    <input aria-label={label} aria-valuetext={`${value}${suffix}`} type="range" min={min} max={max}
      value={value} disabled={disabled} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
  </label>;
}

function Track({ title, track, status, preparation }: {
  title: string; track: TransitionStatus["current"]; status: TransitionStatus["analysisStatus"]["current"];
  preparation?: string;
}) {
  const bpm = DJ_MIX_AVAILABLE ? track?.analysis?.grid : undefined;
  const key = DJ_MIX_AVAILABLE ? track?.analysis?.key : undefined;
  const tempo = bpm && Number.isFinite(bpm.bpm) ? `≈ ${Math.round(bpm.bpm)} BPM` : null;
  const harmonic = key && NOTES[key.tonic] ? `${NOTES[key.tonic]} ${key.mode === "major" ? "мажор" : "минор"}` : null;
  const text = !track ? "Плеер ещё не выбрал композицию" :
    preparation === "loading" ? "Предварительный декодер загружает поток" :
    preparation === "capturing" ? `Предварительный анализ PCM · ${Math.floor(status.signalSeconds)} с` :
    preparation === "unavailable" ? "Недостаточно данных для предварительного анализа" :
    preparation === "waiting" && !tempo ? "Ожидает штатной подготовки потока" :
    status.state === "off" ? "Анализ начнётся при включении" :
    status.state === "queued" ? "Ожидает воспроизведения" :
    status.state === "silent" ? "Пока нет сигнала в PCM" :
    status.state === "unavailable" ? "Модуль анализа недоступен" :
    status.state === "waiting" ? "Ожидает декодированного сигнала" :
    !tempo && !harmonic && status.signalSeconds >= 12 ? "Недостаточная достоверность" :
    status.cached ? "Результат из кэша" : `Анализ PCM · ${Math.floor(status.signalSeconds)} с`;
  return <div className="yte-track" data-analysis-state={status.state}>
    <span>{title}</span>
    <strong title={track?.title}>{track?.title ?? "—"}</strong>
    {tempo && <small className="yte-feature"><b>{tempo}</b> {Math.round(bpm!.confidence * 100)}%{bpm!.confidence < .4 ? " · предварительно" : ""}</small>}
    {harmonic && <small className="yte-feature"><b>{harmonic}</b> {Math.round(key!.confidence * 100)}%{key!.confidence < .4 ? " · предварительно" : ""}</small>}
    {track && !tempo && harmonic && status.signalSeconds >= 12 && <small>Достоверность BPM низкая</small>}
    {track && tempo && !harmonic && status.signalSeconds >= 7 && <small>Достоверность тональности низкая</small>}
    {DJ_MIX_AVAILABLE && <small>{text}</small>}
  </div>;
}

function Advanced({ profile }: { profile: Profile }) {
  return <fieldset className="yte-settings">
    <legend>Ритм и тональность</legend>
    <Range label="Предел изменения BPM" min={0} max={8} value={profile.maxTempo}
      onChange={(maxTempo) => transitionEngine.update({ maxTempo })} />
    <Toggle checked={profile.preservePitch}
      onChange={(preservePitch) => transitionEngine.update({ preservePitch })}>Сохранять высоту звука при смене темпа</Toggle>
  </fieldset>;
}

function EngineDialog({ anchor }: { anchor: HTMLButtonElement }) {
  const profile = useSyncExternalStore(transitionEngine.subscribeProfile, transitionEngine.profile);
  const state = useSyncExternalStore(transitionEngine.subscribe, transitionEngine.snapshot);
  const [advanced, setAdvanced] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const { setElement, close } = useLabDialog(anchor, transitionOpening);
  useEffect(() => {
    if (!DJ_MIX_AVAILABLE) return;
    transitionEngine.setAnalysisPreview(true);
    const timer = setInterval(transitionEngine.refresh, 1400);
    return () => {
      clearInterval(timer);
      transitionEngine.setAnalysisPreview(false);
    };
  }, []);
  const active = state.phase === "mixing";
  const status = !profile.enabled ? "Выключен" : !state.available ? "Штатное воспроизведение" :
    active ? "Сведение" : state.phase === "preparing" ? "Подготовка" : state.phase === "ready" ? "Переход запланирован" : "Ожидание";

  return <Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="yal-overlay" />
      <Dialog.Content id={TRANSITION_ID} ref={setElement}
        className="yal-panel yte-panel yavibe-ui-panel yavibe-ui-theme yavibe-glass-theme"
        onOpenAutoFocus={(event) => { event.preventDefault(); closeButton.current?.focus({ preventScroll: true }); }}
        onCloseAutoFocus={(event) => { event.preventDefault(); if (anchor.isConnected) anchor.focus({ preventScroll: true }); }}>
        <header className="yal-header">
          <span className="yal-mark" aria-hidden="true"><GitMerge /></span>
          <Dialog.Title>Transition Engine</Dialog.Title>
          <Toggle checked={profile.enabled} onChange={(enabled) => transitionEngine.update({ enabled })}>Переходы</Toggle>
          <button type="button" ref={closeButton} className="yal-icon yal-close" onClick={close} aria-label="Закрыть Transition Engine"><X /></button>
        </header>
        <Dialog.Description className="sr-only">Музыкальные переходы между композициями</Dialog.Description>
        <div className="yal-scroll yte-scroll">
          <div className="yte-decks" data-mixing={active}>
            <Track title="Текущая композиция" track={state.current} status={state.analysisStatus.current} />
            <ArrowRight aria-hidden="true" />
            <Track title="Следующая композиция" track={state.next} status={state.analysisStatus.next} preparation={profile.mode === "dj" ? state.previewState : undefined} />
          </div>
          <div className="yte-status">
            <strong role="status">{status}</strong>
            {profile.enabled && state.phase !== "idle" && state.plan && <span data-yte-mode={state.plan.mode}>
              {state.plan.strategy ? DJ_STRATEGY_LABEL[state.plan.strategy] : MODE_LABEL[state.plan.mode]} · {state.plan.duration.toFixed(1)} с
            </span>}
          </div>
          {profile.enabled && state.reason && state.phase !== "idle" && <small className="yte-hint">{reasons[state.reason]}</small>}
          {profile.enabled && profile.mode === "dj" && state.phase === "idle" &&
            <small className="yte-hint">{state.readiness ? reasons[state.readiness]
              : "Обе композиции готовы к сведению"}</small>}
          {state.lastTransition && <small className="yte-hint">Прошлый переход: {state.lastTransition.strategy
            ? DJ_STRATEGY_LABEL[state.lastTransition.strategy] : MODE_LABEL[state.lastTransition.mode]} ·
            {state.lastTransition.outcome === "completed" ? " завершён" : " прерван"}
            {state.lastTransition.reason ? ` · ${reasons[state.lastTransition.reason]}` : ""}</small>}
          <div className="yte-controls">
            <div className="yte-select"><span id="yte-mode-label">Режим</span>
              {AVAILABLE_MODES.length === 1 ? <strong>{MODE_LABEL.classic}</strong> : <Select value={profile.mode} onValueChange={(value) => {
                const mode = AVAILABLE_MODES.find((entry) => entry === value);
                if (mode) transitionEngine.update({ mode });
              }}>
                <SelectTrigger size="sm" className="yte-mode-trigger" aria-labelledby="yte-mode-label">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="yte-mode-menu" align="start" sideOffset={4}>
                  {AVAILABLE_MODES.map((mode) => <SelectItem value={mode} key={mode} className="yte-mode-item">{MODE_LABEL[mode]}</SelectItem>)}
                </SelectContent>
              </Select>}
            </div>
            <small className="yte-hint">{descriptions[profile.mode === "dj" ? "dj" : "classic"]}</small>
            <Range label="Интенсивность" min={0} max={100} value={profile.intensity}
              onChange={(intensity) => transitionEngine.update({ intensity })} />
            <Range label="Длительность" min={1} max={20} suffix=" с" value={profile.seconds} disabled={profile.autoDuration}
              onChange={(seconds) => transitionEngine.update({ seconds })} />
            <Toggle checked={profile.autoDuration} onChange={(autoDuration) => transitionEngine.update({ autoDuration })}>Автодлительность</Toggle>
            <div className="yte-when" role="group" aria-label="Когда применять переходы">
              <Toggle checked={profile.automatic} onChange={(automatic) => transitionEngine.update({ automatic })}>Автоматически</Toggle>
              <Toggle checked={profile.manual} onChange={(manual) => transitionEngine.update({ manual })}>По кнопке «Следующая»</Toggle>
            </div>
          </div>
          <div className="ytl-actions yte-actions">
            {DJ_MIX_AVAILABLE && <button type="button" className="yal-secondary" hidden={profile.mode !== "dj"} aria-expanded={advanced} aria-controls="yte-advanced"
              onClick={() => setAdvanced(!advanced)}><ChevronDown />Настройки DJ MIX</button>}
            <button type="button" className="yal-secondary" onClick={transitionEngine.reset}><RotateCcw />Сбросить</button>
          </div>
          {DJ_MIX_AVAILABLE && <div id="yte-advanced" className="yal-disclosure" data-expanded={advanced && profile.mode === "dj"} inert={!advanced || profile.mode !== "dj"}>
            <div className="yte-advanced"><Advanced profile={profile} /></div>
          </div>}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function TransitionPanel() {
  const anchor = useSyncExternalStore(transitionOpening.subscribe, transitionOpening.snapshot);
  return anchor ? <EngineDialog anchor={anchor} /> : null;
}
