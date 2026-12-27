import JSZip from 'jszip';
import {
  formatEngraveLabel,
  MATERIAL_FINISHES,
  MaterialFinishId,
  SlatSegment,
  WallModelData,
  WAVE_STYLE_DEFINITIONS,
} from './types';
import { transformNestedPoint } from './parametricEngine';

function writeDxfHeaderAndLayers(out: string[]): void {
  out.push('0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n');
  out.push('0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n4\n');
  const layers: [string, number][] = [
    ['SHEET_BOUNDARY', 8], // Gray: Sheet stock border
    ['CUT_OUTLINE', 7],    // White/Black: Closed outer CNC cut polyline
    ['ENGRAVE', 3],        // Green: Engraved slat ID (2 per slat: top & bottom)
    ['ANNOTATION', 2],     // Yellow: Sheet numbers & notes
  ];
  for (const [name, color] of layers) {
    out.push(`0\nLAYER\n2\n${name}\n70\n0\n62\n${color}\n6\nCONTINUOUS\n`);
  }
  out.push('0\nENDTAB\n0\nENDSEC\n');
  out.push('0\nSECTION\n2\nENTITIES\n');
}

function drawSegmentHorizontal(
  out: string[],
  ox: number,
  oy: number,
  seg: SlatSegment,
  flipWavyUp: boolean,
  minDepth: number,
  engraveFontHeight: number,
  rotationDeg = 0,
  markFlippedSuffix = false
): void {
  const { yLocal, z, backPts, maxZ, code, engraveYs } = seg;

  out.push('0\nPOLYLINE\n8\nCUT_OUTLINE\n66\n1\n70\n1\n');
  for (let i = 0; i < backPts.length; i++) {
    const [by, bz] = backPts[i];
    const [wx, wy] = transformNestedPoint(by, bz, ox, oy, maxZ, flipWavyUp, rotationDeg);
    out.push(
      `0\nVERTEX\n8\nCUT_OUTLINE\n10\n${wx.toFixed(3)}\n20\n${wy.toFixed(3)}\n`
    );
  }
  for (let idx = yLocal.length - 1; idx >= 0; idx--) {
    const [wx, wy] = transformNestedPoint(
      yLocal[idx],
      z[idx],
      ox,
      oy,
      maxZ,
      flipWavyUp,
      rotationDeg
    );
    out.push(
      `0\nVERTEX\n8\nCUT_OUTLINE\n10\n${wx.toFixed(3)}\n20\n${wy.toFixed(3)}\n`
    );
  }
  out.push('0\nSEQEND\n');

  const label = formatEngraveLabel(code, markFlippedSuffix && !flipWavyUp);
  const textHeight = Math.max(6, Math.min(120, engraveFontHeight));
  const centerOffset = Math.max(14, minDepth * 0.56);
  const halfTextWidth = label.length * textHeight * 0.35;
  const rad = (rotationDeg * Math.PI) / 180.0;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const rotGroup = Math.abs(rotationDeg) > 0.01 ? `50\n${rotationDeg.toFixed(2)}\n` : '';

  for (const ey of engraveYs) {
    const [cx, cy] = transformNestedPoint(ey, centerOffset, ox, oy, maxZ, flipWavyUp, rotationDeg);
    const tx = cx - halfTextWidth * cosA + textHeight * 0.5 * sinA;
    const ty = cy - halfTextWidth * sinA - textHeight * 0.5 * cosA;
    out.push(
      `0\nTEXT\n8\nENGRAVE\n10\n${tx.toFixed(3)}\n20\n${ty.toFixed(3)}\n40\n${textHeight.toFixed(1)}\n${rotGroup}1\n${label}\n`
    );
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Generates a CNC-ready R12 DXF containing a single slat profile at (0, 0).
 */
export function buildSingleSegmentDxf(
  model: WallModelData,
  segmentIndex: number
): string {
  const out: string[] = [];
  writeDxfHeaderAndLayers(out);
  const seg = model.segments[segmentIndex];
  if (seg) {
    drawSegmentHorizontal(
      out,
      0.0,
      0.0,
      seg,
      true,
      model.params.minDepth,
      model.params.engraveFontHeight,
      0,
      false
    );
  }
  out.push('0\nENDSEC\n0\nEOF\n');
  return out.join('');
}

/**
 * Bundles every slat segment as its own individual R12 DXF file inside a ZIP archive.
 */
export async function buildIndividualProfilesZip(
  model: WallModelData
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  for (let idx = 0; idx < model.segments.length; idx++) {
    const seg = model.segments[idx];
    const dxf = buildSingleSegmentDxf(model, idx);
    zip.file(`${seg.code}.dxf`, dxf);
  }
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const wInt = Math.round(model.params.wallW);
  const hInt = Math.round(model.params.wallH);
  return {
    blob,
    filename: `individual_slat_profiles_${wInt}x${hInt}mm_${model.segments.length}pcs.zip`,
  };
}

/**
 * Generates sequential 2D R12 DXF cutting profiles with engraved slat IDs.
 */
export function buildProfilesDxf(model: WallModelData): string {
  const out: string[] = [];
  writeDxfHeaderAndLayers(out);
  const rowStep = model.params.maxDepth + 50.0;
  for (let idx = 0; idx < model.segments.length; idx++) {
    drawSegmentHorizontal(
      out,
      0.0,
      idx * rowStep,
      model.segments[idx],
      true,
      model.params.minDepth,
      model.params.engraveFontHeight,
      0,
      false
    );
  }
  out.push('0\nENDSEC\n0\nEOF\n');
  return out.join('');
}

/**
 * Generates master 4-column interlocking sheet nesting layout R12 DXF.
 */
export function buildMasterNestingDxf(model: WallModelData): string {
  const out: string[] = [];
  writeDxfHeaderAndLayers(out);
  const { sheetL, sheetW } = model.params;
  const numSheets = model.sheets.length;
  const cols = 4;

  for (let sIdx = 0; sIdx < numSheets; sIdx++) {
    const sheet = model.sheets[sIdx];
    const sx = (sIdx % cols) * (sheetL + 200.0);
    const sy = Math.floor(sIdx / cols) * (sheetW + 250.0);

    out.push('0\nPOLYLINE\n8\nSHEET_BOUNDARY\n66\n1\n70\n1\n');
    const boundary: [number, number][] = [
      [sx, sy],
      [sx + sheetL, sy],
      [sx + sheetL, sy + sheetW],
      [sx, sy + sheetW],
    ];
    for (const [bx, by] of boundary) {
      out.push(
        `0\nVERTEX\n8\nSHEET_BOUNDARY\n10\n${bx.toFixed(3)}\n20\n${by.toFixed(3)}\n`
      );
    }
    out.push('0\nSEQEND\n');

    const codesStr = sheet.items.map((it) => it.seg.code).join(', ');
    out.push(
      `0\nTEXT\n8\nANNOTATION\n10\n${sx.toFixed(3)}\n20\n${(sy + sheetW + 25.0).toFixed(3)}\n40\n35.0\n1\nSHEET ${pad2(sIdx + 1)}/${pad2(numSheets)} (${Math.round(sheetL)}x${Math.round(sheetW)}mm) | ${codesStr}\n`
    );

    for (const item of sheet.items) {
      drawSegmentHorizontal(
        out,
        sx + item.ox,
        sy + item.oy,
        item.seg,
        item.flipWavyUp,
        model.params.minDepth,
        model.params.engraveFontHeight,
        item.rotationDeg ?? 0,
        true
      );
    }
  }

  out.push('0\nENDSEC\n0\nEOF\n');
  return out.join('');
}

/**
 * Generates an individual CNC-ready R12 DXF file for a single nested sheet.
 */
export function buildIndividualSheetDxf(
  model: WallModelData,
  sheetIndex: number
): string {
  const out: string[] = [];
  writeDxfHeaderAndLayers(out);
  const { sheetL, sheetW } = model.params;
  const sheet = model.sheets[sheetIndex];
  if (sheet) {
    out.push('0\nPOLYLINE\n8\nSHEET_BOUNDARY\n66\n1\n70\n1\n');
    const boundary: [number, number][] = [
      [0.0, 0.0],
      [sheetL, 0.0],
      [sheetL, sheetW],
      [0.0, sheetW],
    ];
    for (const [bx, by] of boundary) {
      out.push(
        `0\nVERTEX\n8\nSHEET_BOUNDARY\n10\n${bx.toFixed(3)}\n20\n${by.toFixed(3)}\n`
      );
    }
    out.push('0\nSEQEND\n');

    for (const item of sheet.items) {
      drawSegmentHorizontal(
        out,
        item.ox,
        item.oy,
        item.seg,
        item.flipWavyUp,
        model.params.minDepth,
        model.params.engraveFontHeight,
        item.rotationDeg ?? 0,
        true
      );
    }
  }
  out.push('0\nENDSEC\n0\nEOF\n');
  return out.join('');
}

function interp1D(x: number, xs: Float64Array, ys: Float64Array): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const span = xs[hi] - xs[lo];
  if (span <= 1e-9) return ys[lo];
  const t = (x - xs[lo]) / span;
  return ys[lo] + t * (ys[hi] - ys[lo]);
}

/**
 * Exact TypeScript port of build_stl().
 * Produces a watertight binary STL of the complete parametric wall and optional French cleat rails.
 */
export function buildBinaryStl(model: WallModelData): ArrayBuffer {
  const {
    nSlats,
    xOffset,
    pitch,
    yVals,
    zGrid,
    cleatYsFull,
    cleatFlat,
    cleatBevel,
    beamBottomGap,
    backPtsFull,
    params,
  } = model;
  const { slatThick, wallW, wallH, useCleats, cleatDepth, wallOffset } = params;
  const zOff = useCleats ? Math.max(0, wallOffset) : 0;
  const totalBeamDepth = zOff + cleatDepth;
  const safeBevel = Math.max(0.0, Math.min(cleatBevel, Math.max(0.0, cleatFlat - 2.0)));
  const activeCleats = useCleats
    ? cleatYsFull.filter((yb) => yb > 10.0 && yb + cleatFlat < wallH - 10.0)
    : [];

  // Build sorted unique allYs merging yVals (rounded to 4 decimals) + backPtsFull Y positions + exact cleat corners
  const ySet = new Set<number>();
  for (let i = 0; i < yVals.length; i++) {
    ySet.add(Math.round(yVals[i] * 10000) / 10000);
  }
  for (let i = 0; i < backPtsFull.length; i++) {
    ySet.add(Math.round(backPtsFull[i][0] * 10000) / 10000);
  }
  for (let c = 0; c < activeCleats.length; c++) {
    const yb = activeCleats[c];
    ySet.add(Math.round(yb * 10000) / 10000);
    ySet.add(Math.round((yb + cleatFlat - safeBevel) * 10000) / 10000);
    ySet.add(Math.round((yb + cleatFlat) * 10000) / 10000);
  }
  const allYs = Array.from(ySet).sort((a, b) => a - b);

  interface StlInterval {
    j: number;
    ya: number;
    yb: number;
    zBack: number;
    toothZa: number;
    toothZb: number;
    hasTooth: boolean;
  }

  const intervals: StlInterval[] = [];
  let toothCount = 0;
  for (let j = 0; j < allYs.length - 1; j++) {
    const ya = allYs[j];
    const yb = allYs[j + 1];
    if (Math.abs(yb - ya) < 1e-6) continue;
    const ym = 0.5 * (ya + yb);
    let zBack = 0.0;
    let toothZa = 0.0;
    let toothZb = 0.0;
    let hasTooth = false;
    for (let k = 0; k < activeCleats.length; k++) {
      const cy = activeCleats[k];
      const yBevelBot = cy + cleatFlat - safeBevel;
      const yHi = cy + cleatFlat;
      if (ym > cy && ym < yHi) {
        zBack = cleatDepth;
        if (safeBevel > 1e-4 && ym > yBevelBot) {
          hasTooth = true;
          toothZa = Math.max(0.0, Math.min(cleatDepth, ((ya - yBevelBot) / safeBevel) * cleatDepth));
          toothZb = Math.max(0.0, Math.min(cleatDepth, ((yb - yBevelBot) / safeBevel) * cleatDepth));
        }
        break;
      }
    }
    if (hasTooth) toothCount++;
    intervals.push({ j, ya, yb, zBack, toothZa, toothZb, hasTooth });
  }

  const mCount = intervals.length;
  const hasSpacer = zOff > 1e-3;
  // Exact triangle count
  const trisPerSlat = 4 + mCount * 8 + toothCount * 8 + activeCleats.length * 2;
  const cleatRailTris = activeCleats.length * (hasSpacer ? 16 : 12);
  const totalTriangles = nSlats * trisPerSlat + cleatRailTris;

  const buffer = new ArrayBuffer(84 + totalTriangles * 50);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const headerStr = `Binary STL - Parametric Wave Wall ${Math.round(wallW)}x${Math.round(wallH)}mm`;
  for (let i = 0; i < Math.min(80, headerStr.length); i++) {
    bytes[i] = headerStr.charCodeAt(i) & 0x7f;
  }
  view.setUint32(80, totalTriangles, true);

  let offset = 84;
  const writeTri = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number
  ) => {
    const v1x = x1 - x0;
    const v1y = y1 - y0;
    const v1z = z1 - z0;
    const v2x = x2 - x0;
    const v2y = y2 - y0;
    const v2z = z2 - z0;
    let nx = v1y * v2z - v1z * v2y;
    let ny = v1z * v2x - v1x * v2z;
    let nz = v1x * v2y - v1y * v2x;
    const len = Math.hypot(nx, ny, nz);
    if (len > 0) {
      nx /= len;
      ny /= len;
      nz /= len;
    }
    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);
    view.setFloat32(offset + 12, x0, true);
    view.setFloat32(offset + 16, y0, true);
    view.setFloat32(offset + 20, z0, true);
    view.setFloat32(offset + 24, x1, true);
    view.setFloat32(offset + 28, y1, true);
    view.setFloat32(offset + 32, z1, true);
    view.setFloat32(offset + 36, x2, true);
    view.setFloat32(offset + 40, y2, true);
    view.setFloat32(offset + 44, z2, true);
    view.setUint16(offset + 48, 0, true);
    offset += 50;
  };

  const writeQuad = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    dx: number,
    dy: number,
    dz: number
  ) => {
    writeTri(ax, ay, az, bx, by, bz, cx, cy, cz);
    writeTri(ax, ay, az, cx, cy, cz, dx, dy, dz);
  };

  const zFrontAll = new Float64Array(allYs.length);

  for (let i = 0; i < nSlats; i++) {
    const x0 = xOffset + i * pitch;
    const x1 = x0 + slatThick;
    const zRow = zGrid[i];

    for (let k = 0; k < allYs.length; k++) {
      zFrontAll[k] = interp1D(allYs[k], yVals, zRow);
    }

    // Bottom cap (y = 0) & Top cap (y = wallH)
    const zStart = zFrontAll[0] + zOff;
    const zEnd = zFrontAll[allYs.length - 1] + zOff;
    writeQuad(x0, 0, zOff, x1, 0, zOff, x1, 0, zStart, x0, 0, zStart);
    writeQuad(x0, wallH, zOff, x0, wallH, zEnd, x1, wallH, zEnd, x1, wallH, zOff);

    for (let k = 0; k < mCount; k++) {
      const { j, ya, yb, zBack, toothZa, toothZb, hasTooth } = intervals[k];
      const zbW = zBack + zOff;
      const zfa = zFrontAll[j] + zOff;
      const zfb = zFrontAll[j + 1] + zOff;

      // Back face (offset wall plane or notch roof)
      writeQuad(x0, ya, zbW, x0, yb, zbW, x1, yb, zbW, x1, ya, zbW);
      // Front wavy face
      writeQuad(x0, ya, zfa, x1, ya, zfa, x1, yb, zfb, x0, yb, zfb);
      // Left side face
      writeQuad(x0, ya, zbW, x0, ya, zfa, x0, yb, zfb, x0, yb, zbW);
      // Right side face
      writeQuad(x1, ya, zbW, x1, yb, zbW, x1, yb, zfb, x1, ya, zfa);

      if (hasTooth) {
        const tZa = toothZa + zOff;
        const tZb = toothZb + zOff;
        // Lower solid undercut hook tooth between zOff and the slanted bevel plane
        writeQuad(x0, ya, zOff, x0, yb, zOff, x1, yb, zOff, x1, ya, zOff);
        writeQuad(x0, ya, tZa, x1, ya, tZa, x1, yb, tZb, x0, yb, tZb);
        writeQuad(x0, ya, zOff, x0, ya, tZa, x0, yb, tZb, x0, yb, zOff);
        writeQuad(x1, ya, zOff, x1, yb, zOff, x1, yb, tZb, x1, ya, tZa);
      }
    }

    if (activeCleats.length > 0) {
      for (let c = 0; c < activeCleats.length; c++) {
        const yb = activeCleats[c];
        // Floor-side vertical notch step facing +Y into the pocket
        writeQuad(x0, yb, zOff, x0, yb, totalBeamDepth, x1, yb, totalBeamDepth, x1, yb, zOff);
      }
    }
  }

  // Wall-mounted beveled French cleat rails matching the undercut pockets (+ wallOffset rear spacer)
  if (activeCleats.length > 0) {
    for (let c = 0; c < activeCleats.length; c++) {
      const yb = activeCleats[c];
      const yc0 = yb + beamBottomGap;
      const yc1 = yb + cleatFlat - safeBevel;
      const yc2 = yb + cleatFlat;

      // Back face (against wall, -Z)
      writeQuad(0, yc0, 0, 0, yc1, 0, wallW, yc1, 0, wallW, yc0, 0);
      // Bottom flat face (-Y)
      writeQuad(0, yc0, 0, wallW, yc0, 0, wallW, yc0, totalBeamDepth, 0, yc0, totalBeamDepth);
      // Front face (+Z)
      writeQuad(0, yc0, totalBeamDepth, wallW, yc0, totalBeamDepth, wallW, yc2, totalBeamDepth, 0, yc2, totalBeamDepth);
      // Top beveled cradle face (+Y, -Z)
      writeQuad(0, yc2, totalBeamDepth, wallW, yc2, totalBeamDepth, wallW, yc1, zOff, 0, yc1, zOff);

      if (hasSpacer) {
        // Top flat spacer shelf (+Y) connecting wall face to bevel start
        writeQuad(0, yc1, zOff, wallW, yc1, zOff, wallW, yc1, 0, 0, yc1, 0);
        // Left end cap (-X)
        writeTri(0, yc0, 0, 0, yc0, totalBeamDepth, 0, yc2, totalBeamDepth);
        writeTri(0, yc0, 0, 0, yc2, totalBeamDepth, 0, yc1, zOff);
        writeTri(0, yc0, 0, 0, yc1, zOff, 0, yc1, 0);
        // Right end cap (+X)
        writeTri(wallW, yc0, 0, wallW, yc1, 0, wallW, yc1, zOff);
        writeTri(wallW, yc0, 0, wallW, yc1, zOff, wallW, yc2, totalBeamDepth);
        writeTri(wallW, yc0, 0, wallW, yc2, totalBeamDepth, wallW, yc0, totalBeamDepth);
      } else {
        // Left end cap (-X)
        writeQuad(0, yc0, 0, 0, yc0, totalBeamDepth, 0, yc2, totalBeamDepth, 0, yc1, 0);
        // Right end cap (+X)
        writeQuad(wallW, yc0, 0, wallW, yc1, 0, wallW, yc2, totalBeamDepth, wallW, yc0, totalBeamDepth);
      }
    }
  }

  return buffer;
}

