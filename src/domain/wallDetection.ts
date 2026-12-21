/**
 * Wall detection from a floor plan raster.
 *
 * Walls are drawn with thick strokes; text, dimension lines, furniture and hatching use thin
 * lines, and dots, symbols or bold letters are compact. The detection therefore keeps only
 * dark strokes that are at least a minimum thickness wide (morphological opening) and drops
 * compact, point-like shapes. The minimum thickness is estimated from the plan itself: the
 * strokes of a plan form a thin group (text, lines) and a thick group (walls).
 *
 * All sizes here are in sample px (pixels of the analysed raster).
 */

/** Chamfer distance units per pixel (3-4 chamfer). */
const UNIT = 3;
/** Luminance threshold bounds for ink (0–255). */
const MIN_INK_LUMINANCE = 90;
const MAX_INK_LUMINANCE = 200;
/** A wall component must be at least this many times longer than the minimum thickness … */
const MIN_LENGTH_FACTOR = 8;
/** … and than its own stroke thickness (bold letters are only ~5× their stroke). */
const MIN_OWN_LENGTH_FACTOR = 10;
/** Elongation (extent² / area) below which a component is a blob, not a wall. */
const MIN_ELONGATION = 4;
/** Thick strokes must be at least this many times thicker than thin ones to be walls. */
const MIN_THICK_RATIO = 1.8;

/** Analysed raster: ink mask with its distance transform and stroke statistics. */
export interface InkImage {
  width: number;
  height: number;
  /** 1 = dark drawing. */
  ink: Uint8Array;
  /** Chamfer distance of each ink pixel to the nearest background pixel (UNIT per px). */
  dist: Uint16Array;
  /** Estimated minimum wall stroke thickness in px; null when the plan has no strokes. */
  autoThickness: number | null;
}

/** Otsu threshold of a luminance image (0–255): the value that best splits it in two. */
export function otsuThreshold(lum: Uint8Array): number {
  const hist = new Float64Array(256);
  for (const v of lum) hist[v] = (hist[v] ?? 0) + 1;
  return otsuSplit(hist, (i) => i);
}

/**
 * Otsu split of a histogram whose bin `i` has value `value(i)`: returns the last bin of the
 * lower class.
 */
function otsuSplit(hist: Float64Array, value: (i: number) => number): number {
  let total = 0;
  let sum = 0;
  for (let i = 0; i < hist.length; i++) {
    total += hist[i] ?? 0;
    sum += (hist[i] ?? 0) * value(i);
  }
  let w0 = 0;
  let sum0 = 0;
  let best = 0;
  let bestVar = -1;
  for (let i = 0; i < hist.length - 1; i++) {
    w0 += hist[i] ?? 0;
    sum0 += (hist[i] ?? 0) * value(i);
    const w1 = total - w0;
    if (w0 === 0 || w1 === 0) continue;
    const m0 = sum0 / w0;
    const m1 = (sum - sum0) / w1;
    const between = w0 * w1 * (m0 - m1) ** 2;
    if (between > bestVar) {
      bestVar = between;
      best = i;
    }
  }
  return best;
}

const INF = 65000;

/**
 * Chamfer (3-4) distance of every set pixel of `mask` to the nearest unset pixel; unset pixels
 * are 0. Pixels outside the image count as unset, or as set with `outsideSet`.
 */
export function distanceTransform(
  mask: Uint8Array,
  width: number,
  height: number,
  outsideSet = false,
): Uint16Array {
  const edge = outsideSet ? INF : 0;
  const d = new Uint16Array(width * height);
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? edge : (d[y * width + x] ?? 0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!mask[i]) continue;
      d[i] = Math.min(
        INF,
        at(x - 1, y) + 3,
        at(x, y - 1) + 3,
        at(x - 1, y - 1) + 4,
        at(x + 1, y - 1) + 4,
      );
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (!mask[i]) continue;
      d[i] = Math.min(
        d[i] ?? INF,
        at(x + 1, y) + 3,
        at(x, y + 1) + 3,
        at(x + 1, y + 1) + 4,
        at(x - 1, y + 1) + 4,
      );
    }
  }
  return d;
}

/** Stroke thickness in px for a centre-line distance value. */
const thicknessOf = (d: number) => (2 * d) / UNIT - 1;
/** Smallest centre-line distance of a stroke `t` px thick. */
const distFor = (t: number) => Math.ceil((UNIT * (t + 1)) / 2);

