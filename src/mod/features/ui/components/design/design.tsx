// Общие элементы интерфейса мода в стиле панели статистики: тёмные карточки, янтарный акцент
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@ui/lib/utils";

import "./design.css";

/** Значок статистики: три столбика по росту. Пока играет музыка, они тихо пляшут */
export function StatsIcon(props: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("ymd-nav-icon ymd-stats-icon", props.className)} aria-hidden="true">
      <path d="M5.5 19.5v-5" style={{ ["--n" as string]: 0 }} />
      <path d="M12 19.5v-10" style={{ ["--n" as string]: 1 }} />
      <path d="M18.5 19.5v-15" style={{ ["--n" as string]: 2 }} />
    </svg>
  );
}

/** Значок меню: два ползунка. При наведении и в открытом меню ручки разъезжаются */
export function MenuIcon(props: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("ymd-nav-icon ymd-menu-icon", props.className)} aria-hidden="true">
      <path className="ymd-menu-rail" d="M3.5 7.5h17M3.5 16.5h17" />
      <circle className="ymd-menu-knob ymd-menu-knob-a" cx="8.5" cy="7.5" r="2.9" />
      <circle className="ymd-menu-knob ymd-menu-knob-b" cx="15.5" cy="16.5" r="2.9" />
    </svg>
  );
}

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
};

/** Переключатель вариантов с подложкой, которая переезжает к выбранному */
export function Segmented<T extends string>(props: {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  role?: "group" | "tablist";
  className?: string;
  optionClassName?: string;
}) {
  const index = Math.max(
    0,
    props.options.findIndex((option) => option.value === props.value),
  );
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  const [hop, setHop] = useState(-1);
  const first = useRef(true);

  useLayoutEffect(() => {
    const update = () => {
      const button = buttons.current[index];
      if (button) setThumb({ left: button.offsetLeft, width: button.offsetWidth });
    };
    update();
    const observer = new ResizeObserver(update);
    for (const button of buttons.current) if (button) observer.observe(button);
    return () => observer.disconnect();
  }, [index, props.options.length]);

  // Отклик только на выбор пользователя, не на первое появление
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setHop(index);
    const timer = setTimeout(() => setHop(-1), 500);
    return () => clearTimeout(timer);
  }, [index]);

  const isTabs = props.role === "tablist";

  return (
    <div role={props.role ?? "group"} aria-label={props.ariaLabel} className={cn("ymd-seg", props.className)}>
      {thumb && (
        <span
          className="ymd-seg-thumb"
          aria-hidden="true"
          style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }}
        />
      )}
      {props.options.map((option, i) => {
        const selected = i === index;
        return (
          <button
            key={option.value}
            ref={(element) => {
              buttons.current[i] = element;
            }}
            type="button"
            role={isTabs ? "tab" : undefined}
            aria-selected={isTabs ? selected : undefined}
            aria-pressed={isTabs ? undefined : selected}
            data-hop={hop === i}
            className={cn("ymd-seg-option", props.optionClassName)}
            onClick={() => props.onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