/**
 * Generates README_Specs.txt matching the Python script's fabrication summary.
 */
export function buildReadmeSpecs(
  model: WallModelData,
  materialId: MaterialFinishId
): string {
  const { params, actualW, nSlats, nSplits, pitch, cleatYsFull, stats } = model;
  const material = MATERIAL_FINISHES[materialId];
  const estWeightKg = stats.totalVolumeM3 * material.densityKgM3;

  const waveStyleMeta = WAVE_STYLE_DEFINITIONS.find(
    (s) => s.id === params.waveStyle
  );

  const entryOpening = Math.max(2, model.cleatFlat - model.cleatBevel);
  const actualClearance = Math.max(0, entryOpening - model.beamHeightLong);
  const totalBeamLinearM = (cleatYsFull.length * actualW) / 1000;

  const beamSpecLines = params.useCleats
    ? [
        '',
        'FRENCH CLEAT BEAM SPECIFICATIONS (WALL-MOUNTED BATTENS)',
        '-------------------------------------------------------------------',
        `  Beam Cross-Section : ${model.beamHeightLong} mm (long/front) / ${model.beamHeightShort} mm (short/back) × ${model.totalBeamDepth} mm (total depth)`,
        `  Cradle Depth (y)   : ${params.cleatDepth.toFixed(1)} mm beveled front section`,
        `  Wall Offset Spacer : ${params.wallOffset.toFixed(1)} mm flat rear spacer (${params.wallOffset > 0 ? 'floats panel off wall' : 'flush against wall'})`,
        `  Bevel Cut          : ${model.cleatAngle.toFixed(1)}° miter rip (bevel run: ${model.cleatBevel.toFixed(1)} mm)`,
        `  Notch Entry / Drop : ${entryOpening.toFixed(1)} mm opening · ${actualClearance.toFixed(1)} mm hang clearance · ${model.beamBottomGap.toFixed(1)} mm bottom gap`,
        `  Rail Count & Length: ${cleatYsFull.length} rail(s) × ${Math.round(actualW)} mm span (${totalBeamLinearM.toFixed(2)} m total linear length)`,
        `  Middle Rail        : ${params.omitMiddleCleat ? 'Omitted' : `Included (+${Math.round(params.cleatMidOffset)} mm above ½H)`}`,
        '  Rail Elevations (measured from floor Y = 0 mm):',
        ...cleatYsFull.map((cy, idx) => {
          const bottomY = Math.round(cy + model.beamBottomGap);
          const topY = Math.round(cy + model.cleatFlat);
          return `    B${idx + 1}: Bottom = ${bottomY} mm | Top Lip = ${topY} mm | Slat Notch = ${Math.round(cy)}–${topY} mm | Length = ${Math.round(actualW)} mm`;
        }),
      ]
    : [];

  return [
    `PARAMETRIC WAVE WALL (${Math.round(params.wallW)} x ${Math.round(params.wallH)} mm) - FABRICATION SUMMARY`,
    '===================================================================',
    `Wave Style            : ${waveStyleMeta ? `Style ${waveStyleMeta.index} - ${waveStyleMeta.name}` : params.waveStyle} (Base weight: ${Math.round(params.baseWaveStrength * 100)}%, Density: ${params.waveDensity.toFixed(2)}×, Mode: ${params.attractorMode === 'gauss' ? 'Gaussian Attractors' : 'Concentric Ripples'})`,
    `Target Wall Footprint : ${params.wallW.toFixed(0)} mm (W) x ${params.wallH.toFixed(0)} mm (H)`,
    `Wave Lake Area        : ${params.areaW.toFixed(0)} mm (W) x ${params.areaH.toFixed(0)} mm (H)`,
    `Panel Crop Transform  : X = ${Math.round(params.panelOffsetX)} mm, Y = ${Math.round(params.panelOffsetY)} mm, Rotation = ${Math.round(params.panelRotationDeg)}°`,
    `Actual Slat Span      : ${actualW.toFixed(0)} mm (${nSlats} columns, ${nSplits} piece(s) per column)`,
    `Total Cut Parts       : ${stats.totalParts} segments (${model.segH.toFixed(1)} mm segment length)`,
    `Slat Thickness / Gap  : ${params.slatThick.toFixed(0)} mm / ${params.slatGap.toFixed(0)} mm (Pitch: ${pitch.toFixed(0)} mm)`,
    `Relief Depth Range    : ${params.minDepth.toFixed(0)} mm min to ${params.maxDepth.toFixed(0)} mm max`,
    `Ridge / Pinch Factor  : ${Math.round(params.ridgeSharpness * 100)}%`,
    `Wave Center Points    : ${params.wavePoints.length} active source(s)${
      params.wavePoints.length > 0
        ? '\n' +
          params.wavePoints
            .map(
              (wp, i) =>
                `  P${i + 1}: X=${Math.round(wp.x)}mm, Y=${Math.round(wp.y)}mm | Int=${wp.intensity.toFixed(2)} | WL=${Math.round(wp.wavelength)}mm | Falloff=${Math.round(wp.falloff)}mm | Phase=${wp.phase.toFixed(2)}`
            )
            .join('\n')
        : ''
    }`,
    `Sheet Stock Size      : ${params.sheetL.toFixed(0)} mm x ${params.sheetW.toFixed(0)} mm (${stats.numSheets} sheets required)`,
    `Sheet Margin / Gap    : ${params.sheetMargin.toFixed(0)} mm margin / ${params.partGap.toFixed(0)} mm kerf gap`,
    `Engrave Font Height   : ${params.engraveFontHeight.toFixed(1)} mm (2 IDs per slat: top & bottom; 'b' suffix = flipped back-side up in nesting)`,
    `Nesting Mode          : ${params.freeNesting ? 'Free Rotation + Flip (No Grain Lock)' : 'Grain-Locked Horizontal Interlocking'}`,
    `Average Sheet Yield   : ${stats.averageUtilizationPct.toFixed(1)}% (${stats.totalProfileAreaM2.toFixed(2)} m² cut area)`,
    `Total CNC Cut Length  : ${stats.totalCutLengthM.toFixed(1)} m`,
    `Reference Material    : ${material.name} (${material.densityKgM3} kg/m³ · Est. ${estWeightKg.toFixed(0)} kg net)`,
    `French Cleat Pockets  : ${
      params.useCleats
        ? `Enabled (x=${Math.round(params.cleatX)}mm, y=${Math.round(params.cleatDepth)}mm, a=${Math.round(params.cleatAngle)}°, clearance=${Math.round(params.cleatClearance)}mm, wall offset=${Math.round(params.wallOffset)}mm, beam=${Math.round(model.beamHeightLong)}/${Math.round(model.beamHeightShort)}×${Math.round(model.totalBeamDepth)}mm, middle=${params.omitMiddleCleat ? 'Omitted' : `Included (+${Math.round(params.cleatMidOffset)}mm above ½H)`}, edge=${Math.round(params.cleatEdgeOffset)}mm, ${cleatYsFull.length} rail(s) at Y = ${cleatYsFull.map((y) => Math.round(y) + 'mm').join(', ')})`
        : 'Disabled'
    }`,
    ...beamSpecLines,
    '',
    'DXF LAYER MAP (UNITS: MILLIMETERS / $INSUNITS = 4)',
    '-------------------------------------------------------------------',
    '  SHEET_BOUNDARY  (ACI 8 / Gray)   : Raw CNC sheet stock perimeter',
    '  CUT_OUTLINE     (ACI 7 / White)  : Closed outer CNC profile cut polyline',
    '  ENGRAVE         (ACI 3 / Green)  : Engraved slat ID (top & bottom; suffix "b" = flipped in nesting)',
    '  ANNOTATION      (ACI 2 / Yellow) : Sheet indices & part manifests',
    '',
  ].join('\n');
}

