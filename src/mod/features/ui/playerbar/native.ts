export const PLAYER_BAR = 'section:is([data-test-id="PLAYERBAR_DESKTOP"], [data-test-id="MOBILE_PLAYERBAR"], [data-test-id="PLAYERBAR_MOBILE"])';
export const PLAY_TOGGLE = 'button:is([data-test-id="PLAY_BUTTON"],[data-test-id="PAUSE_BUTTON"])';
export const ARTWORK = '[data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER"], [class*="PlayerBarMobile_coverContainer__"]';
export const DESCRIPTION = '[class*="PlayerBarDesktop"][class*="_description__"], [class*="PlayerBarMobile_description__"]';
export const TRACK_TITLE = '[class~="yavibe-wave-track-name"] > button, [data-test-id="TRACK_TITLE"], [class*="Meta_titleContainer__"]';
export const TIMELINE = '[data-test-id="TIMECODE_WRAPPER"]';
export const SEEK = 'input[data-test-id="TIMECODE_SLIDER"]';

export function timeLabel(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const remaining = String(whole % 60).padStart(2, "0");
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${remaining}`
    : `${minutes}:${remaining}`;
}
