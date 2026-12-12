import { createMotionSpring } from "../../app-animations/motion";

type LensBounds = { x: number; y: number; width: number; height: number };
const axes = ["x", "y", "width", "height"] as const;

export function createGlassActiveIndicator() {
  const element = document.createElement("div");
  element.className = "yavibe-glass-active-indicator";
  element.setAttribute("aria-hidden", "true");
  element.style.transformOrigin = "0 0";
  let target: LensBounds | null = null;
  const spring = createMotionSpring([0, 0, 0, 0], "lens", (values, resting) => {
    draw(values);
    element.toggleAttribute("data-yavibe-lens-moving", !resting);
  }, .15, 3);

  function draw([x = 0, y = 0, width = 0, height = 0]: number[]) {
    if (!target) return;
    const sx = width / Math.max(1, target.width);
    const sy = height / Math.max(1, target.height);
    element.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${sx.toFixed(5)},${sy.toFixed(5)})`;
  }

  function place(bounds: LensBounds, snap = false) {
    const previous = target;
    if (!snap && previous && axes.every((axis) => Math.abs(previous[axis] - bounds[axis]) < .25)) return;
    target = bounds;
    element.style.width = `${bounds.width.toFixed(2)}px`;
    element.style.height = `${bounds.height.toFixed(2)}px`;
    if (previous && !snap) draw(spring.values());
    spring.to(axes.map((axis) => bounds[axis]), snap || !previous);
    element.dataset.visible = "";
  }

  function hide() {
    spring.stop();
    target = null;
    delete element.dataset.visible;
    delete element.dataset.pressed;
    delete element.dataset.yavibeLensMoving;
  }

  return { element, place, hide };
}
