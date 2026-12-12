import { cleanProfileName, createProfile, normalizeFriendCode } from "./identity";
import { TogetherNetwork } from "./network";
import { TogetherPlayback, type SessionBridge } from "./session";
import { clockOffsetFromExchange } from "./sync";
import type {
  FriendRecord,
  FriendView,
  NetworkStatus,
  SessionCommand,
  SessionInvite,
  TogetherProfile,
  TogetherSettings,
  TogetherSnapshot,
  WireMessage,
} from "./types";

const PROFILE_KEY = "listenTogether/profile";
const FRIENDS_KEY = "listenTogether/friends";
const SETTINGS_KEY = "listenTogether/settings";

const DEFAULT_SETTINGS: TogetherSettings = { enabled: true, sharing: true, profanity: false };
const EMPTY_PROFILE: TogetherProfile = { code: "", name: "Слушатель" };

export class TogetherService {
  private profile: TogetherProfile = EMPTY_PROFILE;
  private records: FriendRecord[] = [];
  private settings: TogetherSettings = DEFAULT_SETTINGS;
  private network: TogetherNetwork | null = null;
  private playback: TogetherPlayback | null = null;
  private readonly online = new Set<string>();
  private readonly clockOffsets = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private ensureTimer: ReturnType<typeof setInterval> | null = null;
  private clockTimer: ReturnType<typeof setInterval> | null = null;
  private snapshot: TogetherSnapshot = {
    ready: false,
    profile: EMPTY_PROFILE,
    network: "starting",
    networkError: null,
    friends: [],
    settings: DEFAULT_SETTINGS,
    invite: null,
    session: null,
    notice: null,
  };
  private initialized = false;

  private localRate = 1;

  setTimeRate(rate: number) {
    if (this.localRate === rate) return;
    this.localRate = rate;
    this.playback?.rateChanged();
  }

  readonly getSnapshot = (): TogetherSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    const [storedProfile, storedFriends, storedSettings] = await Promise.all([
      this.read(PROFILE_KEY),
      this.read(FRIENDS_KEY),
      this.read(SETTINGS_KEY),
    ]);

    this.profile = this.parseProfile(storedProfile) ?? createProfile();
    this.records = this.parseFriends(storedFriends);
    this.settings = {
      enabled: storedSettings?.enabled !== false,
      sharing: storedSettings?.sharing !== false,
      profanity: storedSettings?.profanity === true,
    };

    await Promise.all([this.write(PROFILE_KEY, this.profile), this.write(FRIENDS_KEY, this.records)]);

    const bridge: SessionBridge = {
      getProfile: () => this.profile,
      getRate: () => this.localRate,
      getSettings: () => this.settings,
      getOnlineFriends: () => this.records.filter((item) => item.relation === "friend" && this.online.has(item.code)),
      isFriend: (code) => this.records.some((item) => item.code === code && item.relation === "friend"),
      send: (code, message) => this.send(code, message),
      getClockOffset: (code) => this.clockOffsets.get(code) ?? null,
      onChanged: () => this.emit(),
    };
    this.playback = new TogetherPlayback(bridge);
    this.network = new TogetherNetwork(this.profile.code, {
      onStatus: (status, error) => this.onNetworkStatus(status, error),
      onOpen: (code) => this.onConnectionOpen(code),
      onClose: (code) => this.onConnectionClose(code),
      onMessage: (code, message) => this.onMessage(code, message),
    });

    this.playback.start();
    if (this.settings.enabled) void this.network.start();
    else this.snapshot = { ...this.snapshot, network: "offline" };

