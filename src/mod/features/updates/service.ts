import { describeUpdateFailure, type UpdatePhase } from "./errors";
import { getAppVersion } from "~/mod/features/utils/api";
import { fetchLatestRelease, isUpdateAvailable, type ReleaseInfo } from "./github";

export type UpdateStatus = "idle" | "checking" | "available" | "downloading" | "installing" | "error";

export type UpdatesSnapshot = {
  ready: boolean;
  currentVersion: string;
  currentAppVersion: string;
  latest: ReleaseInfo | null;
  status: UpdateStatus;
  autoEnabled: boolean;
  progress: number;
  error: string | null;
  lastChecked: number | null;
};

const AUTO_KEY = "updates/autoEnabled";
const DISMISSED_KEY = "updates/dismissedTag";
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const CURRENT_VERSION = import.meta.env.VITE_MOD_VERSION;

class UpdatesService {
  private readonly listeners = new Set<() => void>();
  private initialized = false;
  private autoEnabled = false;
  private dismissedTag = "";
  private snapshot: UpdatesSnapshot = {
    ready: false,
    currentVersion: CURRENT_VERSION,
    currentAppVersion: getAppVersion(),
    latest: null,
    status: "idle",
    autoEnabled: false,
    progress: 0,
    error: null,
    lastChecked: null,
  };

  readonly getSnapshot = () => this.snapshot;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    try {
      this.autoEnabled = (await window.yandexMusicMod.getStorageValue(AUTO_KEY)) === true;
      this.dismissedTag = (await window.yandexMusicMod.getStorageValue(DISMISSED_KEY)) || "";
    } catch {}
    window.yandexMusicMod.onUpdateProgress?.((_event, progress) => this.setProgress(progress));
    window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
      if (key === AUTO_KEY) {
        this.autoEnabled = value === true;
        this.emit({ autoEnabled: this.autoEnabled });
        if (this.autoEnabled && this.snapshot.status === "available") void this.startUpdate();
      }
    });
    this.emit({ ready: true, autoEnabled: this.autoEnabled });
    setTimeout(() => void this.checkNow(), 3000);
    setInterval(() => void this.checkNow(), CHECK_INTERVAL_MS);
  }

  async checkNow(manual = false): Promise<void> {
    if (["checking", "downloading", "installing"].includes(this.snapshot.status)) return;
    this.emit({ status: "checking", error: null });
    try {
      const release = await fetchLatestRelease();
      const newer = isUpdateAvailable(release.tag, CURRENT_VERSION, getAppVersion());
      const show = newer && (manual || release.tag !== this.dismissedTag);
      this.emit({
        latest: release,
        lastChecked: Date.now(),
        status: show ? "available" : "idle",
        progress: 0,
        error: null,
      });
      if (show && this.autoEnabled) await this.startUpdate();
    } catch (error) {
      this.reportFailure(error, "check");
    }
  }

  async startUpdate(): Promise<void> {
    const { latest: release, status } = this.snapshot;
    if (status !== "available" || !release) return;
    this.emit({ status: "downloading", progress: 0, error: null });
    let phase: UpdatePhase = "download";
    try {
      const result = await window.yandexMusicMod.downloadUpdate(release.asset);
      if (!result.ok || !result.path) throw new Error(result.error || "Не удалось скачать установщик");
      phase = "install";
      this.emit({ status: "installing", progress: 100 });
      const installed = await window.yandexMusicMod.installUpdate(result.path);
      if (!installed.ok) throw new Error(installed.error || "Не удалось запустить установщик");
    } catch (error) {
      this.reportFailure(error, phase);
    }
  }

  dismiss(): void {
    if (this.snapshot.status === "available" && this.snapshot.latest) {
      this.dismissedTag = this.snapshot.latest.tag;
      window.yandexMusicMod.setStorageValue(DISMISSED_KEY, this.dismissedTag);
    }
    this.emit({ status: "idle", error: null, progress: 0 });
  }

  openRelease(): void {
    if (this.snapshot.latest) void window.yandexMusicMod.openRelease(this.snapshot.latest.url);
  }

  private reportFailure(error: unknown, phase: UpdatePhase) {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const { message, diagnostic } = describeUpdateFailure(error, phase, offline);
    console.warn("[YAVIBE Updates] Operation failed", diagnostic);
    this.emit({ status: "error", error: message, ...(phase === "check" ? { lastChecked: Date.now() } : {}) });
  }

  private setProgress(progress: { loaded: number; total: number }): void {
    if (this.snapshot.status !== "downloading") return;
    const percent = progress.total > 0 ? Math.min(99, Math.round((progress.loaded / progress.total) * 100)) : 0;
    this.emit({ progress: percent });
  }

  private emit(patch: Partial<UpdatesSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }
}

export const updatesService = new UpdatesService();