/**
 * Minimum wall thickness estimated from the stroke widths along stroke centre lines: an Otsu
 * split of the (log) width histogram into thin and thick strokes, then the geometric mean of
 * the two groups. With a single group,
 * thick strokes (≥ 3 px) are all walls and thin ones none.
 */
export function estimateWallThickness(
  dist: Uint16Array,
  width: number,
  height: number,
): number | null {
  const MAX_T = 256;
  const hist = new Float64Array(MAX_T + 1);
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = dist[y * width + x] ?? 0;
      if (v === 0) continue;
      let ridge = true;
      for (let dy = -1; dy <= 1 && ridge; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if ((dist[ny * width + nx] ?? 0) > v) {
            ridge = false;
            break;
          }
        }
      }
      if (!ridge) continue;
      const t = Math.min(MAX_T, Math.max(1, Math.round(thicknessOf(v))));
      hist[t] = (hist[t] ?? 0) + 1;
      count++;
    }
  }
  if (count === 0) return null;
  const split = otsuSplit(hist, (i) => Math.log(Math.max(1, i)));
  const mean = (from: number, to: number) => {
    let w = 0;
    let s = 0;
    for (let i = from; i <= to; i++) {
      w += hist[i] ?? 0;
      s += (hist[i] ?? 0) * Math.log(Math.max(1, i));
    }
    return { w, m: w > 0 ? Math.exp(s / w) : 0 };
  };
  const thin = mean(0, split);
  const thick = mean(split + 1, MAX_T);
  if (thin.w > 0 && thick.w >= count * 0.02 && thick.m >= thin.m * MIN_THICK_RATIO) {
    // Halfway (geometrically) between the groups: tolerant to thinner inner walls.
    return Math.max(Math.ceil(Math.sqrt(thin.m * thick.m)), Math.ceil(thin.m * MIN_THICK_RATIO), 2);
  }
  // One group only: either a plan of thick walls or one without any.
  const all = mean(0, MAX_T);
  return all.m >= 3 ? Math.max(2, Math.floor(all.m * 0.6)) : Math.max(3, Math.ceil(all.m * 3));
}

/** Ink mask, distance transform and the automatic wall thickness of a luminance raster. */
export function prepareInk(lum: Uint8Array, width: number, height: number): InkImage {
  const threshold = Math.min(MAX_INK_LUMINANCE, Math.max(MIN_INK_LUMINANCE, otsuThreshold(lum)));
  const ink = new Uint8Array(width * height);
  for (let i = 0; i < ink.length; i++) ink[i] = (lum[i] ?? 255) <= threshold ? 1 : 0;
  const dist = distanceTransform(ink, width, height);
  return { width, height, ink, dist, autoThickness: estimateWallThickness(dist, width, height) };
}

/**
 * Wall mask: ink strokes at least `minThickness` px thick, without compact (point-like)
 * shapes such as dots, symbols or bold letters.
 */
export function detectWalls(image: InkImage, minThickness: number): Uint8Array {
  const { width, height, ink, dist } = image;
  const n = width * height;
  // Opening: centre parts of thick enough strokes, grown back over the ink they came from.
  const coreDist = distFor(Math.max(1, minThickness));
  const notCore = new Uint8Array(n);
  let anyCore = false;
  for (let i = 0; i < n; i++) {
    if ((dist[i] ?? 0) >= coreDist) anyCore = true;
    else notCore[i] = 1;
  }
  const mask = new Uint8Array(n);
  if (!anyCore) return mask;
  const toCore = distanceTransform(notCore, width, height, true);
  const grow = coreDist + UNIT;
  for (let i = 0; i < n; i++) if (ink[i] && (toCore[i] ?? 0) <= grow) mask[i] = 1;
  removeCompact(mask, dist, width, height, minThickness);
  return mask;
}

interface Component {
  members: number[];
  /** Bounding box diagonal in px. */
  extent: number;
  /** Highest value of `dist` over the component (0 without `dist`). */
  maxDist: number;
}

/** Call `fn` for every 8-connected component of the mask. */
function forEachComponent(
  mask: Uint8Array,
  width: number,
  height: number,
  dist: Uint16Array | null,
  fn: (c: Component) => void,
) {
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const members: number[] = [];
    stack.push(start);
    seen[start] = 1;
    let x0 = width;
    let y0 = height;
    let x1 = 0;
    let y1 = 0;
    let maxDist = 0;
    while (stack.length > 0) {
      const i = stack.pop() as number;
      members.push(i);
      if (dist && (dist[i] ?? 0) > maxDist) maxDist = dist[i] ?? 0;
      const x = i % width;
      const y = (i - x) / width;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const j = ny * width + nx;
          if (mask[j] && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
    }
    fn({ members, extent: Math.hypot(x1 - x0 + 1, y1 - y0 + 1), maxDist });
  }
}

