function travelStep(x, direction, area, width, seconds) {
  const min = area.x;
  const max = min + Math.max(0, area.width - width);
  x = Math.max(min, Math.min(max, x));
  const distance = direction < 0 ? x - min : max - x;
  const speed = Math.max(24, 140 * Math.min(1, distance / 90));
  const next = x + direction * speed * Math.max(0, Math.min(0.1, seconds));
  const stopped = distance <= 1 || next <= min || next >= max;
  return { x: stopped ? (direction < 0 ? min : max) : next, stopped };
}
module.exports = { travelStep };
