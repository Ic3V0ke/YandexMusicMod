import { createLabOpening, createLabTrigger } from "../audio-lab/triggers";
import { timeLab } from "./index";
import { timeIsActive } from "./profile";

export const TIME_LAB_ID = "yavibe-time-lab";
export const timeLabOpening = createLabOpening();

export function createTimeLabTrigger(surface: "wave" | "player") {
  return createLabTrigger(surface, {
    name: "Time Lab",
    id: TIME_LAB_ID,
    attribute: "data-yavibe-time-lab",
    path: "M12 3.75a8.25 8.25 0 1 1-8.25 8.25A8.25 8.25 0 0 1 12 3.75Zm0 3.9V12l3.05 1.8",
    opening: timeLabOpening,
    subscribe: timeLab.subscribe,
    isActive() {
      const { profile, roomRate } = timeLab.snapshot();
      return timeIsActive(profile, roomRate);
    },
  });
}
