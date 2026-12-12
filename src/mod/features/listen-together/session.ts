import { createId } from "./identity";
import {
  getSonata,
  playTrackById,
  readNowPlaying,
  seekTo as sonataSeek,
  skipNext,
  skipPrevious,
  togglePlayback as sonataToggle,
} from "~/mod/features/stats/playback";
import { getPlayback, seekTo as audioSeek } from "~/mod/features/lyrics/playback";
import {
  hasUnexpectedSeek,
  sessionRate,
  needsSeek,
  PAUSE_TIMEOUT_MS,
  RECONNECT_TIMEOUT_MS,
  remotePosition,
  SESSION_HEARTBEAT_MS,
} from "./sync";
import type {
  FriendRecord,
  SessionCommand,
  SessionInvite,
  SessionNotice,
  SessionPlaybackState,
  SessionTrack,
  SessionView,
  TogetherProfile,
  TogetherSettings,
  WireMessage,
} from "./types";

export type SessionBridge = {
  getRate: () => number;
  getProfile: () => TogetherProfile;
  getSettings: () => TogetherSettings;
  getOnlineFriends: () => FriendRecord[];
  isFriend: (code: string) => boolean;
  send: (code: string, message: WireMessage) => boolean;
  getClockOffset: (code: string) => number | null;
  onChanged: () => void;
};

type HostSession = {
  id: string;
  createdAt: number;
  members: Map<string, TogetherProfile>;
  invited: Set<string>;
  legacy: Set<string>;
  revision: number;
  lastBroadcastAt: number;
  lastObservedAt: number;
  lastPosition: number;
  lastSignature: string;
  pauseStartedAt: number | null;
  lastState: SessionPlaybackState | null;
};

