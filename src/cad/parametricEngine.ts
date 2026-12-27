import {
  AttractorMode,
  NestedSheet,
  NestedSheetItem,
  Point2D,
  resolveWavePointStyle,
  SlatSegment,
  WallModelData,
  WallParams,
  WaveSource,
  WaveStyleId,
} from './types';

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

const TWO_PI = 2.0 * Math.PI;

/**
 * Evaluates the base AlphaCAM VBA parametric wave surface formula at normalized
 * panel coordinates (xNorm, yNorm) where [0..1] spans the panel width & height.
 */
export function evaluateBaseWaveStyleAt(
  style: WaveStyleId,
  xNorm: number,
  yNorm: number,
  waveDensity = 1.0
): number {
  // Scale coordinates around panel center (0.5, 0.5) so density tightens/widens waves symmetrically
  const d = Math.max(0.25, Math.min(4.0, Number.isFinite(waveDensity) ? waveDensity : 1.0));
  const sx = (xNorm - 0.5) * d + 0.5;
  const sy = (yNorm - 0.5) * d + 0.5;

  switch (style) {
    case 'blank':
      // Clean flat datum — relief comes solely from user-placed wave points
      return 0;
    case 'organic_diagonal': {
      // AlphaCAM Style 1: Organic Diagonal Ridges
      const u = sx * 1.15 - sy * 0.55;
      const v = sx * 0.45 + sy * 0.95;
      return (
        Math.sin(TWO_PI * (1.6 * u + 0.25 * Math.sin(TWO_PI * v))) +
        0.55 * Math.sin(TWO_PI * (2.8 * u - 1.1 * v + 0.35)) +
        0.35 *
          Math.cos(
            TWO_PI *
              (0.9 * sx + 1.7 * sy + 0.2 * Math.sin(Math.PI * sx))
          )
      );
    }
    case 'concentric_ripple': {
      // AlphaCAM Style 2: Concentric Ripple (stays active when custom wave points are layered on top;
      // use Base Pattern Weight = 0% for custom centers only)
      const dist = Math.hypot((sx - 0.5) * 1.8, sy - 0.5);
      return (
        Math.cos(TWO_PI * (2.4 * dist)) * Math.exp(-0.55 * dist) +
        0.35 * Math.sin(TWO_PI * (1.2 * sx + 0.8 * sy))
      );
    }
    case 'vertical_twist': {
      // AlphaCAM Style 3: Vertical Twist Ribbon
      const twist = Math.sin(TWO_PI * (1.4 * sx));
      const phaseShift = 0.65 * Math.sin(Math.PI * sy) * twist;
      return (
        Math.sin(TWO_PI * (2.0 * sx + phaseShift)) +
        0.4 * Math.cos(Math.PI * (2.0 * sy - 1.0))
      );
    }
    case 'dune_swell':
    default: {
      // AlphaCAM Style 4: Dune Swell (Flowing Sand)
      const u = sx * 1.4 + 0.35 * Math.sin(TWO_PI * sy);
      const v = sy * 1.1 - 0.25 * Math.cos(TWO_PI * sx);
      return (
        Math.sin(TWO_PI * (1.3 * u)) +
        0.65 * Math.sin(TWO_PI * (0.9 * v + 0.5 * u))
      );
    }
  }
}

export interface WaveEvalOptions {
  waveStyle?: WaveStyleId;
  baseWaveStrength?: number;
  waveDensity?: number;
  attractorMode?: AttractorMode;
  wallW?: number;
  wallH?: number;
  ridgeSharpness?: number;
}

/**
 * Evaluates the combined parametric wave surface (base AlphaCAM style + custom center points)
 * at (xMm, yMm) relative to the center of the panel (0, 0) where +Y is up.
 */
export function evaluateWaveFieldAt(
  xMm: number,
  yMm: number,
  wavePoints: WaveSource[],
  ridgeSharpnessOrOptions: number | WaveEvalOptions = 0
): number {
  const opts: WaveEvalOptions =
    typeof ridgeSharpnessOrOptions === 'number'
      ? { ridgeSharpness: ridgeSharpnessOrOptions, baseWaveStrength: 0, attractorMode: 'ripple' }
      : ridgeSharpnessOrOptions;

  const waveStyle: WaveStyleId = opts.waveStyle ?? 'concentric_ripple';
  const baseWaveStrength = Math.max(
    0,
    Math.min(2, Number.isFinite(opts.baseWaveStrength) ? opts.baseWaveStrength! : 1)
  );
  const waveDensity = Math.max(
    0.25,
    Math.min(4.0, Number.isFinite(opts.waveDensity) ? opts.waveDensity! : 1.0)
  );
  const attractorMode: AttractorMode = opts.attractorMode ?? 'ripple';
  const wallW = Math.max(1, opts.wallW ?? 5000);
  const wallH = Math.max(1, opts.wallH ?? 2400);
  const sharp = Math.max(0, Math.min(1, opts.ridgeSharpness ?? 0));

  let total = 0;

  if (baseWaveStrength > 1e-6) {
    const xNorm = (xMm + wallW * 0.5) / wallW;
    const yNorm = (yMm + wallH * 0.5) / wallH;
    total +=
      baseWaveStrength *
      evaluateBaseWaveStyleAt(waveStyle, xNorm, yNorm, waveDensity);
  }

  for (let i = 0; i < wavePoints.length; i++) {
    const wp = wavePoints[i];
    if (wp.intensity === 0) continue;
    const dx = xMm - wp.x;
    const dy = yMm - wp.y;
    const dist = Math.hypot(dx, dy);
    const falloff = Math.max(120, wp.falloff);
    const wavelength = Math.max(80, wp.wavelength);
    const angRad = ((wp.angleDeg ?? 0) * Math.PI) / 180.0;
    const pointStyle = resolveWavePointStyle(wp, attractorMode);

    switch (pointStyle) {
      case 'gauss': {
        // Exact AlphaCAM VBA Gaussian focal peak/valley sculpting
        const sigma = falloff * 0.55;
        const gauss = Math.exp(-(dist * dist) / (2.0 * sigma * sigma));
        total += wp.intensity * 1.35 * gauss;
        break;
      }
      case 'vortex': {
        // Two-arm swirling nautilus spiral with smooth center fade (CNC-safe)
        const angle = Math.atan2(dy, dx);
        const centerFade =
          1.0 - Math.exp(-Math.pow(dist / Math.max(80, wavelength * 0.32), 2));
        const env = Math.exp(-dist / falloff) * centerFade;
        const theta =
          (TWO_PI * dist) / wavelength + 2.0 * angle + wp.phase * TWO_PI;
        total += wp.intensity * Math.cos(theta) * env;
        break;
      }
      case 'linear': {
        // Localized directional parallel wave band oriented by angleDeg
        const proj = dx * Math.cos(angRad) + dy * Math.sin(angRad);
        const sigma = falloff * 0.55;
        const env = Math.exp(-(dist * dist) / (2.0 * sigma * sigma));
        const theta = (TWO_PI * proj) / wavelength + wp.phase * TWO_PI;
        total += wp.intensity * Math.cos(theta) * env;
        break;
      }
      case 'crater': {
        // Raised circular rim around a recessed basin (negative intensity inverts)
        const r0 = Math.max(120, wavelength * 0.7);
        const rimW = Math.max(80, falloff * 0.22);
        const rim = Math.exp(-Math.pow((dist - r0) / rimW, 2));
        const basin =
          -0.75 * Math.exp(-Math.pow(dist / Math.max(80, r0 * 0.58), 2));
        total += wp.intensity * 1.35 * (rim + basin);
        break;
      }
      case 'flutes': {
        // Six-lobe radial sculpted rosette with smooth center fade
        const angle = Math.atan2(dy, dx) - angRad;
        const centerFade =
          1.0 - Math.exp(-Math.pow(dist / Math.max(90, falloff * 0.16), 2));
        const env = Math.exp(-dist / falloff) * centerFade;
        const lobes = Math.cos(6.0 * angle + wp.phase * TWO_PI);
        total += wp.intensity * 1.15 * lobes * env;
        break;
      }
      case 'dune': {
        // Localized flowing wind-swept sand dunes with sinusoidal cross-drift
        const ca = Math.cos(angRad);
        const sa = Math.sin(angRad);
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        const crossWl = Math.max(200, wavelength * 1.45);
        const u = lx / wavelength + 0.35 * Math.sin((TWO_PI * ly) / crossWl);
        const v =
          ly / Math.max(200, wavelength * 1.25) -
          0.25 * Math.cos((TWO_PI * lx) / crossWl);
        const ph = wp.phase * TWO_PI;
        const duneWave =
          Math.sin(TWO_PI * u + ph) +
          0.55 * Math.sin(TWO_PI * (0.65 * v + 0.45 * u) + ph);
        const sigma = falloff * 0.6;
        const env = Math.exp(-(dist * dist) / (2.0 * sigma * sigma));
        total += wp.intensity * 0.72 * duneWave * env;
        break;
      }
      case 'ripple':
      default: {
        // Decaying concentric ripple rings with optional ridge pinching
        const env = Math.exp(-dist / falloff);
        const theta = (TWO_PI * dist) / wavelength + wp.phase * TWO_PI;
        const smooth = Math.cos(theta);
        let wave = smooth;
        if (sharp > 0) {
          const s = Math.sin(theta * 0.5);
          // Pinched crest at theta = 0, smooth broad valley at theta = pi (CNC-safe softening)
          const pinch = 1.0 - 2.0 * Math.pow(Math.sqrt(s * s + 0.0012), 0.72);
          wave = smooth * (1.0 - sharp) + pinch * sharp;
        }
        total += wp.intensity * wave * env;
        break;
      }
    }
  }

  return total;
}