    this.ensureTimer = setInterval(() => this.ensureConnections(), 12000);
    this.clockTimer = setInterval(() => this.pingFriends(), 10000);
    window.addEventListener("beforeunload", this.shutdown);
    this.emit();
  }

  async addFriend(rawCode: string): Promise<string | null> {
    const code = normalizeFriendCode(rawCode);
    if (!code) return "Проверь код: он должен выглядеть как YM-XXXXXX-XXXXXX-XXXXXX-XXXXXX";
    if (code === this.profile.code) return "Это твой собственный код";
    if (!this.settings.enabled) return "Сначала включи совместное прослушивание";

    const existing = this.records.find((item) => item.code === code);
    if (existing?.relation === "friend") return "Этот человек уже в друзьях";
    if (existing?.relation === "incoming") {
      await this.acceptFriend(code);
      return null;
    }
    if (existing?.relation === "outgoing") return "Заявка уже отправлена, ждём подтверждения";

    this.records.push({ code, name: "Новый слушатель", relation: "outgoing", addedAt: Date.now() });
    await this.write(FRIENDS_KEY, this.records);
    this.emit();
    this.network?.connect(code);
    if (this.network?.isOnline(code)) this.sendFriendRequest(code);
    return null;
  }

  async acceptFriend(code: string): Promise<void> {
    const record = this.records.find((item) => item.code === code);
    if (!record || record.relation !== "incoming") return;
    record.relation = "friend";
    await this.write(FRIENDS_KEY, this.records);
    this.network?.connect(code);
    this.send(code, { v: 1, type: "friend-accepted", profile: this.profile });
    this.sendPresence(code);
    this.playback?.onFriendOnline(code);
    this.emit();
  }

  async rejectFriend(code: string): Promise<void> {
    const record = this.records.find((item) => item.code === code);
    if (!record || record.relation !== "incoming") return;
    this.records = this.records.filter((item) => item.code !== code);
    await this.write(FRIENDS_KEY, this.records);
    this.send(code, { v: 1, type: "friend-rejected" });
    this.network?.close(code);
    this.emit();
  }

  async removeFriend(code: string): Promise<void> {
    if (!this.records.some((item) => item.code === code)) return;
    this.records = this.records.filter((item) => item.code !== code);
    await this.write(FRIENDS_KEY, this.records);
    this.send(code, { v: 1, type: "friend-remove" });
    this.playback?.onFriendRemoved(code);
    this.network?.close(code);
    this.emit();
  }

  async setProfileName(name: string): Promise<void> {
    this.profile = { ...this.profile, name: cleanProfileName(name) };
    await this.write(PROFILE_KEY, this.profile);
    for (const code of this.online) this.sendPresence(code);
    this.playback?.profileChanged();
    this.emit();
  }

  async setSetting<K extends keyof TogetherSettings>(key: K, value: TogetherSettings[K]): Promise<void> {
    this.settings = { ...this.settings, [key]: value };
    await this.write(SETTINGS_KEY, this.settings);

    if (key === "enabled") {
      if (value) void this.network?.start();
      else {
        this.playback?.stop();
        this.network?.destroy();
      }
    }
    if (key === "sharing") {
      if (!value) this.playback?.endHostedSession("sharing-disabled");
      for (const code of this.online) this.sendPresence(code);
    }
    this.emit();
  }

  acceptInvite(): void {
    this.playback?.acceptInvite();
  }

  joinFriend(code: string): void {
    this.playback?.joinFriend(code);
  }

  declineInvite(): void {
    this.playback?.declineInvite();
  }

  dismissInvite(): void {
    this.playback?.dismissInvite();
  }

  leaveSession(): void {
    this.playback?.leaveSession();
  }

  togglePlayback(): void {
    this.playback?.togglePlayback();
  }

  nextTrack(): void {
    this.playback?.nextTrack();
  }

  getSessionInvite(code: string): SessionInvite | null {
    return this.playback?.getAvailableInvite(code) ?? null;
  }

  private readonly shutdown = (): void => {
    this.playback?.stop();
    this.network?.destroy();
  };

  private async read(key: string): Promise<any> {
    try {
      return await window.yandexMusicMod.getStorageValue(key);
    } catch {
      return null;
    }
  }

  private async write(key: string, value: unknown): Promise<void> {
    try {
      await window.yandexMusicMod.setStorageValue(key, value);
    } catch {}
  }

  private parseProfile(value: any): TogetherProfile | null {
    const code = normalizeFriendCode(String(value?.code ?? ""));
    return code ? { code, name: cleanProfileName(value?.name) } : null;
  }

  private parseFriends(value: any): FriendRecord[] {
    if (!Array.isArray(value)) return [];
    const result: FriendRecord[] = [];
    const seen = new Set<string>();
    for (const item of value) {
      const code = normalizeFriendCode(String(item?.code ?? ""));
      if (!code || code === this.profile.code || seen.has(code)) continue;
      if (!["friend", "incoming", "outgoing"].includes(String(item?.relation))) continue;
      seen.add(code);
      result.push({
        code,
        name: cleanProfileName(item?.name, "Слушатель"),
        relation: item.relation,
        addedAt: Number(item.addedAt) || Date.now(),
      });
    }
    return result;
  }

  private emit(): void {
    const friends: FriendView[] = this.records
      .map((record) => ({
        ...record,
        online: this.online.has(record.code),
        canJoin:
          record.relation === "friend" &&
          this.online.has(record.code) &&
          !!this.playback?.getAvailableInvite(record.code),
      }))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, "ru"));

    this.snapshot = {
      ready: this.initialized,
      profile: this.profile,
      network: this.snapshot.network,
      networkError: this.snapshot.networkError,
      friends,
      settings: this.settings,
      invite: this.playback?.invite ?? null,
      session: this.playback?.session ?? null,
      notice: this.playback?.notice ?? null,
    };
    for (const listener of this.listeners) listener();
  }

  private onNetworkStatus(status: NetworkStatus, error?: string): void {
    this.snapshot = { ...this.snapshot, network: status, networkError: error ?? null };
    if (status === "online") this.ensureConnections();
    this.emit();
  }

  private ensureConnections(): void {
    if (!this.settings.enabled || !this.network) return;
    for (const record of this.records) {
      if (record.relation === "outgoing" || (record.relation === "friend" && this.profile.code < record.code)) {
        this.network.connect(record.code);
      }
    }
  }

  private onConnectionOpen(code: string): void {
    this.online.add(code);
    this.send(code, { v: 1, type: "clock-ping", t0: Date.now() });
    const record = this.records.find((item) => item.code === code);
    if (record?.relation === "outgoing") this.sendFriendRequest(code);
    if (record?.relation === "friend") {
      this.sendPresence(code);
      this.playback?.onFriendOnline(code);
    }
    this.emit();
  }

  private onConnectionClose(code: string): void {
    this.online.delete(code);
    this.clockOffsets.delete(code);
    this.playback?.onFriendOffline(code);
    this.emit();
  }

  private sendFriendRequest(code: string): void {
    this.send(code, { v: 1, type: "friend-request", profile: this.profile });
  }

  private sendPresence(code: string): void {
    if (!this.records.some((item) => item.code === code && item.relation === "friend")) return;
    this.send(code, {
      v: 1,
      type: "presence",
      profile: this.profile,
      invite: this.playback?.hostedInvite ?? null,
    });
  }

  private send(code: string, message: WireMessage): boolean {
    return this.network?.send(code, message) ?? false;
  }

  private pingFriends(): void {
    if (!this.settings.enabled) return;
    for (const record of this.records) {
      if (record.relation === "outgoing") this.sendFriendRequest(record.code);
      if (record.relation === "friend") this.sendPresence(record.code);
    }
    for (const code of this.online) this.send(code, { v: 1, type: "clock-ping", t0: Date.now() });
    this.ensureConnections();
  }

  private onMessage(code: string, message: WireMessage): void {
    const record = this.records.find((item) => item.code === code);

    if (message.type === "clock-ping") {
      this.send(code, { v: 1, type: "clock-pong", t0: message.t0, t1: Date.now(), t2: Date.now() });
      return;
    }
    if (message.type === "clock-pong") {
      const now = Date.now();
      const offset = clockOffsetFromExchange(message.t0, message.t1, message.t2, now);
      if (offset !== null && now - message.t0 < 30000) {
        const previous = this.clockOffsets.get(code);
        this.clockOffsets.set(code, previous === undefined ? offset : previous * 0.7 + offset * 0.3);
      }
      return;
    }

    if (message.type === "friend-request") {
      if (message.profile.code !== code) return;
      const name = cleanProfileName(message.profile.name);
      if (record?.relation === "friend") {
        this.send(code, { v: 1, type: "friend-accepted", profile: this.profile });
        return;
      }
      if (record?.relation === "outgoing") {
        record.relation = "friend";
        record.name = name;
        void this.write(FRIENDS_KEY, this.records);
        this.send(code, { v: 1, type: "friend-accepted", profile: this.profile });
        this.sendPresence(code);
        this.playback?.onFriendOnline(code);
      } else if (!record) {
        this.records.push({ code, name, relation: "incoming", addedAt: Date.now() });
        void this.write(FRIENDS_KEY, this.records);
      } else {
        record.name = name;
      }
      this.emit();
      return;
    }

    if (message.type === "friend-accepted") {
      if (record?.relation !== "outgoing" || message.profile.code !== code) return;
      record.relation = "friend";
      record.name = cleanProfileName(message.profile.name);
      void this.write(FRIENDS_KEY, this.records);
      this.sendPresence(code);
      this.playback?.onFriendOnline(code);
      this.emit();
      return;
    }

    if (message.type === "friend-rejected") {
      if (record?.relation !== "outgoing") return;
      this.records = this.records.filter((item) => item.code !== code);
      void this.write(FRIENDS_KEY, this.records);
      this.network?.close(code);
      this.emit();
      return;
    }

    if (message.type === "friend-remove") {
      if (!record) return;
      this.records = this.records.filter((item) => item.code !== code);
      void this.write(FRIENDS_KEY, this.records);
      this.playback?.onFriendRemoved(code);
      this.network?.close(code);
      this.emit();
      return;
    }

    if (message.type === "presence" && !record) {
      this.send(code, { v: 1, type: "friend-remove" });
      this.network?.close(code);
      return;
    }

    if (record?.relation !== "friend") return;

    if (message.type === "presence") {
      if (message.profile.code !== code) return;
      record.name = cleanProfileName(message.profile.name);
      void this.write(FRIENDS_KEY, this.records);
      this.playback?.handlePresence(code, message.invite);
      this.emit();
      return;
    }

    this.playback?.handleMessage(code, message);
  }
}

export const togetherService = new TogetherService();
