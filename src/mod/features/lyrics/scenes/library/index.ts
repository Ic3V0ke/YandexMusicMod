import type { SceneDef } from "../engine";
import { dangerScenes } from "./danger";
import { fameScenes } from "./fame";
import { feelingScenes } from "./feelings";
import { lifeScenes } from "./life";
import { loveScenes } from "./love";
import { luxuryScenes } from "./luxury";
import { magicScenes } from "./magic";
import { natureScenes } from "./nature";
import { seasonScenes } from "./seasons";
import { spaceScenes } from "./space";
import { spiritScenes } from "./spirit";
import { streetScenes } from "./streets";
import { studioScenes } from "./studio";
import { techScenes } from "./tech";
import { wildScenes } from "./wild";

export const ALL_SCENES: SceneDef[] = [
  ...dangerScenes,
  ...natureScenes,
  ...loveScenes,
  ...spaceScenes,
  ...luxuryScenes,
  ...spiritScenes,
  ...lifeScenes,
  ...feelingScenes,
  ...fameScenes,
  ...techScenes,
  ...streetScenes,
  ...wildScenes,
  ...seasonScenes,
  ...magicScenes,
  ...studioScenes,
];