/**
 * Returns ordered (y_local, z_back) vertices along a slat segment's back edge
 * including undercut beveled French cleat receiver notches.
 * For each notch anchored at floor-side Y = yb:
 *   (yb, 0) -> (yb, cleatDepth) -> (yb + cleatX, cleatDepth) -> (yb + cleatX - cleatBevel, 0)
 * where cleatBevel = cleatDepth / tan(cleatAngle), creating a gravity-locking hook
 * on the ceiling-side (+Y) edge that seats over the wall-mounted cleat beam.
 */
export function getBackEdgePoints(
  segLen: number,
  cleatYs: number[],
  cleatDepth: number,
  cleatX: number,
  cleatBevel: number
): Point2D[] {
  const pts: Point2D[] = [[0.0, 0.0]];
  const safeBevel = Math.max(0.0, Math.min(cleatBevel, Math.max(0.0, cleatX - 2.0)));
  for (const yb of cleatYs) {
    const yHi = yb + cleatX;
    const yBevelBot = yHi - safeBevel;
    if (yb > 10.0 && yHi < segLen - 10.0) {
      pts.push([yb, 0.0]);
      pts.push([yb, cleatDepth]);
      pts.push([yHi, cleatDepth]);
      pts.push([yBevelBot, 0.0]);
    }
  }
  pts.push([segLen, 0.0]);
  return pts;
}

function linspace(start: number, end: number, count: number): Float64Array {
  const arr = new Float64Array(count);
  if (count <= 1) {
    arr[0] = start;
    return arr;
  }
  const step = (end - start) / (count - 1);
  for (let i = 0; i < count; i++) {
    arr[i] = i === count - 1 ? end : start + i * step;
  }
  return arr;
}

function padSlatNum(n: number, totalSlats: number): string {
  const digits = Math.max(1, String(Math.max(1, totalSlats)).length);
  return String(n).padStart(digits, '0');
}

function computeSegmentAreaAndPerimeter(
  yLocal: Float64Array,
  z: Float64Array,
  backPts: Point2D[]
): { areaMm2: number; perimeterMm: number } {
  let frontArea = 0;
  let frontPerim = 0;
  for (let i = 0; i < yLocal.length - 1; i++) {
    const dy = yLocal[i + 1] - yLocal[i];
    const dz = z[i + 1] - z[i];
    frontArea += 0.5 * (z[i] + z[i + 1]) * dy;
    frontPerim += Math.hypot(dy, dz);
  }

  let backCutArea = 0;
  let backPerim = 0;
  for (let i = 0; i < backPts.length - 1; i++) {
    const [y0, z0] = backPts[i];
    const [y1, z1] = backPts[i + 1];
    const dy = y1 - y0;
    const dz = z1 - z0;
    backCutArea += 0.5 * (z0 + z1) * dy;
    backPerim += Math.hypot(dy, dz);
  }

  const endCapStart = Math.abs(z[0] - backPts[0][1]);
  const endCapEnd = Math.abs(z[z.length - 1] - backPts[backPts.length - 1][1]);

  return {
    areaMm2: Math.max(0, frontArea - backCutArea),
    perimeterMm: frontPerim + backPerim + endCapStart + endCapEnd,
  };
}

/**
 * Computes the minimum flat-back Y required for a downward-facing slat placed at `currX0`
 * to maintain >= `partGap` Euclidean clearance above `prevTop` (placed at `prevX0`).
 */
function evalMaxPairReqBackY(
  prevX0: number,
  prevTop: Float64Array,
  currX0: number,
  seg: SlatSegment,
  useRev: boolean,
  partGap: number,
  minAllowedBackY: number
): number {
  const yLocal = seg.yLocal;
  const z = seg.z;
  const n = z.length;
  const segLen = yLocal[n - 1];
  const stepX = n > 1 ? segLen / (n - 1) : 1;
  const ovStart = Math.max(prevX0, currX0 - partGap);
  const ovEnd = Math.min(prevX0 + segLen, currX0 + segLen + partGap);
  if (ovEnd <= ovStart) {
    return minAllowedBackY;
  }

  let maxReq = minAllowedBackY;
  // Also guarantee `curr`'s flat-back ceiling stays at or above any uncovered portion of `prev`,
  // so the next slat placed at `reqBack + partGap` always clears `prev` by >= partGap.
  for (let j = 0; j < n; j++) {
    const px = prevX0 + yLocal[j];
    if (px < currX0 - 1e-6 || px > currX0 + segLen + 1e-6) {
      if (prevTop[j] > maxReq) maxReq = prevTop[j];
    }
  }

  const gapSq = partGap * partGap;
  for (let k = 0; k < n; k++) {
    const wx = currX0 + yLocal[k];
    const lxMin = Math.max(0, wx - partGap - prevX0);
    const lxMax = Math.min(segLen, wx + partGap - prevX0);
    if (lxMax < 0 || lxMin > segLen) continue;
    const zv = useRev ? z[n - 1 - k] : z[k];
    const iStart = Math.max(0, Math.floor(lxMin / stepX));
    const iEnd = Math.min(n - 1, Math.ceil(lxMax / stepX));
    for (let j = iStart; j <= iEnd; j++) {
      const dx = wx - (prevX0 + yLocal[j]);
      const dxSq = dx * dx;
      if (dxSq > gapSq + 1e-6) continue;
      const reqVert = dxSq < gapSq ? Math.sqrt(Math.max(0, gapSq - dxSq)) : 0;
      const req = prevTop[j] + zv + reqVert;
      if (req > maxReq) maxReq = req;
    }
  }
  return maxReq;
}

/**
 * Exact port of pack_segments_into_sheets() using alternating wave-to-wave interlocking nesting,
 * extended with 180° end-for-end rotation and horizontal X-shift phase matching when sheet slack exists.
 */
