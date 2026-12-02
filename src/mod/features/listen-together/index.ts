import "./listen-together.css";
import { togetherService } from "./service";

void togetherService.init();

export { togetherService } from "./service";
export type { TogetherSnapshot } from "./types";
