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
// 素材可见脚底在窗口内的基线；不以透明窗口底边作为脚底。
function groundPosition(area, mode) {
  const foot = ["run", "crawl"].includes(mode) ? 233 : 245;
  return Math.round(Math.max(area.y, area.y + area.height - foot));
}
function dragPosition(origin, start, cursor, areas) {
  return require("./pet-state.cjs").visiblePosition(
    {
      x: origin.x + cursor.x - start.x,
      y: origin.y + cursor.y - start.y,
    },
    areas,
  );
}
// Explicit dimensions prevent cumulative native-window growth at fractional DPI.
function movePetWindow(window, x, y) {
  window.setBounds({
    x: Math.round(x),
    y: Math.round(y),
    width: 230,
    height: 270,
  });
}
function fallStep(y, speed, ground, seconds) {
  const dt = Math.max(0, Math.min(0.05, seconds));
  speed = Math.min(900, speed + 1800 * dt);
  const next = Math.min(ground, y + speed * dt);
  return { y: next, speed, landed: next >= ground };
}
module.exports = {
  fallStep,
  travelStep,
  groundPosition,
  dragPosition,
  movePetWindow,
};