export function packSegmentsIntoSheets(
  segments: SlatSegment[],
  sheetL: number,
  sheetW: number,
  margin: number,
  partGap: number
): { sheets: NestedSheet[]; hasOversizedWarning: boolean } {
  const sheets: NestedSheet[] = [];
  const remaining = [...segments];
  const usableXMin = margin;
  const usableXMax = sheetL - margin;
  const usableY0 = margin;
  const usableY1 = sheetW - margin;
  const usableSpanY = usableY1 - usableY0;
  const sheetArea = Math.max(1, sheetL * sheetW);
  let hasOversizedWarning = false;

  while (remaining.length > 0) {
    const sheetItems: NestedSheetItem[] = [];
    let prevTopProfile: Float64Array | null = null;
    let prevX0 = usableXMin;
    let prevUp = true;

    let idx = 0;
    while (idx < remaining.length) {
      const seg = remaining[idx];
      const z = seg.z;
      const maxZ = seg.maxZ;
      const segLen = seg.yLocal[seg.yLocal.length - 1];
      const maxX0 = Math.max(usableXMin, usableXMax - segLen);
      const slack = maxX0 - usableXMin;
      const defaultX0 = slack > 0.5 ? usableXMin : Math.max(margin, (sheetL - segLen) / 2.0);

      if (prevTopProfile === null) {
        const oy = usableY0;
        const topProf = new Float64Array(z.length);
        let maxTop = -Infinity;
        for (let k = 0; k < z.length; k++) {
          const val = oy + z[k];
          topProf[k] = val;
          if (val > maxTop) maxTop = val;
        }
        if (maxTop <= usableY1 || maxZ > usableSpanY) {
          const oversized = maxTop > usableY1;
          if (oversized) hasOversizedWarning = true;
          prevX0 = defaultX0;
          sheetItems.push({ seg, ox: prevX0, oy, flipWavyUp: true, oversized });
          prevTopProfile = topProf;
          prevUp = true;
          remaining.splice(idx, 1);
          if (oversized) break;
          continue;
        }
        idx += 1;
      } else {
        if (prevUp) {
          const n = z.length;
          const minAllowedBackY = usableY0 + maxZ;
          let bestReqBack = Infinity;
          let bestX0 = defaultX0;
          let bestPrevX0 = prevX0;
          let bestRot180 = false;

          if (slack <= 0.5) {
            let maxSumFwd = -Infinity;
            let maxSumRev = -Infinity;
            for (let k = 0; k < n; k++) {
              const sumFwd = prevTopProfile[k] + z[k];
              const sumRev = prevTopProfile[k] + z[n - 1 - k];
              if (sumFwd > maxSumFwd) maxSumFwd = sumFwd;
              if (sumRev > maxSumRev) maxSumRev = sumRev;
            }
            bestRot180 = maxSumRev < maxSumFwd - 1e-6;
            bestReqBack = Math.max(
              minAllowedBackY,
              (bestRot180 ? maxSumRev : maxSumFwd) + partGap
            );
            bestX0 = defaultX0;
            bestPrevX0 = prevX0;
          } else {
            // Test both orientations across overlapping horizontal shifts (keep pair in same column;
            // side-by-side multi-column layouts are handled collision-free by fillRightPocket)
            const maxShift = Math.min(slack, segLen * 0.5);
            const steps = Math.min(25, Math.max(5, Math.round(maxShift / 25) + 1));
            for (const useRot180 of [false, true]) {
              // Anchor prev at left margin, slide current right
              for (let sIdx = 0; sIdx < steps; sIdx++) {
                const currX0 = usableXMin + (sIdx / (steps - 1)) * maxShift;
                const rb = evalMaxPairReqBackY(
                  usableXMin,
                  prevTopProfile,
                  currX0,
                  seg,
                  useRot180,
                  partGap,
                  minAllowedBackY
                );
                if (rb < bestReqBack - 1e-4) {
                  bestReqBack = rb;
                  bestX0 = currX0;
                  bestPrevX0 = usableXMin;
                  bestRot180 = useRot180;
                }
              }
              // Anchor current at left margin, slide prev right (safe: below prev is flat/margin)
              for (let sIdx = 1; sIdx < steps; sIdx++) {
                const candPrevX0 = usableXMin + (sIdx / (steps - 1)) * maxShift;
                const rb = evalMaxPairReqBackY(
                  candPrevX0,
                  prevTopProfile,
                  usableXMin,
                  seg,
                  useRot180,
                  partGap,
                  minAllowedBackY
                );
                if (rb < bestReqBack - 1e-4) {
                  bestReqBack = rb;
                  bestX0 = usableXMin;
                  bestPrevX0 = candPrevX0;
                  bestRot180 = useRot180;
                }
              }
            }
          }

          if (bestReqBack <= usableY1) {
            // Apply any horizontal shift to the first slat of this pair
            if (sheetItems.length > 0 && bestPrevX0 !== prevX0) {
              sheetItems[sheetItems.length - 1].ox = bestPrevX0;
            }
            if (bestRot180) {
              sheetItems.push({
                seg,
                ox: bestX0 + segLen,
                oy: bestReqBack,
                flipWavyUp: true,
                rotationDeg: 180,
              });
            } else {
              sheetItems.push({
                seg,
                ox: bestX0,
                oy: bestReqBack - maxZ,
                flipWavyUp: false,
              });
            }
            const flatProf = new Float64Array(n);
            flatProf.fill(bestReqBack);
            prevTopProfile = flatProf;
            prevX0 = bestX0;
            prevUp = false;
            remaining.splice(idx, 1);
            continue;
          }
          idx += 1;
        } else {
          let maxPrev = -Infinity;
          for (let k = 0; k < prevTopProfile.length; k++) {
            if (prevTopProfile[k] > maxPrev) maxPrev = prevTopProfile[k];
          }
          const oy = maxPrev + partGap;
          const topProf = new Float64Array(z.length);
          let maxTop = -Infinity;
          for (let k = 0; k < z.length; k++) {
            const val = oy + z[k];
            topProf[k] = val;
            if (val > maxTop) maxTop = val;
          }
          if (maxTop <= usableY1) {
            prevX0 = defaultX0;
            sheetItems.push({ seg, ox: prevX0, oy, flipWavyUp: true });
            prevTopProfile = topProf;
            prevUp = true;
            remaining.splice(idx, 1);
            continue;
          }
          idx += 1;
        }
      }
    }

    if (sheetItems.length === 0 && remaining.length > 0) {
      const seg = remaining.shift()!;
      const segLen = seg.yLocal[seg.yLocal.length - 1];
      const usableX0 = Math.max(margin, (sheetL - segLen) / 2.0);
      hasOversizedWarning = true;
      sheetItems.push({ seg, ox: usableX0, oy: usableY0, flipWavyUp: true, oversized: true });
    }

    let usedAreaMm2 = 0;
    for (const item of sheetItems) {
      usedAreaMm2 += item.seg.areaMm2;
    }

    sheets.push({
      sheetIndex: sheets.length,
      items: sheetItems,
      usedAreaMm2,
      utilizationPct: Math.min(100, (usedAreaMm2 / sheetArea) * 100),
    });
  }

  return { sheets, hasOversizedWarning };
}

function mapHorizontalItemToVertical(item: NestedSheetItem): NestedSheetItem {
  const maxZ = item.seg.maxZ;
  const rotH = item.rotationDeg ?? 0;
  if (Math.abs(rotH - 180) < 0.01) {
    return {
      seg: item.seg,
      ox: item.oy - maxZ,
      oy: item.ox,
      flipWavyUp: false,
      rotationDeg: 270,
    };
  }
  return {
    seg: item.seg,
    ox: item.oy + maxZ,
    oy: item.ox,
    flipWavyUp: !item.flipWavyUp,
    rotationDeg: 90,
  };
}

