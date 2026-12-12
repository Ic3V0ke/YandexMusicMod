import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { SwitchRow } from "@ui/components/ui/switch-row";
import { Slider } from "@ui/components/ui/slider";
import { Button } from "@ui/components/ui/button";
import { If } from "@ui/components/ui/if";
import { Segmented } from "@ui/components/design/design";

import { cacheClear } from "~/mod/features/lyrics/cache";
import { clearTranslationCache } from "~/mod/features/lyrics/translation";

import { MicVocal, RotateCcw, Trash2 } from "lucide-react";

type TextSize = "s" | "m" | "l";

const TEXT_SIZES: Array<{ value: TextSize; label: string }> = [
  { value: "s", label: "Мелкий" },
  { value: "m", label: "Средний" },
  { value: "l", label: "Крупный" },
];

type FxIntensity = "calm" | "normal" | "wild";

// Пометки как динамические оттенки в нотах: тихо, умеренно громко, очень громко
const FX_LEVELS: Array<{ value: FxIntensity; label: string }> = [
  { value: "calm", label: "Спокойно" },
  { value: "normal", label: "Норм" },
  { value: "wild", label: "Угар" },
];

function formatOffset(offsetMs: number) {
  const seconds = (offsetMs / 1000).toFixed(2).replace(".", ",");
  return `${offsetMs > 0 ? "+" : ""}${seconds} с`;
}

