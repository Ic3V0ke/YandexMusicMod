import { useCallback, useState } from "react";

import { StatsButton } from "./stats-button";
import { StatsPanel } from "./stats-panel";

/** Кнопка статистики в навигации и полноэкранная панель, которую она открывает. Рендерится в App.tsx */
export function StatsEntry() {
  const [open, setOpen] = useState(false);
  const handleOpen = useCallback(() => setOpen(true), []);
  const handleClose = useCallback(() => setOpen(false), []);

  return (
    <>
      <StatsButton onClick={handleOpen} open={open} />
      <StatsPanel open={open} onClose={handleClose} />
    </>
  );
}