function packHorizontalIntoRect(
  candidates: SlatSegment[],
  rectX0: number,
  rectX1: number,
  rectY0: number,
  rectY1: number,
  partGap: number,
  allowWideShift: boolean
): {
  items: NestedSheetItem[];
  leftover: SlatSegment[];
  maxUsedX: number;
  maxUsedY: number;
} {
  const items: NestedSheetItem[] = [];
  const leftover = [...candidates];
  const usableSpanX = rectX1 - rectX0;
  const usableSpanY = rectY1 - rectY0;
  if (usableSpanX <= 0 || usableSpanY <= 0) {
    return { items, leftover, maxUsedX: rectX0, maxUsedY: rectY0 };
  }

  let prevTopProfile: Float64Array | null = null;
  let prevX0 = rectX0;
  let prevUp = true;
  let maxUsedX = rectX0;
  let maxUsedY = rectY0;

  let idx = 0;
  while (idx < leftover.length) {
    const seg = leftover[idx];
    const z = seg.z;
    const maxZ = seg.maxZ;
    const segLen = seg.yLocal[seg.yLocal.length - 1];
    if (segLen > usableSpanX + 0.01) {
      idx += 1;
      continue;
    }
    const maxX0 = Math.max(rectX0, rectX1 - segLen);
    const slack = maxX0 - rectX0;
    const defaultX0 = rectX0;

    if (prevTopProfile === null) {
      const oy = rectY0;
      const topProf = new Float64Array(z.length);
      let maxTop = -Infinity;
      for (let k = 0; k < z.length; k++) {
        const val = oy + z[k];
        topProf[k] = val;
        if (val > maxTop) maxTop = val;
      }
      if (maxTop <= rectY1) {
        prevX0 = defaultX0;
        items.push({ seg, ox: prevX0, oy, flipWavyUp: true });
        prevTopProfile = topProf;
        prevUp = true;
        maxUsedX = Math.max(maxUsedX, prevX0 + segLen);
        maxUsedY = Math.max(maxUsedY, maxTop);
        leftover.splice(idx, 1);
        continue;
      }
      idx += 1;
    } else if (prevUp) {
      const n = z.length;
      const minAllowedBackY = rectY0 + maxZ;
      let bestReqBack = Infinity;
      let bestX0 = defaultX0;
      let bestPrevX0 = prevX0;
      let bestRot180 = false;

      if (!allowWideShift || slack <= 0.5) {
        let maxSumFwd = -Infinity;
        let maxSumRev = -Infinity;
        for (let k = 0; k < n; k++) {
          const sumFwd = prevTopProfile[k] + z[k];
          const sumRev = prevTopProfile[k] + z[n - 1 - k];
          if (sumFwd > maxSumFwd) maxSumFwd = sumFwd;
          if (sumRev > maxSumRev) maxSumRev = sumRev;
        }
        bestRot180 = maxSumRev < maxSumFwd - 1e-6;
        bestReqBack = Math.max(
          minAllowedBackY,
          (bestRot180 ? maxSumRev : maxSumFwd) + partGap
        );
        bestX0 = defaultX0;
        bestPrevX0 = prevX0;
      } else {
        // Cap shift so paired slats always stay in the same column; side-by-side columns
        // are handled collision-free by fillRightPocket.
        const maxShift = Math.min(slack, segLen * 0.5);
        const steps = Math.min(25, Math.max(5, Math.round(maxShift / 25) + 1));
        for (const useRot180 of [false, true]) {
          for (let sIdx = 0; sIdx < steps; sIdx++) {
            const currX0 = rectX0 + (sIdx / (steps - 1)) * maxShift;
            const rb = evalMaxPairReqBackY(
              rectX0,
              prevTopProfile,
              currX0,
              seg,
              useRot180,
              partGap,
              minAllowedBackY
            );
            if (rb < bestReqBack - 1e-4) {
              bestReqBack = rb;
              bestX0 = currX0;
              bestPrevX0 = rectX0;
              bestRot180 = useRot180;
            }
          }
          for (let sIdx = 1; sIdx < steps; sIdx++) {
            const candPrevX0 = rectX0 + (sIdx / (steps - 1)) * maxShift;
            const rb = evalMaxPairReqBackY(
              candPrevX0,
              prevTopProfile,
              rectX0,
              seg,
              useRot180,
              partGap,
              minAllowedBackY
            );
            if (rb < bestReqBack - 1e-4) {
              bestReqBack = rb;
              bestX0 = rectX0;
              bestPrevX0 = candPrevX0;
              bestRot180 = useRot180;
            }
          }
        }
      }

      if (bestReqBack <= rectY1) {
        if (items.length > 0 && bestPrevX0 !== prevX0) {
          const last = items[items.length - 1];
          const prevSegLen = last.seg.yLocal[last.seg.yLocal.length - 1];
          last.ox = bestPrevX0;
          maxUsedX = Math.max(maxUsedX, bestPrevX0 + prevSegLen);
        }
        if (bestRot180) {
          items.push({
            seg,
            ox: bestX0 + segLen,
            oy: bestReqBack,
            flipWavyUp: true,
            rotationDeg: 180,
          });
        } else {
          items.push({
            seg,
            ox: bestX0,
            oy: bestReqBack - maxZ,
            flipWavyUp: false,
          });
        }
        const flatProf = new Float64Array(n);
        flatProf.fill(bestReqBack);
        prevTopProfile = flatProf;
        prevX0 = bestX0;
        prevUp = false;
        maxUsedX = Math.max(maxUsedX, bestX0 + segLen);
        maxUsedY = Math.max(maxUsedY, bestReqBack);
        leftover.splice(idx, 1);
        continue;
      }
      idx += 1;
    } else {
      let maxPrev = -Infinity;
      for (let k = 0; k < prevTopProfile.length; k++) {
        if (prevTopProfile[k] > maxPrev) maxPrev = prevTopProfile[k];
      }
      const oy = maxPrev + partGap;
      const topProf = new Float64Array(z.length);
      let maxTop = -Infinity;
      for (let k = 0; k < z.length; k++) {
        const val = oy + z[k];
        topProf[k] = val;
        if (val > maxTop) maxTop = val;
      }
      if (maxTop <= rectY1) {
        prevX0 = defaultX0;
        items.push({ seg, ox: prevX0, oy, flipWavyUp: true });
        prevTopProfile = topProf;
        prevUp = true;
        maxUsedX = Math.max(maxUsedX, prevX0 + segLen);
        maxUsedY = Math.max(maxUsedY, maxTop);
        leftover.splice(idx, 1);
        continue;
      }
      idx += 1;
    }
  }

  return { items, leftover, maxUsedX, maxUsedY };
}

function fillRightPocket(
  candidates: SlatSegment[],
  rectX0: number,
  rectX1: number,
  rectY0: number,
  rectY1: number,
  partGap: number,
  allowVertical: boolean
): { items: NestedSheetItem[]; leftover: SlatSegment[] } {
  if (candidates.length === 0 || rectX1 - rectX0 < 40 || rectY1 - rectY0 < 40) {
    return { items: [], leftover: candidates };
  }

  const hRes = packHorizontalIntoRect(
    candidates,
    rectX0,
    rectX1,
    rectY0,
    rectY1,
    partGap,
    false
  );
  let bestItems = hRes.items;
  let bestLeftover = hRes.leftover;
  let bestMaxX = hRes.maxUsedX;

  if (allowVertical) {
    // Pack vertically by swapping X<->Y and mapping placed items to 90° / 270°
    const vRaw = packHorizontalIntoRect(
      candidates,
      rectY0,
      rectY1,
      rectX0,
      rectX1,
      partGap,
      false
    );
    const vItems = vRaw.items.map(mapHorizontalItemToVertical);
    const vArea = vItems.reduce((sum, it) => sum + it.seg.areaMm2, 0);
    const hArea = bestItems.reduce((sum, it) => sum + it.seg.areaMm2, 0);
    if (
      vItems.length > bestItems.length ||
      (vItems.length === bestItems.length && vArea > hArea + 1)
    ) {
      bestItems = vItems;
      bestLeftover = vRaw.leftover;
      bestMaxX = vRaw.maxUsedY; // swapped: horizontal maxY corresponds to sheet maxX
    }
  }

  if (bestItems.length === 0) {
    return { items: [], leftover: candidates };
  }

  // Recurse into any remaining strip further to the right
  const nextX0 = bestMaxX + partGap;
  if (rectX1 - nextX0 >= 40 && bestLeftover.length > 0) {
    const rest = fillRightPocket(
      bestLeftover,
      nextX0,
      rectX1,
      rectY0,
      rectY1,
      partGap,
      allowVertical
    );
    return {
      items: [...bestItems, ...rest.items],
      leftover: rest.leftover,
    };
  }

  return { items: bestItems, leftover: bestLeftover };
}

/**
 * Exact two-zone sheet packer:
 * - Compares wide X-shift single-column horizontal packing vs strict left-aligned packing
 *   whose open right-hand pocket is filled recursively with horizontal columns (or vertical
 *   90°/270° columns when `allowVertical` is true).
 * - Preserves exact analytical Euclidean kerf clearance (`>= partGap`).
 */