export function Lyrics() {
  const [enabled, setEnabled] = useState(true);
  const [size, setSize] = useState<TextSize>("m");
  const [blur, setBlur] = useState(true);
  const [coverColor, setCoverColor] = useState(true);
  const [offsetMs, setOffsetMs] = useState(0);
  const [clearing, setClearing] = useState(false);
  const [wordMode, setWordMode] = useState(true);
  const [fxIntensity, setFxIntensity] = useState<FxIntensity>("normal");
  const [scenes, setScenes] = useState(true);

  useEffect(() => {
    let active = true;

    (async () => {
      const storedSize = await window.yandexMusicMod.getStorageValue("lyrics/size");
      const storedOffset = Number(await window.yandexMusicMod.getStorageValue("lyrics/offsetMs")) || 0;
      const storedEnabled = (await window.yandexMusicMod.getStorageValue("lyrics/enabled")) === false ? false : true;
      const storedBlur = (await window.yandexMusicMod.getStorageValue("lyrics/blur")) === false ? false : true;
      const storedCoverColor =
        (await window.yandexMusicMod.getStorageValue("lyrics/coverColor")) === false ? false : true;
      const storedWordMode = (await window.yandexMusicMod.getStorageValue("lyrics/wordMode")) === false ? false : true;
      const storedFx = await window.yandexMusicMod.getStorageValue("lyrics/fxIntensity");
      const storedScenes = (await window.yandexMusicMod.getStorageValue("lyrics/scenes")) === false ? false : true;

      if (!active) return;
      setWordMode(storedWordMode);
      setFxIntensity(storedFx === "calm" || storedFx === "wild" ? storedFx : "normal");
      setScenes(storedScenes);
      setEnabled(storedEnabled);
      setSize(storedSize === "s" || storedSize === "l" ? storedSize : "m");
      setBlur(storedBlur);
      setCoverColor(storedCoverColor);
      setOffsetMs(storedOffset);
    })();

    // Сдвиг можно менять и в самой панели текста, поэтому следим за хранилищем
    window.yandexMusicMod.onStorageChanged((key: string, value: any) => {
      if (active && key === "lyrics/offsetMs") setOffsetMs(Number(value) || 0);
    });

    return () => {
      active = false;
    };
  }, []);

  return (
    <ExpandableCard
      title="Тексты песен"
      subtitle="Синхронизация и русские переводы"
      badge={enabled ? "Тексты" : undefined}
      icon={<MicVocal />}
    >
      <div className="flex flex-col gap-4 pt-2 px-3">
        <SwitchRow
          id="lyrics-toggle"
          label="Показывать тексты песен"
          checked={enabled}
          onCheckedChange={(value) => {
            setEnabled(value);
            window.yandexMusicMod.setStorageValue("lyrics/enabled", value);
          }}
        />

        <If condition={enabled}>
          <p className="ml-2 text-[13px] leading-snug text-muted-foreground">
            Кнопка текста появляется в панели плеера рядом с громкостью. Строки подсвечиваются в такт музыке, а по
            нажатию на строку трек перематывается к ней.
          </p>
          <p className="ml-2 text-[13px] leading-snug text-muted-foreground">
            В английских текстах есть кнопка «Перевести на русский»: она ищет готовые переводы людей на Genius, без
            API-ключей. Качество и рифма зависят от автора перевода. Попрыгунчик переносит на русские слова длительности
            и паузы оригинального пения; это приблизительный ритм. Если строки не совпали, перевод показывается без
            синхронизации. Кнопка «Оригинал» возвращает английский текст.
          </p>

          <div className="flex flex-col">
            <SwitchRow
              id="lyrics-cover-color-toggle"
              label="Фон по цвету обложки"
              checked={coverColor}
              onCheckedChange={(value) => {
                setCoverColor(value);
                window.yandexMusicMod.setStorageValue("lyrics/coverColor", value);
              }}
            />
            <SwitchRow
              id="lyrics-blur-toggle"
              label="Размывать неактивные строки"
              checked={blur}
              onCheckedChange={(value) => {
                setBlur(value);
                window.yandexMusicMod.setStorageValue("lyrics/blur", value);
              }}
            />
          </div>

          <div className="flex flex-col gap-2">
            <SwitchRow
              id="lyrics-word-mode-toggle"
              label="Подсветка по словам"
              checked={wordMode}
              onCheckedChange={(value) => {
                setWordMode(value);
                window.yandexMusicMod.setStorageValue("lyrics/wordMode", value);
              }}
            />
            <If condition={wordMode}>
              <p className="ml-2 text-[13px] leading-snug text-muted-foreground">
                По словам прыгает объёмный мячик: приземляется ровно в момент, когда слово поют, а слово под ним
                пружинит. Для обычного LRC доступна приблизительная разметка по слогам или подсветка строки.
              </p>
            </If>

            <SwitchRow
              id="lyrics-scenes-toggle"
              label="Анимированные картинки к словам"
              checked={scenes}
              onCheckedChange={(value) => {
                setScenes(value);
                window.yandexMusicMod.setStorageValue("lyrics/scenes", value);
              }}
            />
            <If condition={scenes}>
              <p className="ml-2 text-[13px] leading-snug text-muted-foreground">
                На ключевых словах рядом с текстом появляется нарисованная сцена: пистолет стреляет, планета вращается,
                сердце бьётся, огонь горит. Слова узнаются в любой форме, на русском и английском.
              </p>
            </If>

            <If condition={wordMode || scenes}>
              <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Сила эффектов</span>
              <Segmented
                ariaLabel="Сила эффектов"
                className="self-start"
                options={FX_LEVELS}
                value={fxIntensity}
                onChange={(value) => {
                  setFxIntensity(value);
                  window.yandexMusicMod.setStorageValue("lyrics/fxIntensity", value);
                }}
              />
            </If>
          </div>

          <div className="flex flex-col gap-2">
            <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Размер текста</span>
            <Segmented
              ariaLabel="Размер текста"
              className="self-start"
              options={TEXT_SIZES}
              value={size}
              onChange={(value) => {
                setSize(value);
                window.yandexMusicMod.setStorageValue("lyrics/size", value);
              }}
            />
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex items-end justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="ml-1 text-[12.5px] font-medium text-muted-foreground">Сдвиг подсветки</span>
                <span className="ml-1 text-2xl leading-none font-bold tracking-tight tabular-nums">
                  {formatOffset(offsetMs)}
                </span>
              </div>
              <Button
                variant="outline"
                onClick={() => {
                  setOffsetMs(0);
                  window.yandexMusicMod.setStorageValue("lyrics/offsetMs", 0);
                }}
              >
                <RotateCcw />
                Сбросить
              </Button>
            </div>

            <Slider
              value={[offsetMs]}
              min={-2000}
              max={2000}
              step={50}
              aria-label="Сдвиг подсветки"
              onValueChange={(value) => {
                setOffsetMs(value[0]!);
                window.yandexMusicMod.setStorageValue("lyrics/offsetMs", value[0]!);
              }}
            />
            <p className="ml-1 text-[12.5px] leading-snug text-muted-foreground">
              Если текст опаздывает, сдвиньте вправо, если спешит, влево.
            </p>
          </div>

          <Button
            variant="outline"
            disabled={clearing}
            onClick={async () => {
              setClearing(true);
              await cacheClear();
              await clearTranslationCache();
              setClearing(false);
              toast.success("Кэш текстов очищен");
            }}
          >
            <Trash2 />
            Очистить кэш текстов
          </Button>
        </If>
      </div>
    </ExpandableCard>
  );
}
