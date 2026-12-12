import { StatsIcon } from "@ui/components/design/design";

import { usePlayback } from "./hooks";
import "./stats.css";

/** Кнопка статистики. При воспроизведении столбики на значке движутся. */
export function StatsButton(props: { onClick: () => void; open?: boolean }) {
  const playback = usePlayback();

  return (
    <button
      type="button"
      aria-label="Открыть статистику прослушиваний"
      data-yavibe-tooltip="Статистика"
      onClick={props.onClick}
      data-open={!!props.open}
      data-playing={!!playback?.playing}
      className="ymd-nav-btn yavibe-sidebar-action yavibe-glass-button"
    >
      <StatsIcon />
      <span className="yavibe-sidebar-label">Статистика</span>
    </button>
  );
}