export function packSegmentsTwoZone(
  segments: SlatSegment[],
  sheetL: number,
  sheetW: number,
  margin: number,
  partGap: number,
  allowVertical: boolean
): { sheets: NestedSheet[]; hasOversizedWarning: boolean } {
  const sheets: NestedSheet[] = [];
  let remaining = [...segments];
  const rectX0 = margin;
  const rectX1 = sheetL - margin;
  const rectY0 = margin;
  const rectY1 = sheetW - margin;
  const sheetArea = Math.max(1, sheetL * sheetW);
  let hasOversizedWarning = false;

  while (remaining.length > 0) {
    // Strategy A: allow X-shift phase matching for maximum Y compaction
    const stratAMain = packHorizontalIntoRect(
      remaining,
      rectX0,
      rectX1,
      rectY0,
      rectY1,
      partGap,
      true
    );
    const stratARight = fillRightPocket(
      stratAMain.leftover,
      stratAMain.maxUsedX + partGap,
      rectX1,
      rectY0,
      rectY1,
      partGap,
      allowVertical
    );
    const stratAItems = [...stratAMain.items, ...stratARight.items];
    const stratAArea = stratAItems.reduce((sum, it) => sum + it.seg.areaMm2, 0);

    let chosenItems = stratAItems;
    let chosenLeftover = stratARight.leftover;
    let chosenArea = stratAArea;

    // Strategy B: strict left-aligned primary column to keep the right pocket wide open
    const stratBMain = packHorizontalIntoRect(
      remaining,
      rectX0,
      rectX1,
      rectY0,
      rectY1,
      partGap,
      false
    );
    const stratBRight = fillRightPocket(
      stratBMain.leftover,
      stratBMain.maxUsedX + partGap,
      rectX1,
      rectY0,
      rectY1,
      partGap,
      allowVertical
    );
    const stratBItems = [...stratBMain.items, ...stratBRight.items];
    const stratBArea = stratBItems.reduce((sum, it) => sum + it.seg.areaMm2, 0);

    if (
      stratBItems.length > chosenItems.length ||
      (stratBItems.length === chosenItems.length && stratBArea > chosenArea + 1)
    ) {
      chosenItems = stratBItems;
      chosenLeftover = stratBRight.leftover;
      chosenArea = stratBArea;
    }

    if (allowVertical) {
      // Strategy C: vertical-first sheet in case pure vertical orientation fits more slats
      const stratCMainRaw = packHorizontalIntoRect(
        remaining,
        rectY0,
        rectY1,
        rectX0,
        rectX1,
        partGap,
        false
      );
      const stratCMainItems = stratCMainRaw.items.map(mapHorizontalItemToVertical);
      const stratCRight = fillRightPocket(
        stratCMainRaw.leftover,
        stratCMainRaw.maxUsedY + partGap,
        rectX1,
        rectY0,
        rectY1,
        partGap,
        true
      );
      const stratCItems = [...stratCMainItems, ...stratCRight.items];
      const stratCArea = stratCItems.reduce((sum, it) => sum + it.seg.areaMm2, 0);
      if (
        stratCItems.length > chosenItems.length ||
        (stratCItems.length === chosenItems.length && stratCArea > chosenArea + 1)
      ) {
        chosenItems = stratCItems;
        chosenLeftover = stratCRight.leftover;
        chosenArea = stratCArea;
      }
    }

    if (chosenItems.length === 0 && remaining.length > 0) {
      const seg = remaining.shift()!;
      const segLen = seg.yLocal[seg.yLocal.length - 1];
      const usableX0 = Math.max(margin, (sheetL - segLen) / 2.0);
      hasOversizedWarning = true;
      chosenItems = [{ seg, ox: usableX0, oy: rectY0, flipWavyUp: true, oversized: true }];
      chosenArea = seg.areaMm2;
      chosenLeftover = remaining;
    }

    remaining = chosenLeftover;

    sheets.push({
      sheetIndex: sheets.length,
      items: chosenItems,
      usedAreaMm2: chosenArea,
      utilizationPct: Math.min(100, (chosenArea / sheetArea) * 100),
    });
  }

  return { sheets, hasOversizedWarning };
}

/**
 * Shared local-to-sheet coordinate transform used by nesting, SVG preview, and R12 DXF export.
 * Local coordinates: x in [0..segLen], y in [0..maxZ] (flat back at y = 0, wavy front at y = z).
 */
export function transformNestedPoint(
  lx: number,
  ly: number,
  ox: number,
  oy: number,
  maxZ: number,
  flipWavyUp: boolean,
  rotationDeg = 0
): [number, number] {
  const fy = flipWavyUp ? ly : maxZ - ly;
  if (rotationDeg === 0) {
    return [ox + lx, oy + fy];
  }
  const rad = (rotationDeg * Math.PI) / 180.0;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  return [ox + lx * cosA - fy * sinA, oy + lx * sinA + fy * cosA];
}

interface SparseMaskRow {
  row: number;
  word: number;
  bits: number;
}

interface CandidateOrientation {
  angleDeg: number;
  flipWavyUp: boolean;
  cosA: number;
  sinA: number;
  minX: number;
  minY: number;
  bbW: number;
  bbH: number;
  testRows: SparseMaskRow[];
  writePadCells: number;
  writeWidth: number;
  writeHeight: number;
  writeCoords: Int16Array; // interleaved [dr, dc] pairs relative to tight bottom-left
}

function buildOrientationCandidate(
  seg: SlatSegment,
  segLen: number,
  zTable: Float32Array,
  angleDeg: number,
  flipWavyUp: boolean,
  cellSize: number,
  partGap: number,
  usableL: number,
  usableW: number
): CandidateOrientation | null {
  const rad = (angleDeg * Math.PI) / 180.0;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const maxZ = seg.maxZ;
  const nTable = zTable.length;
  const invSegLen = segLen > 1e-6 ? (nTable - 1) / segLen : 0;

  // Compute exact rotated AABB across all profile vertices
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const track = (lx: number, ly: number) => {
    const fy = flipWavyUp ? ly : maxZ - ly;
    const wx = lx * cosA - fy * sinA;
    const wy = lx * sinA + fy * cosA;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
  };
  track(0, 0);
  track(segLen, 0);
  const step = Math.max(1, Math.floor(seg.yLocal.length / 48));
  for (let i = 0; i < seg.yLocal.length; i += step) {
    track(seg.yLocal[i], seg.z[i]);
  }
  track(seg.yLocal[seg.yLocal.length - 1], seg.z[seg.z.length - 1]);

  const bbW = maxX - minX;
  const bbH = maxY - minY;
  if (bbW > usableL + 0.01 || bbH > usableW + 0.01) {
    return null;
  }

  const cellDiagHalf = cellSize * 0.70710678;
  const testPad = cellDiagHalf * 0.92;
  const writePad = partGap + cellDiagHalf * 1.05;
  const bbCols = Math.max(1, Math.ceil(bbW / cellSize));
  const bbRows = Math.max(1, Math.ceil(bbH / cellSize));
  const writePadCells = Math.ceil(writePad / cellSize);

  const zAt = (lx: number): number => {
    const u = Math.max(0, Math.min(nTable - 1, lx * invSegLen));
    const i0 = Math.floor(u);
    const i1 = Math.min(nTable - 1, i0 + 1);
    const frac = u - i0;
    return zTable[i0] * (1 - frac) + zTable[i1] * frac;
  };

  // Approximate distance from local (lx, ly) to the slat strip (checking neighboring z samples for steep slopes)
  const localDistToSlat = (lx: number, ly: number, maxDist: number): boolean => {
    if (lx < -maxDist || lx > segLen + maxDist) return false;
    if (ly < -maxDist || ly > maxZ + maxDist) return false;
    const dxOut = lx < 0 ? -lx : lx > segLen ? lx - segLen : 0;
    const clampedX = Math.max(0, Math.min(segLen, lx));
    const zHere = zAt(clampedX);
    if (dxOut === 0 && ly >= 0 && ly <= zHere) return true;
    const dyLow = ly < 0 ? -ly : 0;
    const dyHigh = ly > zHere ? ly - zHere : 0;
    const dy = dyLow > dyHigh ? dyLow : dyHigh;
    if (dxOut * dxOut + dy * dy <= maxDist * maxDist) return true;
    // Check slightly left/right on wavy edge so steep wave slopes stay strictly cleared
    if (ly > zHere - maxDist && ly <= maxZ + maxDist) {
      for (let s = -2; s <= 2; s++) {
        if (s === 0) continue;
        const nx = Math.max(0, Math.min(segLen, lx + s * (maxDist * 0.45)));
        const ddx = lx - nx;
        const nz = zAt(nx);
        const ddy = ly > nz ? ly - nz : ly < 0 ? -ly : 0;
        if (ddx * ddx + ddy * ddy <= maxDist * maxDist) return true;
      }
    }
    return false;
  };

  const wordMap = new Map<number, number>();
  const writeCoordsArr: number[] = [];
  const shiftX = -minX;
  const shiftY = -minY;

  for (let mr = -writePadCells; mr < bbRows + writePadCells; mr++) {
    const wy = (mr + 0.5) * cellSize - shiftY;
    for (let mc = -writePadCells; mc < bbCols + writePadCells; mc++) {
      const wx = (mc + 0.5) * cellSize - shiftX;
      const lx = wx * cosA + wy * sinA;
      const fy = -wx * sinA + wy * cosA;
      const ly = flipWavyUp ? fy : maxZ - fy;

      if (localDistToSlat(lx, ly, writePad)) {
        writeCoordsArr.push(mr, mc);
        if (
          mr >= 0 &&
          mr < bbRows &&
          mc >= 0 &&
          mc < bbCols &&
          localDistToSlat(lx, ly, testPad)
        ) {
          const wIdx = mc >>> 5;
          const key = (mr << 10) | wIdx;
          wordMap.set(key, (wordMap.get(key) ?? 0) | (1 << (mc & 31)));
        }
      }
    }
  }

  const testRows: SparseMaskRow[] = [];
  wordMap.forEach((bits, key) => {
    testRows.push({ row: key >>> 10, word: key & 1023, bits });
  });

  return {
    angleDeg,
    flipWavyUp,
    cosA,
    sinA,
    minX,
    minY,
    bbW,
    bbH,
    testRows,
    writePadCells,
    writeWidth: bbCols,
    writeHeight: bbRows,
    writeCoords: Int16Array.from(writeCoordsArr),
  };
}

