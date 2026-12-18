import { alphabet } from "./format.js";
import { resolution as n } from "./depth.js";
import { simplify, rings } from "./decimate.js";

const half = n / 2;
const header = 9;
export const isContour = hash => typeof hash === "string" && /^L2R[e-m]/.test(hash);

function layout(axis, flags) {
  const mirror = (i) => !!(flags & (1 << ((axis + i) % 3)));
  // Store only the radius when a pair of transverse boundaries is mirrored.
  const widths = [mirror(0) ? 6 : 7, ...(mirror(1) ? [6] : [7, 7]), ...(mirror(2) ? [6] : [7, 7])];
  const bits = widths.reduce((a, b) => a + b);
  return { mirror, widths, bits };
}

function extent(view, start, stride, trim) {
  const low = [], high = [];
  for (let j = start, i = 0; i < n; i++, j += stride) {
    if (view.near[j] <= n) {
      low.push(view.near[j]);
      high.push(view.far[j]);
    }
  }
  if (!low.length) return [half, half];
  const skip = Math.floor(low.length * trim);
  if (!skip) return [Math.min(...low), Math.max(...high)];
  const order = (a, b) => a - b;
  return [low.sort(order)[skip], high.sort(order)[high.length - 1 - skip]];
}

export function sections(views, axis, trim) {
  return Array.from({ length: n }, (_, i) => [
    ...extent(views[(axis + 2) % 3], i * n, 1, trim),
    ...extent(views[axis], i, n, trim),
  ]);
}

// A narrow protrusion can stretch an entire cross section into a ridge.
// Try cutting it at the 94th percentile and coding its base and tip instead.
export function peaks(views) {
  const options = [];
  for (let axis = 0; axis < 3; axis++) {
    const view = views[(axis + 1) % 3];
    for (const sign of [1, -1]) {
      const heights = new Uint8Array(n * n);
      for (let i = 0; i < heights.length; i++)
        if (view.near[i] <= n) heights[i] = sign > 0 ? view.far[i] : n - view.near[i];
      const occupied = heights.filter(h => h > 0).sort();
      const cut = occupied[Math.floor(occupied.length * 0.94)];
      if (!cut || cut > 0.8 * n) continue;
      // A thin fin can fall between the top view's sample rays. Locate its
      // transverse bounds from both side views, including their depths.
      const bounds = h => {
        let a = n, b = 0, c = n, d = 0;
        const side = views[axis], front = views[(axis + 2) % 3];
        for (let i = h; i < n; i++) {
          const z = sign > 0 ? i : n - 1 - i;
          for (let j = 0; j < n; j++) {
            const p = j * n + z, q = z * n + j;
            if (side.near[p] <= n) {
              a = Math.min(a, j); b = Math.max(b, j + 1);
              c = Math.min(c, side.near[p]); d = Math.max(d, side.far[p]);
            }
            if (front.near[q] <= n) {
              a = Math.min(a, front.near[q]); b = Math.max(b, front.far[q]);
              c = Math.min(c, j); d = Math.max(d, j + 1);
            }
          }
        }
        return [a, b, c, d];
      };
      const base = bounds(cut + 1);
      const tip = bounds(Math.floor(0.2 * cut + 0.8 * n));
      if (tip[0] > tip[1] || (base[1] - base[0]) * (base[3] - base[2]) > n * n / 5) continue;
      options.push({ axis, sign, cut, base, tip });
    }
  }
  return options.sort((a, b) => a.cut - b.cut);
}

function encodePeak(peak, flags) {
  let payload = alphabet[Math.round(peak.cut * 63 / n)];
  for (const rect of [peak.base, peak.tip]) {
    for (let j = 0; j < 4; j += 2) {
      let lo = Math.min(62, Math.floor(rect[j] * 63 / n));
      let hi = Math.max(lo + 1, Math.ceil(rect[j + 1] * 63 / n));
      if (flags & (1 << ((peak.axis + 1 + j / 2) % 3))) {
        lo = Math.min(lo, 63 - hi);
        hi = 63 - lo;
      }
      payload += alphabet[lo] + alphabet[hi];
    }
  }
  return payload;
}

function joinPeak(body, size, tag, values) {
  const axis = (tag - 1) % 3, sign = tag <= 3 ? 1 : -1;
  const root = values[0];
  if (!root || root >= 63) throw new RangeError("Invalid peak");
  const rows = [[root, ...values.slice(1, 5)], [63, ...values.slice(5)]];
  for (const row of rows)
    if (row[1] >= row[2] || row[3] >= row[4]) throw new RangeError("Invalid peak bounds");
  if (sign < 0) {
    rows.forEach(row => row[0] = 63 - row[0]);
    rows.reverse();
  }
  const peak = rings(rows, size, axis, 2, 63, 63);
  const offset = body.positions.length / 3;
  return {
    positions: Float32Array.of(...body.positions, ...peak.positions),
    indices: Uint32Array.of(...body.indices, ...peak.indices.map(i => offset + i)),
  };
}