type ListenerSession = {
  id: string;
  host: TogetherProfile;
  status: "connecting" | "active" | "reconnecting";
  lastState: SessionPlaybackState | null;
  lastRevision: number;
  appliedRevision: number;
  alignAt: number;
  receivedAt: number;
  disconnectedAt: number | null;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class TogetherPlayback {
  private host: HostSession | null = null;
  private listener: ListenerSession | null = null;
  private currentInvite: SessionInvite | null = null;
  private readonly availableInvites = new Map<string, SessionInvite>();
  private readonly handledInvites = new Set<string>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private applyChain: Promise<void> = Promise.resolve();
  private remoteDepth = 0;
  private patchedSonata: any = null;
  private currentNotice: SessionNotice | null = null;

  constructor(private readonly bridge: SessionBridge) {}

  get invite(): SessionInvite | null {
    return this.currentInvite;
  }

  get notice(): SessionNotice | null {
    return this.currentNotice;
  }

  get hostedInvite(): SessionInvite | null {
    if (!this.host) return null;
    return {
      sessionId: this.host.id,
      host: this.bridge.getProfile(),
      track: this.host.lastState?.track ?? this.readTrack(),
      createdAt: this.host.createdAt,
    };
  }

  private get hostRate() {
    return this.host?.legacy.size ? 1 : sessionRate(this.bridge.getRate());
  }

  rateChanged() {
    if (this.host && this.hostRate !== this.host.lastState?.rate) this.broadcastState();
  }

  get session(): SessionView | null {
    if (this.host) {
      const now = readNowPlaying();
      const track = this.readTrack();
      return {
        role: "host",
        rate: this.hostRate,
        legacyRate: !!this.host.legacy.size,
        status: "active",
        sessionId: this.host.id,
        host: this.bridge.getProfile(),
        members: [this.bridge.getProfile(), ...this.host.members.values()],
        track,
        playing: !!now?.playing,
        position: this.readPosition(now),
        updatedAt: Date.now(),
      };
    }

    if (!this.listener) return null;
    const state = this.listener.lastState;
    const target = state
      ? remotePosition({
          position: state.position,
          rate: state.rate,
          sentAt: state.sentAt,
          playing: state.playing,
          remoteClockOffset: this.bridge.getClockOffset(this.listener.host.code),
          now: Date.now(),
          duration: state.track?.duration,
        })
      : 0;
    return {
      role: "listener",
      rate: sessionRate(state?.rate),
      legacyRate: !!state && state.rate === undefined,
      status: this.listener.status,
      sessionId: this.listener.id,
      host: this.listener.host,
      members: state?.members ?? [this.listener.host, this.bridge.getProfile()],
      track: state?.track ?? null,
      playing: state?.playing ?? false,
      position: target,
      updatedAt: this.listener.receivedAt,
    };
  }

  start(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => this.tick(), 500);
  }

  stop(): void {
    if (this.host) this.endHostedSession("host-left");
    if (this.listener) this.leaveSession();
    this.currentInvite = null;
    this.availableInvites.clear();
    this.bridge.onChanged();
  }

  getAvailableInvite(code: string): SessionInvite | null {
    return this.availableInvites.get(code) ?? null;
  }

  acceptInvite(): void {
    if (!this.currentInvite) return;
    this.joinInvite(this.currentInvite);
  }

  joinFriend(code: string): void {
    const invite = this.availableInvites.get(code);
    if (invite) this.joinInvite(invite);
  }

  declineInvite(): void {
    const invite = this.currentInvite;
    if (!invite) return;
    this.handledInvites.add(invite.sessionId);
    this.bridge.send(invite.host.code, { v: 1, type: "session-decline", sessionId: invite.sessionId });
    this.currentInvite = null;
    this.showNextInvite();
    this.bridge.onChanged();
  }

  dismissInvite(): void {
    if (!this.currentInvite) return;
    this.handledInvites.add(this.currentInvite.sessionId);
    this.currentInvite = null;
    this.showNextInvite();
    this.bridge.onChanged();
  }

  leaveSession(): void {
    if (this.host) {
      this.endHostedSession("host-left");
      return;
    }
    if (!this.listener) return;
    const { id, host } = this.listener;
    this.handledInvites.add(id);
    this.bridge.send(host.code, { v: 1, type: "session-leave", sessionId: id });
    this.listener = null;
    this.availableInvites.delete(host.code);
    this.setNotice("Ты вышел из совместного прослушивания");
    this.bridge.onChanged();
  }

  togglePlayback(): void {
    if (this.listener) {
      this.sendCommand({ action: "toggle" });
      return;
    }
    sonataToggle();
  }

  nextTrack(): void {
    if (this.listener) {
      this.sendCommand({ action: "next" });
      return;
    }
    skipNext();
  }

  handlePresence(code: string, invite: SessionInvite | null): void {
    if (!invite) {
      this.availableInvites.delete(code);
      if (this.currentInvite?.host.code === code) this.currentInvite = null;
      return;
    }
    this.receiveInvite(code, invite);
  }

  handleMessage(code: string, message: WireMessage): void {
    if (message.type === "session-invite") {
      this.receiveInvite(code, message.invite);
      return;
    }

    if (message.type === "session-state") {
      this.receiveState(code, message.state);
      return;
    }

    if (message.type === "session-end") {
      if (this.listener?.id === message.sessionId && this.listener.host.code === code) {
        const text =
          message.reason === "pause-timeout" ? "Комната закрылась после 10 минут паузы" : "Ведущий завершил комнату";
        this.clearListener();
        this.setNotice(text);
      }
      this.availableInvites.delete(code);
      if (this.currentInvite?.sessionId === message.sessionId) this.currentInvite = null;
      this.bridge.onChanged();
      return;
    }

    if (message.type === "session-error") {
      if (this.listener?.id === message.sessionId && this.listener.host.code === code) {
        this.clearListener();
        this.setNotice(message.message || "Не удалось подключиться к комнате");
      }
      return;
    }

    if (!("sessionId" in message) || !this.host || message.sessionId !== this.host.id || !this.bridge.isFriend(code))
      return;

    if (message.type === "session-join") {
      const profile = this.bridge.getOnlineFriends().find((friend) => friend.code === code);
      if (!profile) return;
      if (message.supportsRate === true) this.host.legacy.delete(code);
      else this.host.legacy.add(code);
      this.host.members.set(code, { code, name: profile.name });
      this.broadcastState();
      this.bridge.onChanged();
      return;
    }

    if (message.type === "session-leave") {
      this.host.members.delete(code);
      this.host.legacy.delete(code);
      this.broadcastState();
      this.bridge.onChanged();
      return;
    }

    if (message.type === "session-command" && this.host.members.has(code)) {
      void this.executeHostCommand(message.command);
    }
  }

  onFriendOnline(code: string): void {
    if (this.host) this.inviteFriend(code);
    if (this.listener?.host.code === code && this.listener.status === "reconnecting") {
      this.bridge.send(code, { v: 1, type: "session-join", supportsRate: true, sessionId: this.listener.id });
    }
  }

  onFriendOffline(code: string): void {
    if (this.host?.members.delete(code)) {
      this.host.legacy.delete(code);
      this.broadcastState();
      this.bridge.onChanged();
    }
    if (this.listener?.host.code === code) {
      this.listener.status = "reconnecting";
      this.listener.disconnectedAt = Date.now();
      this.bridge.onChanged();
    }
  }

  onFriendRemoved(code: string): void {
    this.availableInvites.delete(code);
    if (this.currentInvite?.host.code === code) this.currentInvite = null;
    if (this.host?.members.has(code)) {
      this.host.members.delete(code);
      this.host.legacy.delete(code);
      this.broadcastState();
    }
    if (this.listener?.host.code === code) {
      this.clearListener();
      this.setNotice("Друг удалил тебя, совместная сессия завершена");
    }
    this.bridge.onChanged();
  }

  profileChanged(): void {
    if (this.host) this.broadcastState();
  }

  endHostedSession(reason: "host-left" | "pause-timeout" | "sharing-disabled"): void {
    if (!this.host) return;
    const id = this.host.id;
    for (const code of this.host.members.keys()) {
      this.bridge.send(code, { v: 1, type: "session-end", sessionId: id, reason });
    }
    this.handledInvites.add(id);
    this.host = null;
    if (reason === "pause-timeout") this.setNotice("Комната закрылась после 10 минут паузы");
    this.bridge.onChanged();
  }

  private tick(): void {
    if (!this.bridge.getSettings().enabled) return;
    this.patchSonata();

    if (this.listener) {
      this.tickListener();
      this.bridge.onChanged();
      return;
    }

    const now = readNowPlaying();
    const playing = !!now?.playing && !!now.id;
    if (!this.host) {
      if (playing && this.bridge.getSettings().sharing) this.createHostSession();
      return;
    }

    if (!now?.id) {
      this.endHostedSession("host-left");
      return;
    }

    const timestamp = Date.now();
    if (now.playing) {
      this.host.pauseStartedAt = null;
    } else {
      this.host.pauseStartedAt ??= timestamp;
      if (timestamp - this.host.pauseStartedAt >= PAUSE_TIMEOUT_MS) {
        this.endHostedSession("pause-timeout");
        return;
      }
    }

    const signature = `${now.id}:${now.playing}`;
    const signatureChanged = signature !== this.host.lastSignature;
    const seeked = hasUnexpectedSeek({
      previousPosition: this.host.lastPosition,
      currentPosition: this.readPosition(now),
      rate: this.hostRate,
      elapsedMs: timestamp - this.host.lastObservedAt,
      playing: now.playing,
    });
    if (signatureChanged || seeked || timestamp - this.host.lastBroadcastAt >= SESSION_HEARTBEAT_MS) {
      this.broadcastState();
    } else {
      this.host.lastObservedAt = timestamp;
      this.host.lastPosition = this.readPosition(now);
    }

    for (const friend of this.bridge.getOnlineFriends()) this.inviteFriend(friend.code);
    this.bridge.onChanged();
  }

  private createHostSession(): void {
    const now = readNowPlaying();
    if (!now?.playing || !now.id) return;
    this.currentInvite = null;
    this.host = {
      id: createId(),
      createdAt: Date.now(),
      members: new Map(),
      invited: new Set(),
      legacy: new Set(),
      revision: 0,
      lastBroadcastAt: 0,
      lastObservedAt: Date.now(),
      lastPosition: now.position,
      lastSignature: "",
      pauseStartedAt: null,
      lastState: null,
    };
    this.broadcastState();
    for (const friend of this.bridge.getOnlineFriends()) this.inviteFriend(friend.code);
    this.bridge.onChanged();
  }

  private inviteFriend(code: string): void {
    if (!this.host || this.host.invited.has(code) || !this.bridge.isFriend(code)) return;
    const invite = this.hostedInvite;
    if (!invite) return;
    if (this.bridge.send(code, { v: 1, type: "session-invite", invite })) {
      this.host.invited.add(code);
    }
  }

  private broadcastState(): void {
    if (!this.host) return;
    const now = readNowPlaying();
    if (!now?.id) return;
    const track = this.readTrack();
    const timestamp = Date.now();
    const state: SessionPlaybackState = {
      sessionId: this.host.id,
      revision: ++this.host.revision,
      rate: this.hostRate,
      host: this.bridge.getProfile(),
      members: [this.bridge.getProfile(), ...this.host.members.values()],
      track,
      playing: !!now.playing,
      position: this.readPosition(now),
      sentAt: timestamp,
    };
    this.host.lastState = state;
    this.host.lastBroadcastAt = timestamp;
    this.host.lastObservedAt = timestamp;
    this.host.lastPosition = state.position;
    this.host.lastSignature = `${now.id}:${now.playing}`;
    for (const code of this.host.members.keys()) {
      this.bridge.send(code, { v: 1, type: "session-state", state });
    }
  }

  private receiveInvite(code: string, invite: SessionInvite): void {
    if (!this.bridge.isFriend(code) || invite.host.code !== code || typeof invite.sessionId !== "string") return;
    this.availableInvites.set(code, invite);
    if (this.host || this.listener || this.handledInvites.has(invite.sessionId) || !this.bridge.getSettings().enabled)
      return;
    if (this.currentInvite?.sessionId === invite.sessionId) {
      this.currentInvite = invite;
    } else if (!this.currentInvite) {
      this.currentInvite = invite;
    }
    this.bridge.onChanged();
  }

  private joinInvite(invite: SessionInvite): void {
    if (this.host || this.listener) {
      this.setNotice("Сначала выйди из текущей комнаты");
      return;
    }
    if (!this.bridge.isFriend(invite.host.code)) return;
    this.handledInvites.add(invite.sessionId);
    this.currentInvite = null;
    this.listener = {
      id: invite.sessionId,
      host: invite.host,
      status: "connecting",
      lastState: null,
      lastRevision: 0,
      appliedRevision: 0,
      alignAt: 0,
      receivedAt: Date.now(),
      disconnectedAt: null,
    };
    this.bridge.send(invite.host.code, { v: 1, type: "session-join", supportsRate: true, sessionId: invite.sessionId });
    this.bridge.onChanged();
  }

  private receiveState(code: string, state: SessionPlaybackState): void {
    const listener = this.listener;
    if (!listener || listener.host.code !== code || listener.id !== state.sessionId) return;
    if (state.host.code !== code || !Number.isFinite(state.revision) || state.revision <= listener.lastRevision) return;
    if (listener.status !== "active" || listener.lastState?.track?.id !== state.track?.id ||
        listener.lastState?.playing !== state.playing) {
      listener.alignAt = Date.now() + SESSION_HEARTBEAT_MS / 2;
    }
    listener.lastRevision = state.revision;
    listener.lastState = state;
    listener.receivedAt = Date.now();
    listener.disconnectedAt = null;
    listener.status = "active";
    this.queueRemoteState(state);
    this.bridge.onChanged();
  }

  private tickListener(): void {
    const listener = this.listener;
    if (!listener) return;
    const now = Date.now();
    if (listener.status === "connecting" && now - listener.receivedAt > RECONNECT_TIMEOUT_MS) {
      this.clearListener();
      this.setNotice("Ведущий не ответил. Попробуй подключиться ещё раз");
      return;
    }
    if (listener.disconnectedAt && now - listener.disconnectedAt > RECONNECT_TIMEOUT_MS) {
      this.clearListener();
      this.setNotice("Связь с ведущим потеряна");
      return;
    }
    if (listener.status === "active" && now - listener.receivedAt > RECONNECT_TIMEOUT_MS) {
      listener.status = "reconnecting";
      listener.disconnectedAt = now;
    }
  }

  private clearListener(): void {
    if (this.listener) this.availableInvites.delete(this.listener.host.code);
    this.listener = null;
    this.showNextInvite();
  }

  private showNextInvite(): void {
    if (this.currentInvite || this.host || this.listener) return;
    const next = [...this.availableInvites.values()].find((invite) => !this.handledInvites.has(invite.sessionId));
    this.currentInvite = next ?? null;
  }

  private queueRemoteState(state: SessionPlaybackState): void {
    this.applyChain = this.applyChain
      .then(async () => {
        const listener = this.listener;
        if (!listener || listener.lastState !== state || state.revision <= listener.appliedRevision) return;
        listener.appliedRevision = state.revision;
        await this.applyRemoteState(state);
      })
      .catch((error) => {
        console.warn("[listen-together] не удалось синхронизировать плеер", error);
      });
  }

  private async applyRemoteState(state: SessionPlaybackState): Promise<void> {
    if (!state.track) return;
    const listener = this.listener;
    if (!listener) return;

    const current = readNowPlaying();
    const currentId = current?.id ? String(current.id).split(":")[0] : null;
    if (currentId !== state.track.id) {
      const started = this.callRemote(() => playTrackById(state.track!.id, state.track!.albumId ?? undefined));
      if (!started) throw new Error("Плеер ещё не готов");
      const ready = await this.waitForTrack(state.track.id, listener);
      if (!ready) return;
    }

    if (this.listener !== listener || listener.lastState !== state) return;
    const now = readNowPlaying();
    const target = remotePosition({
      position: state.position,
      rate: state.rate,
      sentAt: state.sentAt,
      playing: state.playing,
      remoteClockOffset: this.bridge.getClockOffset(codeFromState(state)),
      now: Date.now(),
      duration: state.track.duration,
    });

    // Once the decoder has started, remove start-up latency on one heartbeat.
    // Keep the wider steady-state tolerance to avoid chasing network jitter.
    const position = this.readPosition(now);
    const align = listener.alignAt > 0 && Date.now() >= listener.alignAt && state.playing &&
      now?.playing && this.bridge.getClockOffset(listener.host.code) !== null;
    if (align) listener.alignAt = 0;
    if (needsSeek(position, target) || (align && Math.abs(position - target) >= .15)) this.seekPrecise(target);
    const playing = !!readNowPlaying()?.playing;
    if (playing !== state.playing) this.callRemote(() => sonataToggle());
  }

  private async waitForTrack(trackId: string, listener: ListenerSession): Promise<boolean> {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (this.listener !== listener || listener.lastState?.track?.id !== trackId) return false;
      const current = readNowPlaying();
      if (current?.id && String(current.id).split(":")[0] === trackId) {
        await sleep(120);
        return true;
      }
      await sleep(100);
    }
    this.setNotice("Не удалось загрузить трек. Возможно, он недоступен в твоём регионе");
    return false;
  }

  private seekPrecise(position: number): void {
    this.callRemote(() => {
      if (!audioSeek(position)) sonataSeek(position);
    });
  }

  private callRemote<T>(callback: () => T): T {
    this.remoteDepth++;
    try {
      return callback();
    } finally {
      this.remoteDepth--;
    }
  }

  private async executeHostCommand(command: SessionCommand): Promise<void> {
    if (!this.host) return;
    switch (command.action) {
      case "toggle":
        sonataToggle();
        break;
      case "next":
        skipNext();
        break;
      case "previous":
        skipPrevious();
        break;
      case "seek":
        if (Number.isFinite(command.position)) this.seekPrecise(Math.max(0, command.position!));
        break;
      case "play-track":
        if (typeof command.trackId === "string" && command.trackId.length < 100) {
          playTrackById(command.trackId, command.albumId ?? undefined);
        }
        break;
    }
    await sleep(180);
    this.broadcastState();
  }

  private sendCommand(command: SessionCommand): void {
    if (!this.listener || this.listener.status !== "active") return;
    this.bridge.send(this.listener.host.code, {
      v: 1,
      type: "session-command",
      sessionId: this.listener.id,
      commandId: createId(),
      command,
    });
  }

  private patchSonata(): void {
    const sonata = getSonata();
    if (!sonata || this.patchedSonata === sonata) return;
    this.patchedSonata = sonata;
    if (sonata.__listenTogetherPatched) return;
    sonata.__listenTogetherPatched = true;

    const wrap = (method: string, action: "toggle" | "next" | "previous") => {
      const original = sonata[method];
      if (typeof original !== "function") return;
      sonata[method] = (...args: unknown[]) => {
        if (this.listener && this.remoteDepth === 0) {
          this.sendCommand({ action });
          return Promise.resolve();
        }
        return original.apply(sonata, args);
      };
    };
    wrap("togglePause", "toggle");
    wrap("moveForward", "next");
    wrap("moveBackward", "previous");

    const originalSetProgress = sonata.setProgress;
    if (typeof originalSetProgress === "function") {
      sonata.setProgress = (position: number) => {
        if (this.listener && this.remoteDepth === 0) {
          this.sendCommand({ action: "seek", position });
          return Promise.resolve();
        }
        return originalSetProgress.call(sonata, position);
      };
    }

    const originalPlayContext = sonata.playContext;
    if (typeof originalPlayContext === "function") {
      sonata.playContext = (context: any, ...args: unknown[]) => {
        if (this.listener && this.remoteDepth === 0) {
          const entityId = String(context?.contextData?.meta?.id ?? context?.queueParams?.entityId ?? "");
          const [trackId, albumId] = entityId.split(":");
          if (trackId) this.sendCommand({ action: "play-track", trackId, albumId: albumId ?? null });
          return Promise.resolve();
        }
        return originalPlayContext.call(sonata, context, ...args);
      };
    }
  }

  private readTrack(): SessionTrack | null {
    const now = readNowPlaying();
    if (!now?.id) return null;
    const sonataMeta = getSonata()?.state?.queueState?.currentEntity?.value?.entity?.data?.meta;
    const albumId = sonataMeta?.albums?.[0]?.id ?? sonataMeta?.albumId ?? String(now.id).split(":")[1] ?? null;
    return {
      id: String(now.id).split(":")[0]!,
      albumId: albumId === null || albumId === undefined ? null : String(albumId),
      title: now.title,
      artists: now.artists,
      cover: now.cover ?? null,
      duration: now.duration,
    };
  }

  private readPosition(now: ReturnType<typeof readNowPlaying>): number {
    if (!now) return 0;
    const playback = getPlayback();
    if (playback?.canSeek && (!now.duration || Math.abs(playback.duration - now.duration) < 3)) {
      return playback.position;
    }
    return now.position;
  }

  private setNotice(text: string): void {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.currentNotice = { id: Date.now(), text };
    this.noticeTimer = setTimeout(() => {
      this.currentNotice = null;
      this.bridge.onChanged();
    }, 5000);
    this.bridge.onChanged();
  }
}

function codeFromState(state: SessionPlaybackState): string {
  return state.host.code;
}
