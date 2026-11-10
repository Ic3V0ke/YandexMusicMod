// Настройка сбора статистики. Читаем один раз и дальше следим за изменениями, как в discordRPC
export const STATS_ENABLED_KEY = "stats/enabled";

let statsEnabled = true;

export function isStatsEnabled(): boolean {
  return statsEnabled;
}

window.yandexMusicMod.onStorageChanged((key: string, value: any) => {
  if (key === STATS_ENABLED_KEY) statsEnabled = value === false ? false : true;
});

(async () => {
  statsEnabled = (await window.yandexMusicMod.getStorageValue(STATS_ENABLED_KEY)) === false ? false : true;
})();
