import { useSyncExternalStore } from "react";
import { updatesService } from "~/mod/features/updates";

export function useUpdates() {
  return useSyncExternalStore(updatesService.subscribe, updatesService.getSnapshot, updatesService.getSnapshot);
}
