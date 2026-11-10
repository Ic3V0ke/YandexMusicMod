import { useEffect, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Label } from "@ui/components/ui/label";
import { Switch } from "@ui/components/ui/switch";
import { If } from "@ui/components/ui/if";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@ui/components/ui/alert-dialog";

import { Palette, Check, EyeOff } from "lucide-react";
import { SwitchRow } from "@ui/components/ui/switch-row";

// Predefined accent colors - simple hex array
const ACCENT_COLORS = ["#fed42b", "#4A9EFF", "#34c72c", "#e74343", "#b74bd9", "#f161c4"];

export const MENU_ITEMS = [
  {
    label: "Концерты",
    value: "concerts",
  },
  {
    label: "Подкасты",
    value: "non-music",
  },
  {
    label: "Детям",
    value: "kids",
  },
];

export function CustomThemes() {
  const [customColorsEnabled, setCustomColorsEnabled] = useState(false);
  const [selectedAccentColor, setSelectedAccentColor] = useState(ACCENT_COLORS[0]!);
  const [playerColorsReplaceEnabled, setPlayerColorsReplaceEnabled] = useState(false);
  const [disableVibeAnimation, setDisableVibeAnimation] = useState(false);
  const [disableExplicitMark, setDisableExplicitMark] = useState(false);
  const [hiddenMenuItems, setHiddenMenuItems] = useState<Array<string>>([]);
  const [showReloadConfirm, setShowReloadConfirm] = useState(false);

  useEffect(() => {
    (async () => {
      const colorsEnabled = await (window as any).yandexMusicMod.getStorageValue("custom-themes/enabled");
      const accentColor = await (window as any).yandexMusicMod.getStorageValue("custom-themes/accent");
      const playerColorsReplaceEnabled =
        (await (window as any).yandexMusicMod.getStorageValue("custom-themes/playerColorsReplace")) === false
          ? false
          : true;
      const disableVibeAnimation = await (window as any).yandexMusicMod.getStorageValue(
        "custom-themes/disableVibeAnimation",
      );
      const disableExplicitMark =
        (await (window as any).yandexMusicMod.getStorageValue("custom-themes/disableExplicitMark")) === false
          ? false
          : true;
      const hiddenMenuItems = await (window as any).yandexMusicMod.getStorageValue("custom-themes/hideMenuItems");

      setCustomColorsEnabled(colorsEnabled || false);
      setSelectedAccentColor(accentColor || ACCENT_COLORS[0]!);
      setPlayerColorsReplaceEnabled(playerColorsReplaceEnabled);
      setDisableVibeAnimation(disableVibeAnimation);
      setDisableExplicitMark(disableExplicitMark);
      setHiddenMenuItems(hiddenMenuItems || []);
    })();
  }, []);

  return (
    <ExpandableCard
      title="Интерфейс и тема"
      subtitle="Акцент, цвета плеера, лишние разделы"
      badge={
        customColorsEnabled ? (
          <>
            <i className="size-2.5 rounded-full" style={{ background: selectedAccentColor }} />
            Акцент
          </>
        ) : undefined
      }
      icon={<Palette />}
    >
      <div className="flex flex-col gap-4 pt-2 px-3">
        {/* Custom Colors Section */}
        <div className="flex flex-col gap-4">
          <div>
            <SwitchRow
              id="custom-colors-toggle"
              label="Собственная тема"
              checked={customColorsEnabled}
              onCheckedChange={(value) => {
                if (!value) {
                  setShowReloadConfirm(true);
                } else {
                  setCustomColorsEnabled(value);
                  (window as any).yandexMusicMod.setStorageValue("custom-themes/enabled", value);
                }
              }}
            />

            <AlertDialog open={showReloadConfirm} onOpenChange={setShowReloadConfirm}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Требуется перезагрузка</AlertDialogTitle>
                  <AlertDialogDescription>
                    Для отключения собственной темы требуется перезагрузка приложения
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Отмена</AlertDialogCancel>
                  <AlertDialogAction
                    className="text-foreground"
                    onClick={() => {
                      setCustomColorsEnabled(false);
                      (window as any).yandexMusicMod.setStorageValue("custom-themes/enabled", false);
                      setTimeout(() => {
                        location.reload();
                      }, 500);
                    }}
                  >
                    Ок
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

          <If condition={customColorsEnabled}>
            <div className="flex flex-col gap-2">
              <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Цвет акцента</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Цвет акцента">
                {ACCENT_COLORS.map((color) => {
                  const selected = selectedAccentColor === color;
                  return (
                    <button
                      key={color}
                      type="button"
                      aria-pressed={selected}
                      aria-label={`Акцент ${color}`}
                      className="relative grid size-[42px] cursor-pointer place-items-center rounded-full outline-none transition-[scale] duration-300 ease-[cubic-bezier(.34,1.45,.64,1)] focus-visible:ring-2 focus-visible:ring-foreground active:scale-90"
                      style={{ color }}
                      onClick={() => {
                        setSelectedAccentColor(color);
                        (window as any).yandexMusicMod.setStorageValue("custom-themes/accent", color);
                      }}
                    >
                      {/* Выбранный цвет обведён кольцом, сам кружок чуть сжимается */}
                      <span
                        className={`absolute inset-0 rounded-full border-2 border-current transition-[opacity,scale] duration-300 ease-[cubic-bezier(.34,1.45,.64,1)] ${
                          selected ? "scale-100 opacity-100" : "scale-75 opacity-0"
                        }`}
                      />
                      <i
                        className={`size-[30px] rounded-full bg-current shadow-[0_6px_16px_-6px_currentColor] transition-[scale] duration-300 ease-[cubic-bezier(.34,1.45,.64,1)] ${
                          selected ? "scale-[.8]" : "scale-100 hover:scale-110"
                        }`}
                      />
                      <Check
                        className={`absolute size-[15px] text-[#111] transition-opacity duration-200 ${
                          selected ? "opacity-100" : "opacity-0"
                        }`}
                        strokeWidth={3}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="h-px bg-foreground/10" />

            <div className="flex flex-col">
              <SwitchRow
                id="player-colors-toggle"
                label="Заменить цвета в плеере"
                checked={playerColorsReplaceEnabled}
                onCheckedChange={(value) => {
                  setPlayerColorsReplaceEnabled(value);
                  (window as any).yandexMusicMod.setStorageValue("custom-themes/playerColorsReplace", value);
                }}
              />
              <SwitchRow
                id="disable-vibe-animation-toggle"
                label={'Отключить анимацию "Моей Волны"'}
                checked={!!disableVibeAnimation}
                onCheckedChange={(value) => {
                  setDisableVibeAnimation(value);
                  (window as any).yandexMusicMod.setStorageValue("custom-themes/disableVibeAnimation", value);
                }}
              />
              <SwitchRow
                id="disable-explicit-mark-toggle"
                label="Убрать уведомление 18+"
                checked={disableExplicitMark}
                onCheckedChange={(value) => {
                  setDisableExplicitMark(value);
                  (window as any).yandexMusicMod.setStorageValue("custom-themes/disableExplicitMark", value);
                }}
              />
            </div>

            <div className="flex flex-col gap-2">
              <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Скрыть раздел</span>
              <div className="flex flex-wrap gap-2">
                {MENU_ITEMS.map((item) => {
                  const hidden = hiddenMenuItems.includes(item.value);
                  return (
                    <button
                      key={item.value}
                      type="button"
                      aria-pressed={hidden}
                      className={`inline-flex h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-medium outline-none transition-[background-color,color,transform] duration-200 focus-visible:ring-2 focus-visible:ring-primary active:scale-95 ${
                        hidden
                          ? "bg-primary text-primary-foreground"
                          : "bg-secondary text-foreground hover:bg-secondary/70"
                      }`}
                      onClick={() => {
                        setHiddenMenuItems((prev) => {
                          const filtered = prev.filter((menuItem) => menuItem !== item.value);
                          const newHiddenMenuItems = hidden ? filtered : [...filtered, item.value];
                          (window as any).yandexMusicMod.setStorageValue(
                            "custom-themes/hideMenuItems",
                            newHiddenMenuItems,
                          );
                          return newHiddenMenuItems;
                        });
                      }}
                    >
                      {hidden && <EyeOff className="size-4" aria-hidden="true" />}
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </If>
        </div>
      </div>
    </ExpandableCard>
  );
}
