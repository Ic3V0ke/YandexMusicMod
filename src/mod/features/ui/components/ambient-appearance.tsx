import { useSyncExternalStore } from "react";
import { Palette } from "lucide-react";
import { ambientSettings } from "~/mod/features/ambient/settings";
import { Button } from "@ui/components/ui/button";
import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Slider } from "@ui/components/ui/slider";
import { SwitchRow } from "@ui/components/ui/switch-row";

const sliders = [
  { option: "intensity", label: "Интенсивность оформления", min: 0, max: 100, step: 1, unit: "%" },
  { option: "saturation", label: "Насыщенность цветов", min: 0, max: 100, step: 1, unit: "%" },
  { option: "transparency", label: "Прозрачность стекла", min: 0, max: 100, step: 1, unit: "%" },
  { option: "duration", label: "Длительность перехода цветов", min: 300, max: 3000, step: 50, unit: " мс" },
] as const;

export function AmbientAppearance() {
  const settings = useSyncExternalStore(ambientSettings.subscribe, ambientSettings.get);

  return (
    <ExpandableCard title="Динамическое оформление" subtitle="Цвета обложки по всему приложению" icon={<Palette />}>
      <div className="yavibe-ambient-controls flex flex-col gap-3 px-3 pt-2">
        <SwitchRow
          id="ambient-global-toggle"
          label="Глобальный динамический фон"
          checked={settings.global}
          onCheckedChange={(value) => ambientSettings.save("global", value)}
        />
        {sliders.map(({ option, label, min, max, step, unit }) => (
          <div className="flex flex-col gap-1" key={option}>
            <div className="flex items-center justify-between gap-3 text-xs font-medium text-muted-foreground">
              <span>{label}</span>
              <span className="shrink-0 tabular-nums text-foreground">{settings[option]}{unit}</span>
            </div>
            <Slider
              aria-label={label}
              value={[Math.max(min, Math.min(max, settings[option]))]}
              min={min}
              max={max}
              step={step}
              onValueChange={([value]) => ambientSettings.preview(option, value!)}
              onValueCommit={([value]) => ambientSettings.save(option, value!)}
            />
          </div>
        ))}
        <SwitchRow
          id="ambient-reactive-toggle"
          label="Реакция фона на музыку"
          checked={settings.reactive}
          onCheckedChange={(value) => ambientSettings.save("reactive", value)}
        />
        <Button type="button" variant="outline" className="yavibe-control self-start" onClick={ambientSettings.reset}>
          Сбросить параметры оформления
        </Button>
      </div>
    </ExpandableCard>
  );
}
