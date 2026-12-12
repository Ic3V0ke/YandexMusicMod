import { useState } from "react";
import { UsersRound } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@ui/components/ui/popover";
import { useListenTogether } from "@ui/hooks/use-listen-together";
import { ListenTogether } from "./listen-together";

export function ListenTogetherEntry() {
  const state = useListenTogether();
  const [open, setOpen] = useState(false);
  const onlineCount = state.friends.filter((friend) => friend.relation === "friend" && friend.online).length;

  return (
    <Popover open={open} onOpenChange={setOpen} modal={false}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="ymd-nav-btn ymt-nav-button yavibe-sidebar-action yavibe-glass-button"
          aria-label="Открыть совместное прослушивание"
          data-yavibe-tooltip="Вместе"
          data-open={open}
          data-active={!!state.session}
        >
          <UsersRound />
          <span className="yavibe-sidebar-label">Вместе</span>
          {(onlineCount > 0 || state.session) && <span className="ymt-nav-presence" aria-hidden="true" />}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={14}
        collisionPadding={12}
        className="ymt-popover yavibe-ui-panel yavibe-ui-theme"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <ListenTogether onClose={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
