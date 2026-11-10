import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { STATS_ENABLED_KEY } from "~/mod/features/stats/settings";
import { getSummary, resetStats, subscribe } from "~/mod/features/stats/store";

import { Button } from "@ui/components/ui/button";
import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { SwitchRow } from "@ui/components/ui/switch-row";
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

import { ChartColumn, Trash2 } from "lucide-react";

import { formatDuration, plural } from "./format";

export function StatsSettings() {
  const [enabled, setEnabled] = useState(true);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    (async () => {
      setEnabled((await window.yandexMusicMod.getStorageValue(STATS_ENABLED_KEY)) === false ? false : true);
    })();
  }, []);

  useEffect(() => subscribe(() => setVersion((v) => v + 1)), []);

  const total = useMemo(() => getSummary("all"), [version]);

  const description = total.hasData
    ? `Собрано: ${formatDuration(total.totalSec)}, ${total.uniqueTracks.toLocaleString("ru-RU")} ${plural(total.uniqueTracks, "трек", "трека", "треков")}`
    : "Данных пока нет";

  return (
    <>
      <ExpandableCard
        title="Статистика прослушиваний"
        subtitle="Сколько и что вы слушаете"
        badge={enabled ? undefined : "Выкл"}
        icon={<ChartColumn />}
      >
        <div className="flex flex-col gap-3 pt-2 px-3">
          <SwitchRow
            id="stats-enabled-toggle"
            label="Собирать статистику прослушиваний"
            checked={enabled}
            onCheckedChange={(value) => {
              setEnabled(value);
              window.yandexMusicMod.setStorageValue(STATS_ENABLED_KEY, value);
            }}
          />

          <p className="px-2 text-[13px] text-muted-foreground">
            {description}. Данные хранятся только на этом компьютере. Кнопка «Статистика» находится в левом меню над
            кнопкой мода.
          </p>

          <Button
            variant="ghost"
            className="w-full"
            disabled={!total.hasData}
            onClick={() => setShowResetConfirm(true)}
          >
            <Trash2 />
            Сбросить статистику
          </Button>
        </div>
      </ExpandableCard>

      <AlertDialog open={showResetConfirm} onOpenChange={setShowResetConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Сбросить статистику?</AlertDialogTitle>
            <AlertDialogDescription>
              Все накопленные данные о прослушиваниях будут удалены. Это действие нельзя отменить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                resetStats();
                toast.success("Статистика сброшена");
              }}
            >
              Сбросить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