/**
 * True-shape free-angle + vertical-flip nesting packer (no grain lock).
 * Uses a conservative Uint32 occupancy bitmap guaranteeing >= partGap clearance
 * between every pair of parts across arbitrary rotation angles.
 */
export function packSegmentsFreeAngle(
  segments: SlatSegment[],
  sheetL: number,
  sheetW: number,
  margin: number,
  partGap: number
): { sheets: NestedSheet[]; hasOversizedWarning: boolean } {
  const usableL = Math.max(10, sheetL - 2 * margin);
  const usableW = Math.max(10, sheetW - 2 * margin);
  const sheetArea = Math.max(1, sheetL * sheetW);
  const cellSize = Math.max(12, Math.ceil(Math.max(sheetL, sheetW) / 180));
  const occCols = Math.ceil(sheetL / cellSize);
  const occRows = Math.ceil(sheetW / cellSize);
  const occWords = Math.ceil(occCols / 32);

  // Build candidate angles including cardinal, tilted, and exact sheet diagonal
  const baseAngles = [0, 180, 90, 270, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75];
  const diagDeg = Math.round((Math.atan2(usableW, usableL) * 180) / Math.PI);
  if (baseAngles.every((a) => Math.abs(a - diagDeg) > 3)) {
    baseAngles.push(diagDeg, -diagDeg);
  }

  // Largest area first so smaller pieces backfill remaining pockets
  const sortedSegs = [...segments].sort((a, b) => b.areaMm2 - a.areaMm2);

  const openSheets: { occ: Uint32Array; items: NestedSheetItem[]; maxRowUsed: number }[] = [];
  let hasOversizedWarning = false;

  const canPlaceAt = (occ: Uint32Array, cand: CandidateOrientation, baseRow: number, baseCol: number): boolean => {
    const wordShift = baseCol >>> 5;
    const bitShift = baseCol & 31;
    const rows = cand.testRows;
    for (let i = 0; i < rows.length; i++) {
      const tr = rows[i];
      const occRow = baseRow + tr.row;
      const dstW = wordShift + tr.word;
      if (occRow < 0 || occRow >= occRows || dstW < 0 || dstW >= occWords) return false;
      const occRowOff = occRow * occWords;
      const bits = tr.bits;
      if (bitShift === 0) {
        if ((occ[occRowOff + dstW] & bits) !== 0) return false;
      } else {
        if ((occ[occRowOff + dstW] & (bits << bitShift)) !== 0) return false;
        const hi = bits >>> (32 - bitShift);
        if (hi !== 0 && dstW + 1 < occWords && (occ[occRowOff + dstW + 1] & hi) !== 0) {
          return false;
        }
      }
    }
    return true;
  };

  const stampMask = (occ: Uint32Array, cand: CandidateOrientation, baseRow: number, baseCol: number): void => {
    const coords = cand.writeCoords;
    for (let i = 0; i < coords.length; i += 2) {
      const r = baseRow + coords[i];
      const c = baseCol + coords[i + 1];
      if (r >= 0 && r < occRows && c >= 0 && c < occCols) {
        occ[r * occWords + (c >>> 5)] |= 1 << (c & 31);
      }
    }
  };

  const minColBound = Math.ceil(margin / cellSize);
  const minRowBound = Math.ceil(margin / cellSize);

  for (const seg of sortedSegs) {
    const segLen = seg.yLocal[seg.yLocal.length - 1];
    const zTable = new Float32Array(64);
    const maxIdx = seg.z.length - 1;
    for (let k = 0; k < 64; k++) {
      const u = (k / 63) * maxIdx;
      const i0 = Math.floor(u);
      const i1 = Math.min(maxIdx, i0 + 1);
      const frac = u - i0;
      zTable[k] = seg.z[i0] * (1 - frac) + seg.z[i1] * frac;
    }

    const candidates: CandidateOrientation[] = [];
    for (const angleDeg of baseAngles) {
      for (const flipWavyUp of [true, false]) {
        const cand = buildOrientationCandidate(
          seg,
          segLen,
          zTable,
          angleDeg,
          flipWavyUp,
          cellSize,
          partGap,
          usableL,
          usableW
        );
        if (cand) candidates.push(cand);
      }
    }

    // Fallback if part exceeds sheet in every angle
    if (candidates.length === 0) {
      hasOversizedWarning = true;
      const occ = new Uint32Array(occRows * occWords);
      const ox = Math.max(margin, (sheetL - segLen) * 0.5);
      const oy = margin;
      openSheets.push({
        occ,
        items: [{ seg, ox, oy, flipWavyUp: true, rotationDeg: 0, oversized: true }],
        maxRowUsed: occRows,
      });
      continue;
    }

    let placed = false;

    // Try existing sheets first to backfill any open pockets at any angle
    for (let sIdx = 0; sIdx < openSheets.length && !placed; sIdx++) {
      const sheet = openSheets[sIdx];
      let bestScore = Infinity;
      let bestCand: CandidateOrientation | null = null;
      let bestRow = 0;
      let bestCol = 0;

      for (const cand of candidates) {
        const maxCol = Math.floor((sheetL - margin - cand.bbW) / cellSize);
        const maxRow = Math.floor((sheetW - margin - cand.bbH) / cellSize);
        if (maxCol < minColBound || maxRow < minRowBound) continue;

        let foundForCand = false;
        // Coarse step-2 search then refine ±1 cell locally for speed + tight fit
        for (let r = minRowBound; r <= maxRow; r += 2) {
          const rowBaseScore = r * 1.15 + (r + cand.writeHeight) * 0.25;
          if (rowBaseScore >= bestScore) break;
          for (let c = minColBound; c <= maxCol; c += 2) {
            const estScore = rowBaseScore + c * 0.72;
            if (estScore >= bestScore) break;
            if (canPlaceAt(sheet.occ, cand, r, c)) {
              let rr = r;
              let cc = c;
              // Local refinement toward bottom-left
              for (let dr = -1; dr <= 0; dr++) {
                for (let dc = -1; dc <= 0; dc++) {
                  const nr = r + dr;
                  const nc = c + dc;
                  if (
                    nr >= minRowBound &&
                    nc >= minColBound &&
                    (dr !== 0 || dc !== 0) &&
                    canPlaceAt(sheet.occ, cand, nr, nc)
                  ) {
                    rr = nr;
                    cc = nc;
                  }
                }
              }
              const score = rr * 1.15 + (rr + cand.writeHeight) * 0.25 + cc * 0.72;
              if (score < bestScore) {
                bestScore = score;
                bestCand = cand;
                bestRow = rr;
                bestCol = cc;
              }
              foundForCand = true;
              break;
            }
          }
          if (foundForCand) break;
        }
      }

      if (bestCand) {
        const x0 = Math.max(margin, Math.min(sheetL - margin - bestCand.bbW, bestCol * cellSize));
        const y0 = Math.max(margin, Math.min(sheetW - margin - bestCand.bbH, bestRow * cellSize));
        stampMask(sheet.occ, bestCand, bestRow, bestCol);
        sheet.items.push({
          seg,
          ox: x0 - bestCand.minX,
          oy: y0 - bestCand.minY,
          flipWavyUp: bestCand.flipWavyUp,
          rotationDeg: bestCand.angleDeg,
        });
        sheet.maxRowUsed = Math.max(sheet.maxRowUsed, bestRow + bestCand.writeHeight);
        placed = true;
      }
    }

    if (!placed) {
      // Open a new sheet and place in the orientation with lowest height footprint
      let bestCand = candidates[0];
      let bestFootprint = Infinity;
      for (const cand of candidates) {
        const fp = cand.bbH * 1.2 + cand.bbW * 0.2;
        if (fp < bestFootprint) {
          bestFootprint = fp;
          bestCand = cand;
        }
      }
      const occ = new Uint32Array(occRows * occWords);
      const x0 = Math.max(margin, minColBound * cellSize);
      const y0 = Math.max(margin, minRowBound * cellSize);
      stampMask(occ, bestCand, minRowBound, minColBound);
      openSheets.push({
        occ,
        items: [
          {
            seg,
            ox: x0 - bestCand.minX,
            oy: y0 - bestCand.minY,
            flipWavyUp: bestCand.flipWavyUp,
            rotationDeg: bestCand.angleDeg,
          },
        ],
        maxRowUsed: minRowBound + bestCand.writeHeight,
      });
    }
  }

  const sheets: NestedSheet[] = openSheets.map((s, idx) => {
    let usedAreaMm2 = 0;
    for (const item of s.items) {
      usedAreaMm2 += item.seg.areaMm2;
    }
    return {
      sheetIndex: idx,
      items: s.items,
      usedAreaMm2,
      utilizationPct: Math.min(100, (usedAreaMm2 / sheetArea) * 100),
    };
  });

  return { sheets, hasOversizedWarning };
}

