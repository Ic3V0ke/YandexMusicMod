declare global {
  interface Window {
    yandexMusicMod: {
      getStorageValue: (key: string) => any;
      setStorageValue: (key: string, value: any) => void;
      onStorageChanged: (cb: Function) => () => void;
      downloadTrack: (
        downloadInfo: any,
        trackMeta: any,
        customDownloadPath?: string,
        options?: {
          lyrics?: { text: string; synced: boolean; source: string } | null;
          saveLrc?: boolean;
        },
      ) => Promise<{
        ok: boolean;
        skipped?: boolean;
        lyrics?: boolean;
        error?: string;
        retryable?: boolean;
        cancelled?: boolean;
      }>;
      cancelDownloads?: () => Promise<{ ok: boolean }>;
      readStatsBackup?: () => Promise<string | null>;
      writeStatsBackup?: (contents: string) => void;
      resetStatsBackup?: () => Promise<{ ok: boolean }>;
      trackExists: (trackMeta: any, customDownloadPath?: string) => Promise<{ exists: boolean }>;
      selectDownloadFolder: () => Promise<{ success: boolean; path: string | null }>;
      openFolder: (folderPath: string) => Promise<{ success: boolean; error?: string }>;
      axios: (config: string) => Promise<{
        success: boolean;
        data?: any;
        error?: string;
        status?: number;
        statusText?: string;
        headers?: any;
      }>;
      decodeQrc?: (hex: string) => Promise<{ ok: boolean; text?: string; error?: string }>;
      downloadUpdate: (asset: {
        url: string;
        name: string;
        size: number;
        sha256: string | null;
      }) => Promise<{ ok: boolean; path?: string; error?: string }>;
      installUpdate: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
      openRelease: (url: string) => Promise<{ ok: boolean; error?: string }>;
      onUpdateProgress?: (cb: (event: unknown, progress: { loaded: number; total: number }) => void) => () => void;
    };
    VERSION: string;
    __getPlayerState: () => any;
  }
}

export {};
