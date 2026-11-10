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
    };
    VERSION: string;
    __getPlayerState: () => any;
  }
}

export {};