/**
 * Bundles STL, Sequential Profiles DXF, Master Nesting Layout DXF,
 * all Individual Sheet DXFs, all Individual Slat Profile DXFs, and README_Specs.txt into a ZIP archive.
 */
export async function buildFullZipPackage(
  model: WallModelData,
  materialId: MaterialFinishId
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const wInt = Math.round(model.params.wallW);
  const hInt = Math.round(model.params.wallH);
  const slInt = Math.round(model.params.sheetL);
  const swInt = Math.round(model.params.sheetW);
  const numSheets = model.sheets.length;

  const stlName = `parametric_wave_wall_${wInt}x${hInt}mm.stl`;
  const profName = `parametric_wave_profiles_${wInt}x${hInt}mm_${model.segments.length}pcs.dxf`;
  const masterNestName = `nesting_layout_${slInt}x${swInt}mm_${numSheets}_sheets.dxf`;

  zip.file(stlName, buildBinaryStl(model));
  zip.file(profName, buildProfilesDxf(model));
  zip.file(masterNestName, buildMasterNestingDxf(model));
  zip.file('README_Specs.txt', buildReadmeSpecs(model, materialId));

  const sheetsFolder = zip.folder('individual_sheets_dxf');
  if (sheetsFolder) {
    for (let sIdx = 0; sIdx < numSheets; sIdx++) {
      const fname = `sheet_${pad2(sIdx + 1)}_of_${pad2(numSheets)}_${slInt}x${swInt}mm.dxf`;
      sheetsFolder.file(fname, buildIndividualSheetDxf(model, sIdx));
    }
  }

  const slatsFolder = zip.folder('individual_slats_dxf');
  if (slatsFolder) {
    for (let idx = 0; idx < model.segments.length; idx++) {
      const seg = model.segments[idx];
      slatsFolder.file(`${seg.code}.dxf`, buildSingleSegmentDxf(model, idx));
    }
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    blob,
    filename: `parametric_wave_wall_${wInt}x${hInt}mm_package.zip`,
  };
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
