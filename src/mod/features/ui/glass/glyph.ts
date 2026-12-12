/** Fit a glyph's visible ink around its viewBox centre. */
export function fitGlassGlyph(svg: SVGSVGElement, size?: number) {
  const clientWidth = svg.clientWidth;
  const clientHeight = svg.clientHeight;
  if (!clientWidth || !clientHeight) return null;
  const { x, y, width, height } = svg.getBBox();
  if (!width || !height) return null;
  const viewBox = svg.viewBox.baseVal;
  const viewWidth = viewBox.width || clientWidth;
  const viewHeight = viewBox.height || clientHeight;
  const naturalUnit = Math.min(clientWidth / viewWidth, clientHeight / viewHeight);
  const unit = size === undefined ? naturalUnit : size / Math.max(width, height);
  return {
    scale: unit / naturalUnit,
    dx: (viewBox.x + (viewWidth - width) / 2 - x) * unit,
    dy: (viewBox.y + (viewHeight - height) / 2 - y) * unit,
  };
}
