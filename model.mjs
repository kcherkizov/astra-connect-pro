function metres(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function sample(previous, point) {
  const reported = Number.isFinite(point.speed) && point.speed >= 0 ? point.speed : null;
  const seconds = previous ? (point.time - previous.time) / 1000 : 0;
  if (seconds <= 0 || seconds > 15) return { metres: 0, speed: reported };
  const distance = metres(previous, point);
  const noise = Math.max(4, (previous.accuracy + point.accuracy) / 2);
  if (distance / seconds > 100) return { metres: 0, speed: reported, outlier: true };
  const moved = distance > noise;
  return { metres: moved ? distance : 0, speed: reported ?? (moved ? distance / seconds : null), moved };
}

export function consumption(fills) {
  let previousFull = null;
  let litres = 0;
  let result = null;
  const sorted = [...fills].sort((a, b) => a.odo - b.odo || a.date.localeCompare(b.date) || a.time - b.time);
  for (const fill of sorted) {
    litres += fill.liters;
    if (fill.full) {
      if (previousFull !== null && fill.odo > previousFull) result = litres / (fill.odo - previousFull) * 100;
      else result = null;
      previousFull = fill.odo;
      litres = 0;
    }
  }
  return result;
}
