import { useEffect, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { SwitchRow } from "@ui/components/ui/switch-row";
import { If } from "@ui/components/ui/if";
import { Segmented } from "@ui/components/design/design";
import { Slider } from "@ui/components/ui/slider";

import { AudioWaveform } from "lucide-react";

type Power = "soft" | "juicy" | "hard";
type Palette = "track" | "amber";

const POWERS: Array<{ value: Power; label: string }> = [
  { value: "soft", label: "Мягко" },
  { value: "juicy", label: "Сочно" },
  { value: "hard", label: "Жёстко" },
];

const PALETTES: Array<{ value: Palette; label: string }> = [
  { value: "track", label: "Под обложку" },
  { value: "amber", label: "Янтарь" },
];

export function Visualizer() {
  const [waves, setWaves] = useState(true);
  const [button, setButton] = useState(true);
  const [power, setPower] = useState<Power>("juicy");
  const [palette, setPalette] = useState<Palette>("track");
  const [intensity, setIntensity] = useState(100);

  useEffect(() => {
    (async () => {
      const get = (key: string) => window.yandexMusicMod.getStorageValue(`visualizer/${key}`);
      setWaves((await get("waves")) !== false);
      setButton((await get("button")) !== false);
      const savedPower = await get("power");
      setPower(savedPower === "soft" || savedPower === "hard" ? savedPower : "juicy");
      setPalette((await get("palette")) === "amber" ? "amber" : "track");
      const savedIntensity = await get("intensity");
      setIntensity(typeof savedIntensity === "number" && Number.isFinite(savedIntensity) ? savedIntensity : 100);
    })();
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
          </div>

          <div className="flex flex-col gap-2 pb-1">
            <div className="ml-1 flex items-center justify-between gap-3">
              <span className="text-[12.5px] font-medium text-muted-foreground">Интенсивность фона</span>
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
      </div>
    </ExpandableCard>
  );
}
