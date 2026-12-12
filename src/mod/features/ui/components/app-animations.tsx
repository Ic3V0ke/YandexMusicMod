import { useSyncExternalStore } from "react";
import { Sparkles } from "lucide-react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Button } from "@ui/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui/components/ui/select";
import { SwitchRow } from "@ui/components/ui/switch-row";
import { getMotionPreferences, subscribeMotion } from "~/mod/features/app-animations/motion";
import { setMotionOptions } from "~/mod/features/app-animations/app-animations";
import { DEFAULT_MOTION, type AnimLevel } from "~/mod/features/app-animations/preferences";

const levels: Record<AnimLevel, string> = {
  soft: "Мягкая",
  full: "Сбалансированная",
  strong: "Выразительная",
};
const speedOptions = [.75, 1, 1.25, 1.5];
const speedLabel = (speed: number) => `${Math.round(speed * 100)}%`;

export function AppAnimations() {
  const settings = useSyncExternalStore(subscribeMotion, getMotionPreferences);
  const enabled = settings.enabled && settings.level !== "off";
  const level = settings.level === "off" ? "full" : settings.level;
  const speeds = speedOptions.includes(settings.speed) ? speedOptions : [...speedOptions, settings.speed].sort((a, b) => a - b);

  return (
    <ExpandableCard
      title="Анимации приложения"
      subtitle="Переходы, смена трека и отклик управления"
      badge={enabled ? levels[level] : undefined}
      icon={<Sparkles />}
    >
      <div className="flex flex-col gap-3 pt-2 px-3" data-yavibe-motion-settings>
        <SwitchRow
          id="app-animations-toggle"
          label="Анимации интерфейса"
          checked={enabled}
          onCheckedChange={(checked) => setMotionOptions(
            checked && settings.level === "off" ? { enabled: true, level: "full" } : { enabled: checked },
          )}
        />

        <div className="grid gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="app-animations-intensity" className="ml-1 text-[12.5px] font-medium text-muted-foreground">
              Интенсивность
            </label>
            <Select value={level} onValueChange={(value) => setMotionOptions({ level: value as AnimLevel })}>
              <SelectTrigger id="app-animations-intensity" className="w-full text-foreground" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(levels) as AnimLevel[]).map((value) => (
                  <SelectItem key={value} value={value}>{levels[value]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="app-animations-speed" className="ml-1 text-[12.5px] font-medium text-muted-foreground">
              Скорость
            </label>
            <Select value={String(settings.speed)} onValueChange={(value) => setMotionOptions({ speed: Number(value) })}>
              <SelectTrigger id="app-animations-speed" className="w-full text-foreground" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {speeds.map((speed) => (
                  <SelectItem key={speed} value={String(speed)}>{speedLabel(speed)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <SwitchRow
          id="app-animations-reduced"
          label="Уменьшить движение"
          checked={settings.reduced}
          onCheckedChange={(reduced) => setMotionOptions({ reduced })}
        />
        <Button type="button" variant="outline" className="yavibe-control w-full" onClick={() => setMotionOptions(DEFAULT_MOTION)}>
          Сбросить настройки анимаций
        </Button>
        <p className="px-1 text-[12.5px] leading-snug text-muted-foreground">
          Системная настройка уменьшения движения также учитывается.
        </p>
      </div>
    </ExpandableCard>
  );
}
