import { useEffect, useRef, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { SwitchRow } from "@ui/components/ui/switch-row";
import { If } from "@ui/components/ui/if";
import { Segmented } from "@ui/components/design/design";
import { Slider } from "@ui/components/ui/slider";
import type { VibeColorMode } from "~/mod/features/visualizer/colors";
import {
  DEFAULT_SHADER_SCALE, MAX_SHADER_SCALE, MIN_SHADER_SCALE, SHADER_SCALE_STEP, readShaderScale,
} from "~/mod/features/visualizer/native-scale";

import { AudioWaveform, RotateCcw } from "lucide-react";

type Power = "soft" | "juicy" | "hard";

const POWERS: Array<{ value: Power; label: string }> = [
  { value: "soft", label: "Мягко" },
  { value: "juicy", label: "Сочно" },
  { value: "hard", label: "Жёстко" },
];

const PALETTES: Array<{ value: VibeColorMode; label: string }> = [
  { value: "track", label: "Под обложку" },
  { value: "amber", label: "Янтарь" },
];

export function Visualizer() {
  const [waves, setWaves] = useState(true);
  const [button, setButton] = useState(true);
  const [power, setPower] = useState<Power>("juicy");
  const [palette, setPalette] = useState<VibeColorMode>("track");
  const [intensity, setIntensity] = useState(100);
  const [shaderScale, setShaderScale] = useState(DEFAULT_SHADER_SCALE);
  const scaleWrite = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pendingScale = useRef<number>(undefined);

  function flushScale() {
    clearTimeout(scaleWrite.current);
    if (pendingScale.current === undefined) return;
    window.yandexMusicMod.setStorageValue("visualizer/shaderScale", pendingScale.current);
    pendingScale.current = undefined;
  }

  function adjustScale(value: number, immediate = false) {
    const next = readShaderScale(value);
    setShaderScale(next);
    window.dispatchEvent(new CustomEvent("yavibe:shader-scale", { detail: next }));
    pendingScale.current = next;
    clearTimeout(scaleWrite.current);
    if (immediate) flushScale();
    else scaleWrite.current = setTimeout(flushScale, 175);
  }

  useEffect(() => {
    let active = true;
    (async () => {
      const get = (key: string) => window.yandexMusicMod.getStorageValue(`visualizer/${key}`);
      setWaves((await get("waves")) !== false);
      setButton((await get("button")) !== false);
      const savedPower = await get("power");
      setPower(savedPower === "soft" || savedPower === "hard" ? savedPower : "juicy");
      setPalette((await get("palette")) === "amber" ? "amber" : "track");
      const savedIntensity = await get("intensity");
      setIntensity(typeof savedIntensity === "number" && Number.isFinite(savedIntensity) ? savedIntensity : 100);
      const savedScale = await get("shaderScale");
      if (active && pendingScale.current === undefined) setShaderScale(readShaderScale(savedScale));
    })();
    window.addEventListener("pagehide", flushScale);
    return () => {
      active = false;
      window.removeEventListener("pagehide", flushScale);
      flushScale();
    };
  }, []);

  const save = (key: string, value: unknown) => window.yandexMusicMod.setStorageValue(`visualizer/${key}`, value);

  return (
    <ExpandableCard
      title="Волны частот"
      subtitle="Звук оживает на «Моей волне»"
      badge={waves || button ? "Вкл" : undefined}
      icon={<AudioWaveform />}
    >
      <div className="flex flex-col gap-4 px-3 pt-2">
        <div className="flex flex-col">
          <SwitchRow
            id="visualizer-waves-toggle"
            label="Волны частот за плеером"
            checked={waves}
            onCheckedChange={(value) => {
              setWaves(value);
              save("waves", value);
            }}
          />
          <SwitchRow
            id="visualizer-button-toggle"
            label="Живое кольцо вокруг кнопки плея"
            checked={button}
            onCheckedChange={(value) => {
              setButton(value);
              save("button", value);
            }}
          />
        </div>

        <If condition={waves || button}>
          <div className="flex flex-col gap-2">
            <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Реакция на бас</span>
            <Segmented
              ariaLabel="Реакция на бас"
              className="self-start"
              options={POWERS}
              value={power}
              onChange={(value) => {
                setPower(value);
                save("power", value);
              }}
            />
          </div>

          <div className="flex flex-col gap-2 pb-1">
            <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Цвет</span>
            <Segmented
              ariaLabel="Цвет волн"
              className="self-start"
              options={PALETTES}
              value={palette}
              onChange={(value) => {
                setPalette(value);
                save("palette", value);
              }}
            />
            {palette === "amber" && (
              <span className="text-[11px] text-muted-foreground">
                На чёрно-белых обложках свечение остаётся монохромным.
              </span>
            )}
          </div>

          <div className="flex flex-col gap-2 pb-1">
            <div className="ml-1 flex items-center justify-between gap-3">
              <span className="text-[12.5px] font-medium text-muted-foreground">Интенсивность родной анимации</span>
              <span className="text-xs font-semibold tabular-nums text-foreground">{intensity}%</span>
            </div>
            <Slider
              value={[intensity]}
              min={0}
              max={200}
              step={5}
              aria-label="Интенсивность фоновой анимации"
              onValueChange={(value) => {
                const next = value[0]!;
                setIntensity(next);
                save("intensity", next);
              }}
            />
            <span className="ml-1 text-[11px] text-muted-foreground">
              100% — обычный вид, больше — ярче и насыщеннее
            </span>
          </div>
        </If>
        <div className="flex flex-col gap-2 pb-1">
          <div className="ml-1 flex items-center justify-between gap-3">
            <span id="yavibe-shader-scale-label" className="text-[12.5px] font-medium text-muted-foreground">
              Масштаб фоновой визуализации
            </span>
            <output className="ml-auto text-xs font-semibold tabular-nums text-foreground">{shaderScale}%</output>
            <button type="button" className="yal-icon" title="Сбросить масштаб" aria-label="Сбросить масштаб фоновой визуализации"
              disabled={shaderScale === DEFAULT_SHADER_SCALE} onClick={() => adjustScale(DEFAULT_SHADER_SCALE, true)}><RotateCcw /></button>
          </div>
          <Slider value={[shaderScale]} min={MIN_SHADER_SCALE} max={MAX_SHADER_SCALE} step={SHADER_SCALE_STEP}
            aria-labelledby="yavibe-shader-scale-label" aria-valuetext={`${shaderScale}%`}
            onValueChange={(value) => adjustScale(value[0]!)} onValueCommit={flushScale} />
        </div>
      </div>
    </ExpandableCard>
  );
}
