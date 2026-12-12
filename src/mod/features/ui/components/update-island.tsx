import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Download, Rocket, X } from "lucide-react";
import { updatesService } from "~/mod/features/updates";
import { useUpdates } from "@ui/hooks/use-updates";
import { MotionPresence } from "../glass/motion-presence";

export function UpdateIsland() {
  const state = useUpdates();
  const [expanded, setExpanded] = useState(false);
  const release = state.status === "available" ? state.latest : null;

  useEffect(() => setExpanded(false), [release?.tag]);

  if (state.status === "idle" || state.status === "checking") {
    return createPortal(<MotionPresence>{null}</MotionPresence>, document.body);
  }

  return createPortal(
    <MotionPresence><div
      className="ymt-island-root ymu-island-root"
      role={state.status === "error" ? "alert" : "dialog"}
      aria-label="Обновление мода"
    >
      <div className="ymt-island" data-compact={!release}>
        {release ? (
          <div className="ymu-island-content">
            <div className="ymt-island-main">
              <span className="ymu-update-icon">
                <Rocket />
              </span>
              <div className="ymt-island-copy">
                <div className="ymt-island-eyebrow">Обновление доступно</div>
                <p className="ymt-island-text">{release.tag} уже готово к установке</p>
                <div className="ymt-island-track">У тебя v{state.currentVersion} · GitHub Releases</div>
              </div>
              <button
                className="ymt-island-close"
                type="button"
                aria-label="Позже"
                onClick={() => updatesService.dismiss()}
              >
                <X className="size-4" />
              </button>
            </div>

            <button
              className="ymu-changelog-toggle"
              type="button"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
            >
              Что нового
              <ChevronDown className={expanded ? "rotate-180" : undefined} />
            </button>
            <MotionPresence>{expanded ? <pre className="ymu-island-changelog">{release.body}</pre> : null}</MotionPresence>

            <div className="ymt-island-actions">
              <button
                className="ymt-island-button ymt-island-button-primary"
                type="button"
                onClick={() => void updatesService.startUpdate()}
              >
                Установить
              </button>
              <button
                className="ymt-island-button ymt-island-button-secondary"
                type="button"
                onClick={() => updatesService.dismiss()}
              >
                Позже
              </button>
            </div>
          </div>
        ) : state.status === "downloading" ? (
          <div className="ymu-island-progress">
            <span className="ymu-update-icon">
              <Download />
            </span>
            <div className="min-w-0 flex-1">
              <div className="ymt-island-eyebrow">Скачиваем обновление</div>
              <div className="ymt-island-text">{state.progress}%</div>
              <div className="ymu-progress-track">
                <span style={{ width: `${state.progress}%` }} />
              </div>
            </div>
          </div>
        ) : state.status === "installing" ? (
          <div className="ymu-island-progress">
            <span className="ymu-update-icon">
              <Rocket />
            </span>
            <div>
              <div className="ymt-island-eyebrow">Всё готово</div>
              <div className="ymt-island-text">Перезапускаем для установки…</div>
            </div>
          </div>
        ) : (
          <div className="ymu-island-content">
            <div className="ymt-island-main">
              <span className="ymu-update-icon">
                <Rocket />
              </span>
              <div className="ymt-island-copy">
                <div className="ymt-island-eyebrow">Обновление не получилось</div>
                <p className="ymt-island-text">{state.error || "Не удалось проверить обновления. Попробуй ещё раз."}</p>
              </div>
            </div>
            <div className="ymt-island-actions">
              <button
                className="ymt-island-button ymt-island-button-primary"
                type="button"
                onClick={() => void updatesService.checkNow(true)}
              >
                Повторить
              </button>
              <button
                className="ymt-island-button ymt-island-button-secondary"
                type="button"
                onClick={() => updatesService.dismiss()}
              >
                Закрыть
              </button>
            </div>
          </div>
        )}
      </div>
    </div></MotionPresence>,
    document.body,
  );
}
