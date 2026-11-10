import { useEffect, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { SwitchRow } from "@ui/components/ui/switch-row";
import { Slider } from "@ui/components/ui/slider";
import { If } from "@ui/components/ui/if";
import { cn } from "@ui/lib/utils";

import { Disc3 } from "lucide-react";

type Mode = "ambient" | "cover";

const MODES: Array<{ value: Mode; label: string }> = [
  { value: "cover", label: "Обложка на фоне" },
  { value: "ambient", label: "Мягкое свечение" },
];

export function ImmersivePlayer() {
  const [enabled, setEnabled] = useState(true);
  const [mode, setMode] = useState<Mode>("cover");
  const [largeCover, setLargeCover] = useState(true);
  const [pauseScale, setPauseScale] = useState(true);
  const [accentControls, setAccentControls] = useState(true);
  const [showButton, setShowButton] = useState(true);
  const [tintPlayerBar, setTintPlayerBar] = useState(false);
  const [tintApp, setTintApp] = useState(false);
  const [intensity, setIntensity] = useState(70);

  useEffect(() => {
    (async () => {
      const get = (key: string) => window.yandexMusicMod.getStorageValue(`immersive/${key}`);

      setEnabled((await get("enabled")) === false ? false : true);
      setMode((await get("mode")) === "ambient" ? "ambient" : "cover");
      setLargeCover((await get("largeCover")) === false ? false : true);
      setPauseScale((await get("pauseScale")) === false ? false : true);
      setAccentControls((await get("accentControls")) === false ? false : true);
      setShowButton((await get("showButton")) === false ? false : true);
      setTintPlayerBar((await get("tintPlayerBar")) === true ? true : false);
      setTintApp((await get("tintApp")) === true ? true : false);

      const savedIntensity = await get("intensity");
      setIntensity(typeof savedIntensity === "number" ? savedIntensity : 70);
    })();
  }, []);

  const save = (key: string, value: any) => window.yandexMusicMod.setStorageValue(`immersive/${key}`, value);

  return (
    <ExpandableCard
      title="Иммерсивный плеер"
      subtitle="Цвета альбома и большая обложка"
      badge={enabled ? "Вкл" : undefined}
      icon={<Disc3 />}
    >
      <div className="flex flex-col gap-4 pt-2 px-3">
        <div className="flex flex-col">
          <SwitchRow
            id="immersive-enabled-toggle"
            label="Подстраивать плеер под альбом"
            checked={enabled}
            onCheckedChange={(value) => {
              setEnabled(value);
              save("enabled", value);
            }}
          />
        </div>

        <If condition={enabled}>
          <div className="flex flex-col gap-2">
            <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Фон полноэкранного плеера</span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Фон полноэкранного плеера">
              {MODES.map((item) => {
                const selected = mode === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={cn(
                      "inline-flex h-11 cursor-pointer items-center rounded-full px-4 text-sm font-medium outline-none transition-[background-color,color,transform] duration-200 focus-visible:ring-2 focus-visible:ring-primary active:scale-95 motion-reduce:transition-none",
                      selected ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground hover:bg-secondary/70",
                    )}
                    onClick={() => {
                      setMode(item.value);
                      save("mode", item.value);
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2 px-1">
            <div className="flex items-baseline justify-between">
              <span className="text-[12.5px] font-medium text-muted-foreground">Насыщенность цвета</span>
              <span className="text-sm font-semibold tabular-nums text-foreground/80">{intensity}%</span>
            </div>
            <Slider
              value={[intensity]}
              min={0}
              max={100}
              step={5}
              aria-label="Насыщенность цвета"
              onValueChange={(value) => {
                setIntensity(value[0]!);
                save("intensity", value[0]!);
              }}
            />
          </div>

          <div className="h-px bg-foreground/10" />

          <div className="flex flex-col">
            <SwitchRow
              id="immersive-large-cover-toggle"
              label="Увеличить обложку"
              checked={largeCover}
              onCheckedChange={(value) => {
                setLargeCover(value);
                save("largeCover", value);
              }}
            />
            <SwitchRow
              id="immersive-pause-scale-toggle"
              label="Уменьшать обложку на паузе"
              checked={pauseScale}
              onCheckedChange={(value) => {
                setPauseScale(value);
                save("pauseScale", value);
              }}
            />
            <SwitchRow
              id="immersive-accent-toggle"
              label="Красить ползунок в цвет альбома"
              checked={accentControls}
              onCheckedChange={(value) => {
                setAccentControls(value);
                save("accentControls", value);
              }}
            />
            <SwitchRow
              id="immersive-button-toggle"
              label="Кнопка «Во весь экран» в панели плеера"
              checked={showButton}
              onCheckedChange={(value) => {
                setShowButton(value);
                save("showButton", value);
              }}
            />
            <SwitchRow
              id="immersive-tint-bar-toggle"
              label="Красить панель плеера в цвет альбома"
              checked={tintPlayerBar}
              onCheckedChange={(value) => {
                setTintPlayerBar(value);
                save("tintPlayerBar", value);
              }}
            />
            <SwitchRow
              id="immersive-tint-app-toggle"
              label="Слегка окрасить всё приложение"
              checked={tintApp}
              onCheckedChange={(value) => {
                setTintApp(value);
                save("tintApp", value);
              }}
            />
          </div>
        </If>
      </div>
    </ExpandableCard>
  );
}
