import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Pause, Play, SkipForward, X } from "lucide-react";
import { invitationText } from "~/mod/features/listen-together/phrases";
import { togetherService } from "~/mod/features/listen-together";
import { coverUrl } from "~/mod/features/stats/playback";
import { useListenTogether } from "@ui/hooks/use-listen-together";
import { Cover } from "@ui/components/stats/cover";
import { MotionPresence } from "../glass/motion-presence";

export function ListenTogetherIsland() {
  const state = useListenTogether();
  const [expanded, setExpanded] = useState(false);
  const invite = state.invite;
  const session = state.session;

  const text = useMemo(
    () => (invite ? invitationText(invite.host.name, state.settings.profanity) : ""),
    [invite?.sessionId, invite?.host.name, state.settings.profanity],
  );

  useEffect(() => {
    setExpanded(false);
  }, [invite?.sessionId, session?.sessionId]);

  useEffect(() => {
    if (!invite) return;
    const timer = setTimeout(() => togetherService.dismissInvite(), 20000);
    return () => clearTimeout(timer);
  }, [invite?.sessionId]);

  if (!state.settings.enabled) return <MotionPresence>{null}</MotionPresence>;

  if (invite) {
    return <MotionPresence>{(
      <div className="ymt-island-root" role="dialog" aria-label="Приглашение послушать музыку вместе">
        <div className="ymt-island">
          <div className="ymt-island-invite">
            <div className="ymt-island-main">
              <Cover
                src={coverUrl(invite.track?.cover ?? undefined, 200)}
                className="ymt-island-cover"
                alt={invite.track?.title ?? "Музыка"}
              />
              <div className="ymt-island-copy">
                <div className="ymt-island-eyebrow">Слушать вместе</div>
                <p className="ymt-island-text">{text}</p>
                {invite.track && (
                  <div className="ymt-island-track">
                    {invite.track.artists} — {invite.track.title}
                  </div>
                )}
              </div>
              <button
                className="ymt-island-close"
                type="button"
                aria-label="Скрыть"
                onClick={() => togetherService.dismissInvite()}
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="ymt-island-actions">
              <button
                className="ymt-island-button ymt-island-button-primary"
                type="button"
                onClick={() => togetherService.acceptInvite()}
              >
                Вместе
              </button>
              <button
                className="ymt-island-button ymt-island-button-secondary"
                type="button"
                onClick={() => togetherService.declineInvite()}
              >
                Не сейчас
              </button>
            </div>
          </div>
        </div>
      </div>
    )}</MotionPresence>;
  }

  if (session) {
    const cover = coverUrl(session.track?.cover ?? undefined, 200);
    return <MotionPresence>{(
      <div className="ymt-island-root" role="region" aria-label="Совместное прослушивание">
        <div className="ymt-island" data-compact={!expanded}>
          <button
            className="ymt-island-session"
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
          >
            <div className="ymt-island-main">
              <Cover src={cover} className="ymt-island-cover" alt={session.track?.title ?? "Музыка"} />
              <div className="ymt-island-copy">
                <div className="ymt-island-eyebrow">
                  {session.status === "active"
                    ? session.role === "host"
                      ? "Твоя комната"
                      : `С ${session.host.name}`
                    : session.status === "connecting"
                      ? "Подключаемся"
                      : "Восстанавливаем связь"}
                </div>
                <div className="ymt-island-text">{session.track?.title ?? "Ожидаем ведущего…"}</div>
                <div className="ymt-island-track">
                  {session.track?.artists ?? "Синхронизация начнётся автоматически"}
                </div>
              </div>
              <span className="ymt-island-eq" data-paused={!session.playing} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <ChevronDown
                className={`mr-1 size-4 shrink-0 text-white/45 transition-transform duration-300 ${expanded ? "rotate-180" : ""}`}
              />
            </div>
          </button>
          <MotionPresence>{expanded ? (
            <div className="ymt-island-details">
              <div className="ymt-island-members">
                {session.members.length === 1
                  ? "Пока только ты"
                  : session.members.map((member) => member.name).join(" · ")}
              </div>
              <div className="ymt-island-control-row">
                <button
                  className="ymt-island-control"
                  type="button"
                  aria-label={session.playing ? "Пауза" : "Играть"}
                  onClick={() => togetherService.togglePlayback()}
                >
                  {session.playing ? <Pause className="size-4" /> : <Play className="size-4" />}
                </button>
                <button
                  className="ymt-island-control"
                  type="button"
                  aria-label="Следующий трек"
                  onClick={() => togetherService.nextTrack()}
                >
                  <SkipForward className="size-4" />
                </button>
                <button className="ymt-island-leave" type="button" onClick={() => togetherService.leaveSession()}>
                  {session.role === "host" ? "Завершить" : "Выйти"}
                </button>
              </div>
            </div>
          ) : null}</MotionPresence>
        </div>
      </div>
    )}</MotionPresence>;
  }

  if (state.notice) {
    return <MotionPresence>{(
      <div className="ymt-island-root" role="status">
        <div className="ymt-island" data-compact="true">
          <div className="ymt-island-notice">{state.notice.text}</div>
        </div>
      </div>
    )}</MotionPresence>;
  }

  return <MotionPresence>{null}</MotionPresence>;
}
