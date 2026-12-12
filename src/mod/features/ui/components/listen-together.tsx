import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  LogOut,
  Radio,
  Trash2,
  UserPlus,
  UsersRound,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { togetherService } from "~/mod/features/listen-together";
import { useListenTogether } from "@ui/hooks/use-listen-together";
import { SwitchRow } from "@ui/components/ui/switch-row";
import { Input } from "@ui/components/ui/input";
import { Button } from "@ui/components/ui/button";
import type { FriendView, NetworkStatus } from "~/mod/features/listen-together/types";
import { useGlassActiveLens } from "../glass/use-active-lens";

const NETWORK_LABELS: Record<NetworkStatus, string> = {
  starting: "Запуск соединения",
  online: "Связь подключена",
  reconnecting: "Восстановление связи",
  offline: "Связь выключена",
  error: "Ошибка соединения",
};

const CONTACTS_PER_PAGE = 4;

export function ListenTogether({ onClose }: { onClose: () => void }) {
  const state = useListenTogether();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<"main" | "friends">("main");
  const [page, setPage] = useState(1);
  const tabList = useGlassActiveLens(tab);
  const tabId = useId();

  useEffect(() => {
    if (state.ready) setName(state.profile.name);
  }, [state.ready, state.profile.name]);

  useEffect(() => setPage(1), [tab, state.friends.length]);

  const incoming = state.friends.filter((friend) => friend.relation === "incoming");
  const outgoing = state.friends.filter((friend) => friend.relation === "outgoing");
  const friends = state.friends.filter((friend) => friend.relation === "friend");
  const contacts = [...incoming, ...outgoing, ...friends];
  const pageCount = Math.max(1, Math.ceil(contacts.length / CONTACTS_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const visibleContacts = contacts.slice((currentPage - 1) * CONTACTS_PER_PAGE, currentPage * CONTACTS_PER_PAGE);

  async function addFriend() {
    if (!code.trim()) return;
    setAdding(true);
    try {
      const error = await togetherService.addFriend(code);
      if (error) toast.error(error);
      else {
        setCode("");
        toast.success("Заявка будет доставлена, когда друг откроет Яндекс Музыку");
      }
    } finally {
      setAdding(false);
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(state.profile.code);
      toast.success("Твой код скопирован");
    } catch {
      toast.error("Не удалось скопировать код");
    }
  }

  return (
    <div className="ymt-panel">
      <header className="ymt-panel-head yavibe-section-head">
        <span className="ymt-panel-icon">
          <UsersRound />
        </span>
        <div className="min-w-0 flex-1">
          <div className="ymt-panel-title yavibe-section-title">Слушать вместе</div>
          <div className="ymt-panel-subtitle">Друзья и синхронное прослушивание</div>
        </div>
        <button type="button" className="ymt-panel-close yavibe-control" aria-label="Закрыть" onClick={onClose}>
          <X />
        </button>
      </header>

      <div
        ref={tabList}
        className="ymt-panel-tabs yavibe-segmented"
        role="tablist"
        aria-label="Разделы совместного прослушивания"
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? "main" : event.key === "End" ? "friends" : tab === "main" ? "friends" : "main";
          setTab(next);
          event.currentTarget.querySelector<HTMLButtonElement>(`[data-ymt-tab="${next}"]`)?.focus();
        }}
      >
        <button
          type="button"
          role="tab"
          id={`${tabId}-main`}
          aria-controls={`${tabId}-panel`}
          aria-selected={tab === "main"}
          data-ymt-tab="main"
          tabIndex={tab === "main" ? 0 : -1}
          onClick={() => setTab("main")}
        >
          Настройки
        </button>
        <button
          type="button"
          role="tab"
          id={`${tabId}-friends`}
          aria-controls={`${tabId}-panel`}
          aria-selected={tab === "friends"}
          data-ymt-tab="friends"
          tabIndex={tab === "friends" ? 0 : -1}
          onClick={() => setTab("friends")}
        >
          Друзья
          {incoming.length > 0 && <span>{incoming.length}</span>}
        </button>
      </div>

      {tab === "main" ? (
        <div key="main" className="ymt-panel-body" role="tabpanel" id={`${tabId}-panel`} aria-labelledby={`${tabId}-main`}>
          <SwitchRow
            id="listen-together-enabled"
            label="Совместное прослушивание"
            checked={state.settings.enabled}
            onCheckedChange={(value) => void togetherService.setSetting("enabled", value)}
          />

          {!state.session && (
            <div className="ymt-network">
              {state.network === "online" ? <Wifi className="text-green-500" /> : <WifiOff />}
              <span>{NETWORK_LABELS[state.network]}</span>
            </div>
          )}
          {state.networkError && <div className="text-xs break-words text-destructive">{state.networkError}</div>}

          <div className="ymt-name-field">
            <label htmlFor="listen-together-name">Твоё имя у друзей</label>
            <Input
              id="listen-together-name"
              value={name}
              maxLength={32}
              disabled={!state.ready}
              onChange={(event) => setName(event.target.value)}
              onBlur={() => void togetherService.setProfileName(name)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
          </div>

          <div className="ymt-code-field yavibe-card">
            <div>Твой код для добавления</div>
            <button type="button" onClick={() => void copyCode()} title={state.profile.code} aria-label="Скопировать код приглашения">
              <span className="ymt-panel-code">{state.profile.code || "Создаём код…"}</span>
              <Copy />
            </button>
          </div>

          {!state.session && (
            <SwitchRow
              id="listen-together-sharing"
              label="Приглашать друзей, когда я включаю музыку"
              checked={state.settings.sharing}
              disabled={!state.settings.enabled}
              onCheckedChange={(value) => void togetherService.setSetting("sharing", value)}
            />
          )}
          <SwitchRow
            id="listen-together-profanity"
            label="Дерзкие уведомления с матом"
            checked={state.settings.profanity}
            onCheckedChange={(value) => void togetherService.setSetting("profanity", value)}
          />

          {state.session && (
            <div className="ymt-session-card">
              <div className="ymt-session-icon">{state.session.role === "host" ? <Crown /> : <Radio />}</div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">
                  {state.session.role === "host" ? "Твоя комната" : `С ${state.session.host.name}`}
                </div>
                <div className="truncate text-[11px] text-muted-foreground">
                  Участников: {state.session.members.length}
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => togetherService.leaveSession()}>
                <LogOut />
                {state.session.role === "host" ? "Завершить" : "Выйти"}
              </Button>
            </div>
          )}

          <div className="ymt-add-field">
            <div>Добавить друга</div>
            <div className="ymt-add-row">
              <Input
                value={code}
                placeholder="YM-XXXXXX-XXXXXX-XXXXXX-XXXXXX"
                aria-label="Код друга"
                disabled={!state.settings.enabled}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void addFriend();
                }}
              />
              <Button
                variant="outline"
                className="yavibe-control"
                disabled={adding || !code.trim() || !state.settings.enabled}
                onClick={() => void addFriend()}
              >
                <UserPlus />
                {adding ? "Ждём…" : "Добавить"}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div key="friends" className="ymt-panel-body ymt-friends-body" role="tabpanel" id={`${tabId}-panel`} aria-labelledby={`${tabId}-friends`}>
          {contacts.length === 0 ? (
            <div className="ymt-friends-empty">
              <UsersRound />
              <p>
                Отправь свой код другу и добавь его код на вкладке «Настройки». После подтверждения вы увидите друг
                друга онлайн.
              </p>
            </div>
          ) : (
            visibleContacts.map((friend) => (
              <FriendRow key={friend.code} friend={friend}>
                {friend.relation === "incoming" && (
                  <>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="Принять"
                      onClick={() => void togetherService.acceptFriend(friend.code)}
                    >
                      <Check className="text-green-500" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Отклонить"
                      onClick={() => void togetherService.rejectFriend(friend.code)}
                    >
                      <X />
                    </Button>
                  </>
                )}
                {friend.relation === "outgoing" && (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Отменить заявку"
                    onClick={() => void togetherService.removeFriend(friend.code)}
                  >
                    <Trash2 />
                  </Button>
                )}
                {friend.relation === "friend" && (
                  <>
                    {friend.canJoin && (
                      <Button size="sm" variant="outline" onClick={() => togetherService.joinFriend(friend.code)}>
                        <Radio />
                        Слушать
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Удалить из друзей"
                      onClick={() => void togetherService.removeFriend(friend.code)}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </FriendRow>
            ))
          )}

          {pageCount > 1 && (
            <div className="ymt-pagination">
              <Button
                size="icon"
                variant="ghost"
                aria-label="Предыдущая страница"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronLeft />
              </Button>
              <span>
                {currentPage} / {pageCount}
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Следующая страница"
                disabled={currentPage === pageCount}
                onClick={() => setPage(currentPage + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FriendRow({ friend, children }: { friend: FriendView; children: React.ReactNode }) {
  const status =
    friend.relation === "incoming"
      ? "Хочет в друзья"
      : friend.relation === "outgoing"
        ? "Заявка отправлена"
        : friend.online
          ? "Онлайн"
          : "Офлайн";
  return (
    <div className="ymt-friend-row yavibe-list-item">
      <span
        className={`ymt-friend-dot ${friend.online ? "is-online" : ""}`}
        title={friend.online ? "Онлайн" : "Офлайн"}
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{friend.name}</div>
        <div className="text-[11px] text-muted-foreground">{status}</div>
      </div>
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </div>
  );
}
