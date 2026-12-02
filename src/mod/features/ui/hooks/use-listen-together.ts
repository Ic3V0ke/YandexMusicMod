import { useSyncExternalStore } from "react";
import { togetherService } from "~/mod/features/listen-together";

export function useListenTogether() {
  return useSyncExternalStore(togetherService.subscribe, togetherService.getSnapshot, togetherService.getSnapshot);
}
