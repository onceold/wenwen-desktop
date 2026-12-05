// Work in display-independent coordinates; negative origins are valid.
function beside(anchor, area, w, h, offset = 48) {
  const width = Math.min(w, area.width),
    height = Math.min(h, area.height);
  const left = anchor.x - width - 4,
    right = anchor.x + anchor.width + 4;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const x = left >= area.x ? left : right;
  return {
    width,
    height,
    x: clamp(x, area.x, area.x + area.width - width),
    y: clamp(anchor.y + offset, area.y, area.y + area.height - height),
  };
}
module.exports = { beside };
