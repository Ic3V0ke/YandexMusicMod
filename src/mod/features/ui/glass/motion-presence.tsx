import { cloneElement, useLayoutEffect, useState, useSyncExternalStore, type HTMLAttributes, type ReactElement } from "react";
import { motionTime, subscribeMotion } from "../../app-animations/motion";

type PresenceElement = ReactElement<HTMLAttributes<HTMLElement> & { "data-yavibe-presence"?: string }>;
const getExitTime = () => motionTime(160);

/** Hold the last visual surface during exit, after its actions have closed. */
export function MotionPresence({ children }: { children: PresenceElement | null }) {
  const [last, setLast] = useState(children);
  const time = useSyncExternalStore(subscribeMotion, getExitTime);
  useLayoutEffect(() => {
    if (children || !time) {
      setLast(children);
      return;
    }
    const timer = window.setTimeout(() => setLast(null), time + 24);
    return () => clearTimeout(timer);
  }, [children, time]);

  if (children) return cloneElement(children, { "data-yavibe-presence": "open" });
  if (!last || !time) return null;
  return cloneElement(last, { "data-yavibe-presence": "closed", inert: true, "aria-hidden": true });
}
