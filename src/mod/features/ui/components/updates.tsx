import { ExternalLink, RefreshCw, Rocket } from "lucide-react";
import { updatesService } from "~/mod/features/updates";
import { useUpdates } from "@ui/hooks/use-updates";
import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { SwitchRow } from "@ui/components/ui/switch-row";
import { Button } from "@ui/components/ui/button";

export function Updates() {
  const state = useUpdates();
  const latest = state.latest;

  return (
    <ExpandableCard title="Обновления" subtitle="GitHub Releases" badge={`v${state.currentVersion}`} icon={<Rocket />}>
      <div className="flex flex-col gap-3 px-3 pt-2">
        <SwitchRow
          id="updates-auto-enabled"
          label="Автоматически скачивать и устанавливать обновления"
          checked={state.autoEnabled}
          onCheckedChange={(value) => window.yandexMusicMod.setStorageValue("updates/autoEnabled", value)}
        />

        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>Мод v{state.currentVersion}</span>
          <span>Яндекс {state.currentAppVersion}</span>
        </div>

        <Button
          variant="outline"
          disabled={state.status === "checking" || state.status === "downloading"}
          onClick={() => void updatesService.checkNow(true)}
        >
          <RefreshCw className={state.status === "checking" ? "animate-spin" : undefined} />
          {state.status === "checking" ? "Проверяем…" : "Проверить обновления"}
        </Button>

        {state.status === "downloading" && (
          <div className="text-xs text-muted-foreground">Скачано {state.progress}%</div>
        )}
        {state.status === "installing" && (
          <div className="text-xs text-muted-foreground">Установщик проверен, перезапускаем…</div>
        )}
        {state.error && <div className="text-xs break-words text-destructive">{state.error}</div>}
        {state.lastChecked && !state.error && (
          <div className="text-[11px] text-muted-foreground">
            Проверено{" "}
            {new Date(state.lastChecked).toLocaleString("ru-RU", {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </div>
        )}

        {latest && (
          <div className="rounded-[15px] bg-secondary/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{latest.name}</div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">{latest.tag}</div>
              </div>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Открыть релиз на GitHub"
                onClick={() => updatesService.openRelease()}
              >
                <ExternalLink />
              </Button>
            </div>
            <pre className="ymu-changelog">{latest.body}</pre>
          </div>
        )}
      </div>
    </ExpandableCard>
  );
}
