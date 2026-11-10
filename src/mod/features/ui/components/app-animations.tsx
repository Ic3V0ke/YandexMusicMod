import { useEffect, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui/components/ui/select";
import { SwitchRow } from "@ui/components/ui/switch-row";
import { If } from "@ui/components/ui/if";

import { Sparkles } from "lucide-react";

type AnimationLevel = "off" | "soft" | "full";

const levelLabels: Record<AnimationLevel, string> = {
  off: "Выкл",
  soft: "Мягко",
  full: "Эффектно",
};

function parseLevel(value: unknown): AnimationLevel {
  return value === "off" || value === "soft" ? value : "full";
}

export function AppAnimations() {
  const [animationsEnabled, setAnimationsEnabled] = useState(true);
  const [animationsLevel, setAnimationsLevel] = useState<AnimationLevel>("full");

  useEffect(() => {
    (async () => {
      setAnimationsEnabled((await window.yandexMusicMod.getStorageValue("animations/enabled")) === false ? false : true);
      setAnimationsLevel(parseLevel(await window.yandexMusicMod.getStorageValue("animations/level")));
    })();
  }, []);

  const active = animationsEnabled && animationsLevel !== "off";

  return (
    <ExpandableCard
      title="Анимации приложения"
      subtitle="Переходы, смена трека и отклик кнопок"
      badge={active ? levelLabels[animationsLevel] : undefined}
      icon={<Sparkles />}
    >
      <div className="flex flex-col gap-3 pt-2 px-3">
        <SwitchRow
          id="app-animations-toggle"
          label="Анимировать интерфейс приложения"
          checked={animationsEnabled}
          onCheckedChange={(enabled) => {
            setAnimationsEnabled(enabled);
            window.yandexMusicMod.setStorageValue("animations/enabled", enabled);
          }}
        />

        <If condition={animationsEnabled}>
          <div className="flex flex-col gap-1.5">
            <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Интенсивность</span>
            <Select
              value={animationsLevel}
              onValueChange={(value: string) => {
                const level = parseLevel(value);
                setAnimationsLevel(level);
                window.yandexMusicMod.setStorageValue("animations/level", level);
              }}
            >
              <SelectTrigger className="w-full text-foreground">
                <SelectValue placeholder="Выбрать интенсивность" />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(levelLabels) as AnimationLevel[]).map((level) => (
                  <SelectItem key={level} value={level}>
                    {levelLabels[level]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </If>

        <p className="px-1 text-[13px] leading-snug text-muted-foreground">
          Если в системе включено уменьшение движения, анимации не показываются.
        </p>
      </div>
    </ExpandableCard>
  );
}
