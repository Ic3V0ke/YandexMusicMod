import { createLabOpening, createLabTrigger } from "../audio-lab/triggers";
import { transitionEngine } from "./index";

export const TRANSITION_ID = "yavibe-transition-engine";
export const transitionOpening = createLabOpening();

export function createTransitionTrigger(surface: "wave" | "player") {
  const trigger = createLabTrigger(surface, {
    name: "Transition Engine",
    id: TRANSITION_ID,
    attribute: "data-yavibe-transition",
    path: "M3 7h3c4.5 0 7.5 10 12 10h3M3 17h3c1.25 0 2.45-.77 3.6-2m4.8-6c1.15-1.23 2.35-2 3.6-2h3",
    opening: transitionOpening,
    subscribe: transitionEngine.subscribe,
    isActive: () => transitionEngine.snapshot().phase === "mixing",
  });
  return trigger;
}