export function contour(rows, size, axis, flags, budget, peak) {
  const tag = peak ? peak.axis + (peak.sign > 0 ? 1 : 4) : 0;
  if (peak) {
    if (peak.axis === axis || (flags & (1 << peak.axis))) return [];
    const j = peak.axis === (axis + 1) % 3 ? 0 : 2;
    rows = rows.map(row => {
      const cut = value => peak.sign > 0 ? Math.min(value, peak.cut) : Math.max(value, n - peak.cut);
      const copy = row.slice();
      copy[j] = cut(row[j]);
      copy[j+1] = cut(row[j+1]);
      return copy;
    });
    budget -= 9;
  }
  const { mirror, bits, widths } = layout(axis, flags);
  const count = mirror(0) ? half : n;
  const folded = rows.slice(0, count).map((row, i) => {
    const out = mirror(0) ? row.map((x, j) => Math.round((x + rows[n - 1 - i][j]) / 2)) : row.slice();
    for (let j = 0; j < 4; j += 2) if (mirror(1 + j / 2)) {
      const r = Math.round((out[j + 1] - out[j]) / 2);
      out[j] = half - r;
      out[j + 1] = half + r;
    }
    return out;
  });
  const limit = Math.min(63, Math.floor((budget - header) * 6 / bits));
  const stations = simplify(folded, limit);
  let payload = alphabet[flags + 8 * tag] + alphabet[stations.length];
  let value = 0, pending = 0;
  for (const i of stations) {
    const [a, b, c, d] = folded[i];
    const fields = [i, ...(mirror(1) ? [b - half] : [a, b]), ...(mirror(2) ? [d - half] : [c, d])];
    for (let j = 0; j < widths.length; j++) {
      value = (value << widths[j]) | fields[j];
      pending += widths[j];
      while (pending >= 6) {
        pending -= 6;
        payload += alphabet[(value >>> pending) & 63];
      }
    }
  }
  if (pending) payload += alphabet[(value << (6 - pending)) & 63];
  if (peak) payload += encodePeak(peak, flags);
  const dims = size.map(x => alphabet[Math.round(x * 63)]).join("");
  return [0, 1, 2].map(s => "L2R" + alphabet[30 + s * 3 + axis] + dims + payload);
}

export function readContour(hash) {
  if (hash.length < header || hash.length > 256 || !/^[\w-]+$/.test(hash))
    throw new RangeError("Invalid contour packet");
  const values = Array.from(hash, c => alphabet.indexOf(c));
  const code = values[3] - 30, axis = code % 3, tag = values[7] >> 3, flags = values[7] & 7, count = values[8];
  const size = values.slice(4, 7).map(x => x / 63);
  const { mirror, bits } = layout(axis, flags);
  const end = (mirror(0) ? half : n) - 1;
  if (!size.includes(1) || size.includes(0) || tag > 6 || (tag && (flags & (1 << ((tag - 1) % 3)))) || count < 2 || count > end + 1 ||
      hash.length !== header + Math.ceil(count * bits / 6) + (tag ? 9 : 0))
    throw new RangeError("Invalid contour header");
  let value = 0, pending = 0, pos = header;
  function take(width) {
    while (pending < width) {
      value = (value << 6) | values[pos++];
      pending += 6;
    }
    pending -= width;
    return (value >>> pending) & ((1 << width) - 1);
  }
  function pair(sym) {
    if (!sym) return [take(7), take(7)];
    const radius = take(6);
    return [half - radius, half + radius];
  }
  const rows = [];
  for (let i = 0; i < count; i++) {
    const x = take(mirror(0) ? 6 : 7);
    const [a, b] = pair(mirror(1)), [c, d] = pair(mirror(2));
    if ((i ? x <= rows[i - 1][0] : x !== 0) || a < 0 || a > b || b > n || c < 0 || c > d || d > n)
      throw new RangeError("Invalid contour coordinates");
    rows.push([x, a, b, c, d]);
  }
  if (rows.at(-1)[0] !== end || (value & ((1 << pending) - 1)))
    throw new RangeError("Invalid contour end");
  if (mirror(0)) {
    for (let i = count - 1; i >= 0; i--) rows.push([n - 1 - rows[i][0], ...rows[i].slice(1)]);
  }
  const body = rings(rows, size, axis, Math.floor(code / 3), n);
  return { ...(tag ? joinPeak(body, size, tag, values.slice(-9)) : body), symmetry: flags };
}