/** Remove 8-connected components of the mask that are too short or not elongated. */
function removeCompact(
  mask: Uint8Array,
  dist: Uint16Array,
  width: number,
  height: number,
  minThickness: number,
) {
  const minLength = MIN_LENGTH_FACTOR * Math.max(1, minThickness);
  forEachComponent(mask, width, height, dist, ({ members, extent, maxDist }) => {
    const elongation = (extent * extent) / members.length;
    const ownLength = MIN_OWN_LENGTH_FACTOR * thicknessOf(maxDist);
    if (extent < Math.max(minLength, ownLength) || elongation < MIN_ELONGATION) {
      for (const i of members) mask[i] = 0;
    }
  });
}

/** Remove components of the mask shorter than `minLength` px (marks, ticks, symbols). */
export function removeShort(mask: Uint8Array, width: number, height: number, minLength: number) {
  forEachComponent(mask, width, height, null, ({ members, extent }) => {
    if (extent < minLength) for (const i of members) mask[i] = 0;
  });
}

/** How often a drawing uses one line width. */
export interface LineWeight {
  /** Line width in px. */
  width: number;
  count: number;
}

/**
 * Minimum line width of walls in a vector drawing whose walls are drawn with a heavier pen:
 * Otsu split of the (log) widths weighted by use into thin and heavy lines, then the
 * geometric mean of the two groups. Null when there is no clearly heavier group.
 */
export function wallLineWeight(weights: readonly LineWeight[]): number | null {
  const used = weights.filter((w) => w.width > 0 && w.count > 0);
  const total = used.reduce((s, w) => s + w.count, 0);
  if (total === 0) return null;
  const logs = used.map((w) => ({ v: Math.log(w.width), n: w.count })).sort((a, b) => a.v - b.v);
  let best: { split: number; between: number } | null = null;
  for (let k = 1; k < logs.length; k++) {
    const lo = logs.slice(0, k);
    const hi = logs.slice(k);
    const w0 = lo.reduce((s, x) => s + x.n, 0);
    const w1 = hi.reduce((s, x) => s + x.n, 0);
    const m0 = lo.reduce((s, x) => s + x.v * x.n, 0) / w0;
    const m1 = hi.reduce((s, x) => s + x.v * x.n, 0) / w1;
    const between = w0 * w1 * (m1 - m0) ** 2;
    if (!best || between > best.between) best = { split: k, between };
  }
  if (!best) return null;
  const mean = (xs: typeof logs) =>
    Math.exp(xs.reduce((s, x) => s + x.v * x.n, 0) / xs.reduce((s, x) => s + x.n, 0));
  const thin = mean(logs.slice(0, best.split));
  const heavy = mean(logs.slice(best.split));
  const heavyCount = logs.slice(best.split).reduce((s, x) => s + x.n, 0);
  if (heavy < thin * MIN_THICK_RATIO || heavyCount < total * 0.01) return null;
  return Math.sqrt(thin * heavy);
}

/**
 * Share (0–1) of each grid cell covered by the mask. The mask covers the plan at `scale`
 * sample px per plan px; cells are `cell` plan px. A cell smaller than a sample takes the
 * sample under its centre.
 */
export function maskCoverage(
  mask: Uint8Array,
  width: number,
  height: number,
  scale: number,
  cols: number,
  rows: number,
  cell: number,
): Float32Array {
  const hits = new Float32Array(cols * rows);
  const totals = new Float32Array(cols * rows);
  const step = scale * cell;
  for (let y = 0; y < height; y++) {
    const r = Math.floor((y + 0.5) / step);
    if (r >= rows) break;
    for (let x = 0; x < width; x++) {
      const c = Math.floor((x + 0.5) / step);
      if (c >= cols) break;
      const i = r * cols + c;
      totals[i] = (totals[i] ?? 0) + 1;
      if (mask[y * width + x]) hits[i] = (hits[i] ?? 0) + 1;
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const total = totals[i] ?? 0;
      if (total > 0) {
        hits[i] = (hits[i] ?? 0) / total;
      } else {
        const x = Math.min(width - 1, Math.floor((c + 0.5) * step));
        const y = Math.min(height - 1, Math.floor((r + 0.5) * step));
        hits[i] = mask[y * width + x] ?? 0;
      }
    }
  }
  return hits;
}
