import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { StatsIcon } from "@ui/components/design/design";

import { usePlayback } from "./hooks";
import "./stats.css";

const TARGET_SELECTOR = 'div[class*="NavbarDesktopUserWidget_userProfileContainer"]';
const MOD_CONTAINER_ID = "mod-sheet-container";
const CONTAINER_ID = "mod-stats-container";

/**
 * Контейнер для кнопки в навигации: над кнопкой меню мода, перед блоком профиля.
 * Элемент создаётся один раз и возвращается на место, если приложение перерисовало навигацию.
 */
function useNavbarSlot(): HTMLDivElement {
  const [container] = useState(() => {
    const element = document.createElement("div");
    element.id = CONTAINER_ID;
    element.style.display = "flex";
    element.style.justifyContent = "center";
    element.style.marginBottom = "8px";
    return element;
  });

  useEffect(() => {
    let raf = 0;

    const place = () => {
      raf = 0;
      const target = document.querySelector(TARGET_SELECTOR);
      const parent = target?.parentNode;

      if (!target || !parent) {
        if (container.isConnected) container.remove();
        return;
      }

      // Если контейнер меню мода уже есть, встаём прямо перед ним, иначе перед блоком профиля
      const modContainer = document.getElementById(MOD_CONTAINER_ID);
      const anchor = modContainer && modContainer.parentNode === parent ? modContainer : target;

      if (container.parentNode !== parent || container.nextSibling !== anchor) {
        parent.insertBefore(container, anchor);
      }
    };

    // Наблюдатель срабатывает на любое изменение страницы, поэтому проверку откладываем до следующего кадра
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(place);
    };

    place();

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (raf) cancelAnimationFrame(raf);
      container.remove();
    };
  }, [container]);

  return container;
}

/** Кнопка статистики в навигации Яндекс Музыки. Пока играет музыка, столбики на значке тихо пляшут */
export function StatsButton(props: { onClick: () => void; open?: boolean }) {
  const container = useNavbarSlot();
  const playback = usePlayback();

  return createPortal(
    <button
      type="button"
      aria-label="Открыть статистику прослушиваний"
      onClick={props.onClick}
      data-open={!!props.open}
      data-playing={!!playback?.playing}
      className="ymd-nav-btn"
    >
      <StatsIcon />
      <span className="trigger-text hidden lg:inline">Статистика</span>
    </button>,
    container,
  );
}