/**
 * Evaluates the complete parametric wall model from WallParams using the
 * user-authored decaying concentric ripple sources, normalized strictly inside the panel.
 */
export function computeWallModel(rawParams: WallParams): WallModelData {
  const wallW = Math.max(400, Math.min(15000, rawParams.wallW));
  const wallH = Math.max(400, Math.min(8000, rawParams.wallH));
  const areaW = Math.max(wallW, Math.min(25000, rawParams.areaW));
  const areaH = Math.max(wallH, Math.min(16000, rawParams.areaH));
  const slatThick = Math.max(6, Math.min(60, rawParams.slatThick));
  const slatGap = Math.max(2, Math.min(80, rawParams.slatGap));
  const minDepth = Math.max(15, Math.min(300, rawParams.minDepth));
  const maxDepth = Math.max(minDepth + 10, Math.min(600, rawParams.maxDepth));
  const sheetL = Math.max(600, Math.min(4500, rawParams.sheetL));
  const sheetW = Math.max(400, Math.min(2500, rawParams.sheetW));
  const sheetMargin = Math.max(5, Math.min(80, rawParams.sheetMargin));
  const partGap = Math.max(4, Math.min(60, rawParams.partGap));
  const freeNesting = Boolean(rawParams.freeNesting);
  const engraveFontHeight = Math.max(
    6,
    Math.min(
      120,
      Number.isFinite(rawParams.engraveFontHeight)
        ? rawParams.engraveFontHeight
        : 28
    )
  );
  const cleatX = Math.max(
    30,
    Math.min(400, Number.isFinite(rawParams.cleatX) ? rawParams.cleatX : 100)
  );
  const cleatDepth = Math.max(
    10,
    Math.min(
      Math.max(12, minDepth - 10),
      Number.isFinite(rawParams.cleatDepth) ? rawParams.cleatDepth : 30
    )
  );
  const cleatAngle = Math.max(
    20,
    Math.min(85, Number.isFinite(rawParams.cleatAngle) ? rawParams.cleatAngle : 45)
  );
  const cleatClearance = Math.max(
    0,
    Math.min(40, Number.isFinite(rawParams.cleatClearance) ? rawParams.cleatClearance : 5)
  );
  const wallOffset = Math.max(
    0,
    Math.min(100, Number.isFinite(rawParams.wallOffset) ? rawParams.wallOffset : 0)
  );
  const omitMiddleCleat =
    typeof rawParams.omitMiddleCleat === 'boolean' ? rawParams.omitMiddleCleat : true;
  const cleatEdgeOffset = Math.max(
    15,
    Math.min(
      Math.max(20, wallH * 0.4),
      Number.isFinite(rawParams.cleatEdgeOffset) ? rawParams.cleatEdgeOffset : 250
    )
  );
  const cleatMidOffset = Math.max(
    0,
    Math.min(
      Math.max(0, wallH * 0.4),
      Number.isFinite(rawParams.cleatMidOffset) ? rawParams.cleatMidOffset : 0
    )
  );
  const useCleats = rawParams.useCleats;
  const ridgeSharpness = Math.max(
    0,
    Math.min(1, Number.isFinite(rawParams.ridgeSharpness) ? rawParams.ridgeSharpness : 0)
  );
  const waveStyle: WaveStyleId = rawParams.waveStyle ?? 'organic_diagonal';
  const baseWaveStrength = Math.max(
    0,
    Math.min(
      1.5,
      Number.isFinite(rawParams.baseWaveStrength)
        ? rawParams.baseWaveStrength
        : 1.0
    )
  );
  const waveDensity = Math.max(
    0.25,
    Math.min(
      4.0,
      Number.isFinite(rawParams.waveDensity) ? rawParams.waveDensity : 1.0
    )
  );
  const attractorMode: AttractorMode =
    rawParams.attractorMode ??
    (waveStyle === 'concentric_ripple' ? 'ripple' : 'gauss');
  const wavePoints = rawParams.wavePoints;

  const maxOffX = Math.max(0, (areaW - wallW) * 0.5);
  const maxOffY = Math.max(0, (areaH - wallH) * 0.5);
  const panelOffsetX = Math.max(
    -maxOffX,
    Math.min(
      maxOffX,
      Number.isFinite(rawParams.panelOffsetX) ? rawParams.panelOffsetX : 0
    )
  );
  const panelOffsetY = Math.max(
    -maxOffY,
    Math.min(
      maxOffY,
      Number.isFinite(rawParams.panelOffsetY) ? rawParams.panelOffsetY : 0
    )
  );
  const panelRotationDeg = Math.max(
    -180,
    Math.min(
      180,
      Number.isFinite(rawParams.panelRotationDeg)
        ? rawParams.panelRotationDeg
        : 0
    )
  );

  const params: WallParams = {
    waveStyle,
    baseWaveStrength,
    waveDensity,
    attractorMode,
    wallW,
    wallH,
    areaW,
    areaH,
    panelOffsetX,
    panelOffsetY,
    panelRotationDeg,
    slatThick,
    slatGap,
    minDepth,
    maxDepth,
    sheetL,
    sheetW,
    sheetMargin,
    partGap,
    freeNesting,
    engraveFontHeight,
    useCleats,
    cleatX,
    cleatDepth,
    cleatAngle,
    cleatClearance,
    wallOffset,
    omitMiddleCleat,
    cleatEdgeOffset,
    cleatMidOffset,
    ridgeSharpness,
    wavePoints,
  };

  const pitch = slatThick + slatGap;
  const nSlats = Math.max(1, Math.floor((wallW + slatGap) / pitch));
  const actualW = nSlats * slatThick + (nSlats - 1) * slatGap;
  const xOffset = (wallW - actualW) / 2.0;

  const usableSheetL = Math.max(200, sheetL - 2.0 * sheetMargin);
  const nSplits = Math.max(1, Math.ceil(wallH / usableSheetL));
  const segH = wallH / nSplits;

  const ptsPerSeg = Math.max(61, Math.round(segH / 10.0) + 1);
  const ySegLocal = linspace(0.0, segH, ptsPerSeg);

  const totalYCount = nSplits * (ptsPerSeg - 1) + 1;
  const yVals = new Float64Array(totalYCount);
  for (let s = 0; s < nSplits; s++) {
    const offset = s * (ptsPerSeg - 1);
    const limit = s === nSplits - 1 ? ptsPerSeg : ptsPerSeg - 1;
    for (let k = 0; k < limit; k++) {
      yVals[offset + k] = ySegLocal[k] + s * segH;
    }
  }

  // Evaluate combined AlphaCAM base wave style + custom center points over the panned panel crop window
  const rawGrid: Float64Array[] = new Array(nSlats);
  let rawMin = Infinity;
  let rawMax = -Infinity;
  const halfW = wallW * 0.5;
  const halfH = wallH * 0.5;
  const evalOptions: WaveEvalOptions = {
    waveStyle: params.waveStyle,
    baseWaveStrength: params.baseWaveStrength,
    waveDensity: params.waveDensity,
    attractorMode: params.attractorMode,
    wallW,
    wallH,
    ridgeSharpness: params.ridgeSharpness,
  };

  const rotRad = (panelRotationDeg * Math.PI) / 180.0;
  const cosA = Math.cos(rotRad);
  const sinA = Math.sin(rotRad);

  for (let i = 0; i < nSlats; i++) {
    const xLocal = xOffset + i * pitch + slatThick * 0.5 - halfW;
    const row = new Float64Array(totalYCount);
    for (let j = 0; j < totalYCount; j++) {
      const yLocal = yVals[j] - halfH;
      const xWorld = panelOffsetX + xLocal * cosA - yLocal * sinA;
      const yWorld = panelOffsetY + xLocal * sinA + yLocal * cosA;
      const val = evaluateWaveFieldAt(
        xWorld,
        yWorld,
        wavePoints,
        evalOptions
      );
      row[j] = val;
      if (val < rawMin) rawMin = val;
      if (val > rawMax) rawMax = val;
    }
    rawGrid[i] = row;
  }

  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
    rawMin = 0;
    rawMax = 0;
  }

  const rawRange = rawMax - rawMin;
  const depthRange = maxDepth - minDepth;
  const flatMid = minDepth + depthRange * 0.5;
  const zGrid: Float64Array[] = new Array(nSlats);

  for (let i = 0; i < nSlats; i++) {
    const src = rawGrid[i];
    const dst = new Float64Array(totalYCount);
    if (rawRange < 1e-6) {
      dst.fill(flatMid);
    } else {
      for (let j = 0; j < totalYCount; j++) {
        dst[j] = minDepth + ((src[j] - rawMin) / rawRange) * depthRange;
      }
    }
    zGrid[i] = dst;
  }

  const rawBevel = cleatDepth / Math.tan((cleatAngle * Math.PI) / 180.0);
  const cleatBevel = round1(Math.max(1.0, Math.min(rawBevel, Math.max(1.0, cleatX - 5.0))));
  const cleatFlat = cleatX;

  // Size wall beam so its long/front height fits through the notch entry opening (x - bevel)
  // with `cleatClearance` mm vertical clearance before the panel drops into seated position.
  const entryOpening = Math.max(2.0, cleatX - cleatBevel);
  const safeClearance = Math.max(0.0, Math.min(cleatClearance, Math.max(0.0, entryOpening - 8.0)));
  const rawBottomGap = cleatBevel + safeClearance;
  const maxBottomGap = Math.max(1.0, entryOpening - 2.0); // keep >= 2 mm flat wall-contact back face
  const beamBottomGap = round1(Math.max(1.0, Math.min(maxBottomGap, rawBottomGap)));
  const beamHeightLong = round1(Math.max(1.0, cleatX - beamBottomGap));
  const beamHeightShort = round1(Math.max(1.0, entryOpening - beamBottomGap));
  const totalBeamDepth = round1(cleatDepth + wallOffset);

  // Position 2 (bottom & top) or 3 (bottom, middle, top) cleats per vertical segment
  const maxEdgeOffset = Math.max(15.0, (segH - cleatX) * 0.5 - 10.0);
  const effEdgeOffset = Math.max(15.0, Math.min(maxEdgeOffset, cleatEdgeOffset));
  const bottomCleatY = round1(effEdgeOffset);
  const topCleatY = round1(segH - effEdgeOffset - cleatX);

  let localCleatYs: number[];
  if (!omitMiddleCleat && topCleatY - bottomCleatY >= cleatX + 40.0) {
    const minMidY = bottomCleatY + cleatX + 20.0;
    const maxMidY = topCleatY - cleatX - 20.0;
    const rawMidY = segH * 0.5 + cleatMidOffset - cleatX * 0.5;
    const midCleatY = round1(Math.max(minMidY, Math.min(maxMidY, rawMidY)));
    localCleatYs = [bottomCleatY, midCleatY, topCleatY];
  } else {
    localCleatYs =
      topCleatY > bottomCleatY + 10.0 ? [bottomCleatY, topCleatY] : [bottomCleatY];
  }

  let localEngraveYs: number[];
  if (segH >= 1800.0) {
    localEngraveYs = [150.0, round1(segH - 150.0)];
  } else {
    const edge = Math.min(120.0, round1(segH * 0.25));
    localEngraveYs = [edge, round1(segH - edge)];
  }

  const cleatYsFull: number[] = [];
  for (let s = 0; s < nSplits; s++) {
    for (const cy of localCleatYs) {
      cleatYsFull.push(round1(s * segH + cy));
    }
  }

  const backPtsSeg: Point2D[] = useCleats
    ? getBackEdgePoints(segH, localCleatYs, cleatDepth, cleatFlat, cleatBevel)
    : [
        [0.0, 0.0],
        [segH, 0.0],
      ];

  const backPtsFull: Point2D[] = useCleats
    ? getBackEdgePoints(wallH, cleatYsFull, cleatDepth, cleatFlat, cleatBevel)
    : [
        [0.0, 0.0],
        [wallH, 0.0],
      ];

  const segments: SlatSegment[] = [];
  const step = ptsPerSeg - 1;
  let totalAreaMm2 = 0;
  let totalPerimMm = 0;

  for (let i = 0; i < nSlats; i++) {
    const slatNum = i + 1;
    const zRow = zGrid[i];
    for (let s = 0; s < nSplits; s++) {
      const start = s * step;
      const zSeg = zRow.slice(start, start + ptsPerSeg);
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let k = 0; k < zSeg.length; k++) {
        if (zSeg[k] < minZ) minZ = zSeg[k];
        if (zSeg[k] > maxZ) maxZ = zSeg[k];
      }
      const slatLabel = padSlatNum(slatNum, nSlats);
      const code =
        nSplits === 1
          ? `SLAT-${slatLabel}`
          : `SLAT-${slatLabel}-P${s + 1}`;
      const { areaMm2, perimeterMm } = computeSegmentAreaAndPerimeter(
        ySegLocal,
        zSeg,
        backPtsSeg
      );
      totalAreaMm2 += areaMm2;
      totalPerimMm += perimeterMm;

      segments.push({
        index: segments.length,
        slat: slatNum,
        part: s + 1,
        code,
        yLocal: ySegLocal,
        z: zSeg,
        minZ,
        maxZ,
        areaMm2,
        perimeterMm,
        backPts: backPtsSeg,
        engraveYs: localEngraveYs,
      });
    }
  }

  const lockedPack = packSegmentsTwoZone(
    segments,
    sheetL,
    sheetW,
    sheetMargin,
    partGap,
    false
  );

  let sheets = lockedPack.sheets;
  let hasOversizedWarning = lockedPack.hasOversizedWarning;
  if (freeNesting) {
    const freeTwoZone = packSegmentsTwoZone(
      segments,
      sheetL,
      sheetW,
      sheetMargin,
      partGap,
      true
    );
    const freeBitmap = packSegmentsFreeAngle(
      segments,
      sheetL,
      sheetW,
      sheetMargin,
      partGap
    );

    // Choose fewest sheets; on a tie prefer exact two-zone layout (clean CNC rows + exact kerf)
    const candidates = [freeTwoZone, freeBitmap, lockedPack];
    let best = candidates[0];
    for (let i = 1; i < candidates.length; i++) {
      if (candidates[i].sheets.length < best.sheets.length) {
        best = candidates[i];
      }
    }
    sheets = best.sheets;
    hasOversizedWarning = best.hasOversizedWarning;
  }

  const numSheets = sheets.length;
  const totalSheetAreaMm2 = numSheets * sheetL * sheetW;
  const averageUtilizationPct =
    totalSheetAreaMm2 > 0 ? (totalAreaMm2 / totalSheetAreaMm2) * 100 : 0;

  const yIntervalsApprox = yVals.length + (useCleats ? cleatYsFull.length * 3 : 0);
  const estimatedTriangles =
    nSlats * (4 + yIntervalsApprox * 8 + (useCleats ? cleatYsFull.length * 2 : 0)) +
    (useCleats ? cleatYsFull.length * 12 : 0);

  return {
    params,
    pitch,
    nSlats,
    actualW,
    xOffset,
    usableSheetL,
    nSplits,
    segH,
    ptsPerSeg,
    ySegLocal,
    yVals,
    zGrid,
    rawMinInPanel: rawMin,
    rawMaxInPanel: rawMax,
    cleatFlat,
    cleatBevel,
    cleatAngle,
    beamBottomGap,
    beamHeightLong,
    beamHeightShort,
    totalBeamDepth,
    localCleatYs,
    localEngraveYs,
    cleatYsFull,
    backPtsFull,
    segments,
    sheets,
    hasOversizedWarning,
    stats: {
      totalParts: segments.length,
      numSheets,
      averageUtilizationPct,
      totalProfileAreaM2: totalAreaMm2 / 1e6,
      totalVolumeM3: (totalAreaMm2 * slatThick) / 1e9,
      totalCutLengthM: totalPerimMm / 1000,
      estimatedTriangles,
    },
  };
}
