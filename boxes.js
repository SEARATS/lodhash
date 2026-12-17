import { grid, envelope } from "./spectrum.js";
import { pack } from "./records.js";

// Approximate the two transverse silhouettes by a small set of boxes.
// Keep empty spans as gaps and split where doing so removes most empty volume.
export function boxes(masks, size, limit) {
  const a = size.indexOf(1),
    u = (a + 1) % 3,
    v = (a + 2) % 3;
  const profiles = [envelope(masks[a], false), envelope(masks[v], true)];

  function span(start, end) {
    while (start < end && !profiles[0].radius[start]) start++;
    while (end > start && !profiles[0].radius[end - 1]) end--;
    if (start === end) return null;
    const extent = [0, 0, 0],
      center = [0, 0, 0];
    extent[a] = (end - start) / grid;
    center[a] = ((end + start) / grid - 1) / 2;
    for (let i = 0; i < 2; i++) {
      const b = i ? v : u;
      const { radius, center: offset } = profiles[i];
      let low = 1,
        high = -1;
      for (let j = start; j < end; j++) {
        if (!radius[j]) continue;
        low = Math.min(low, offset[j] - radius[j]);
        high = Math.max(high, offset[j] + radius[j]);
      }
      if (high <= low) return null;
      extent[b] = ((high - low) * size[b]) / 2;
      center[b] = ((low + high) * size[b]) / 4;
    }
    return {
      start,
      end,
      volume: extent[0] * extent[1] * extent[2],
      part: { type: "box", center, size: extent },
    };
  }

  const first = span(0, grid);
  if (!first) return pack([{ type: "box", size }]);
  const spans = [first];
  while (spans.length < limit) {
    let best;
    for (const current of spans) {
      for (let i = current.start + 1; i < current.end; i++) {
        const left = span(current.start, i),
          right = span(i, current.end);
        if (!left || !right) continue;
        const gain = current.volume - left.volume - right.volume;
        if (gain > (best?.gain ?? first.volume * 0.01)) best = { current, left, right, gain };
      }
    }
    if (!best) break;
    spans.splice(spans.indexOf(best.current), 1, best.left, best.right);
  }
  return pack(spans.map((s) => s.part));
}
