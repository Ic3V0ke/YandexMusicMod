import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { UsersRound } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@ui/components/ui/popover";
import { useListenTogether } from "@ui/hooks/use-listen-together";
import { ListenTogether } from "./listen-together";

const TARGET_SELECTOR = 'div[class*="NavbarDesktopUserWidget_userProfileContainer"]';
const CONTAINER_ID = "mod-listen-together-container";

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

      const stats = document.getElementById("mod-stats-container");
      const modMenu = document.getElementById("mod-sheet-container");
      const anchor = stats?.parentNode === parent ? stats : modMenu?.parentNode === parent ? modMenu : target;
      if (container.parentNode !== parent || container.nextSibling !== anchor) parent.insertBefore(container, anchor);
    };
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

export function ListenTogetherEntry() {
  const container = useNavbarSlot();
  const state = useListenTogether();
  const [open, setOpen] = useState(false);
  const onlineCount = state.friends.filter((friend) => friend.relation === "friend" && friend.online).length;

  return (
    <Popover open={open} onOpenChange={setOpen} modal={false}>
      {createPortal(
        <PopoverTrigger asChild>
          <button
            type="button"
            className="ymd-nav-btn ymt-nav-button"
            aria-label="Открыть совместное прослушивание"
            data-open={open}
            data-active={!!state.session}
          >
            <UsersRound />
            <span className="trigger-text hidden lg:inline">Вместе</span>
            {(onlineCount > 0 || state.session) && <span className="ymt-nav-presence" aria-hidden="true" />}
          </button>
        </PopoverTrigger>,
        container,
      )}
      <PopoverContent
        side="top"
        align="start"
        sideOffset={14}
        collisionPadding={12}
        className="ymt-popover"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <ListenTogether onClose={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
