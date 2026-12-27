export type WaveStyleId =
  | 'blank'
  | 'organic_diagonal'
  | 'concentric_ripple'
  | 'vertical_twist'
  | 'dune_swell';

export type AttractorMode = 'gauss' | 'ripple';

export type WavePointStyle =
  | 'gauss'
  | 'ripple'
  | 'vortex'
  | 'linear'
  | 'crater'
  | 'flutes'
  | 'dune';

export interface WavePointStyleDefinition {
  id: WavePointStyle;
  label: string;
  shortLabel: string;
  accent: string;
  description: string;
}

export const WAVE_POINT_STYLE_DEFINITIONS: WavePointStyleDefinition[] = [
  {
    id: 'gauss',
    label: 'Peak / Valley',
    shortLabel: 'Peak',
    accent: '#B45309',
    description: 'Smooth radial dome (+) or carved bowl (−).',
  },
  {
    id: 'ripple',
    label: 'Ripple Rings',
    shortLabel: 'Ripple',
    accent: '#B45309',
    description: 'Decaying concentric wave rings radiating outward.',
  },
  {
    id: 'vortex',
    label: 'Spiral Vortex',
    shortLabel: 'Spiral',
    accent: '#0F766E',
    description: 'Two-arm swirling nautilus spiral around the point.',
  },
  {
    id: 'linear',
    label: 'Linear Wave',
    shortLabel: 'Linear',
    accent: '#4338CA',
    description: 'Localized parallel wave band oriented by angle.',
  },
  {
    id: 'crater',
    label: 'Crater Ring',
    shortLabel: 'Crater',
    accent: '#9A3412',
    description: 'Raised circular rim around a recessed basin.',
  },
  {
    id: 'flutes',
    label: 'Radial Flutes',
    shortLabel: 'Flutes',
    accent: '#6D28D9',
    description: 'Six-lobe sculpted rosette fading smoothly outward.',
  },
  {
    id: 'dune',
    label: 'Dune Swell',
    shortLabel: 'Dune Swell',
    accent: '#A16207',
    description: 'Flowing wind-swept sand dunes with gentle cross-drift.',
  },
];

export function resolveWavePointStyle(
  wp: Pick<WaveSource, 'style'>,
  fallback: AttractorMode
): WavePointStyle {
  return wp.style ?? fallback;
}

export interface WaveStyleDefinition {
  id: WaveStyleId;
  index: number;
  name: string;
  shortName: string;
  description: string;
  defaultAttractorMode: AttractorMode;
  formulaNote: string;
}

export const WAVE_STYLE_DEFINITIONS: WaveStyleDefinition[] = [
  {
    id: 'blank',
    index: 0,
    name: 'Clean Canvas (Points Only)',
    shortName: 'Clean Canvas',
    description:
      'Flat zero-relief starting surface with no background wave—sculpt heights purely by placing and styling your own wave points.',
    defaultAttractorMode: 'gauss',
    formulaNote: 'Custom Field · Flat datum driven strictly by wave points',
  },
  {
    id: 'organic_diagonal',
    index: 1,
    name: 'Organic Diagonal Ridges',
    shortName: 'Diagonal Ridges',
    description:
      'Layered diagonal sine ridges with harmonic cross-modulation for dramatic flowing relief.',
    defaultAttractorMode: 'gauss',
    formulaNote: 'AlphaCAM Style 1 · Dual-axis warped sine ridges',
  },
  {
    id: 'concentric_ripple',
    index: 2,
    name: 'Concentric Ripple / Attractors',
    shortName: 'Concentric Ripple',
    description:
      'Decaying radial wave rings emanating from a central origin or custom focal points.',
    defaultAttractorMode: 'ripple',
    formulaNote: 'AlphaCAM Style 2 · Damped radial cosine ripples',
  },
  {
    id: 'vertical_twist',
    index: 3,
    name: 'Vertical Twist Ribbon',
    shortName: 'Twist Ribbon',
    description:
      'Sculptural vertical ribs with sinusoidal phase twist sweeping smoothly from floor to ceiling.',
    defaultAttractorMode: 'gauss',
    formulaNote: 'AlphaCAM Style 3 · Phase-twisted vertical ribbons',
  },
  {
    id: 'dune_swell',
    index: 4,
    name: 'Dune Swell (Flowing Sand)',
    shortName: 'Dune Swell',
    description:
      'Broad wind-swept harmonic dunes with gentle cross-drift and soft architectural transitions.',
    defaultAttractorMode: 'gauss',
    formulaNote: 'AlphaCAM Style 4 · Low-frequency cross-drifting dunes',
  },
];

export interface WaveSource {
  id: string;
  x: number;           // X coordinate relative to panel center (mm)
  y: number;           // Y coordinate relative to panel center (mm), +Y is up
  intensity: number;   // Wave amplitude / attractor strength (-3.0 to 5.0; negative inverts relief on peak/valley, vortex, crater, flutes)
  wavelength: number;  // Distance between crests (mm), or ring radius for crater
  falloff: number;     // Exponential decay / Gaussian attractor radius (mm)
  phase: number;       // Phase shift in cycles (0.0 to 1.0)
  style?: WavePointStyle; // Optional per-point sculpting style (defaults to global attractorMode)
  angleDeg?: number;   // Optional orientation angle in degrees (-180 to 180) for linear wave / flutes
}

export interface WallParams {
  waveStyle: WaveStyleId; // Active AlphaCAM parametric wave style
  baseWaveStrength: number; // Multiplier for the underlying mathematical wave style (0.0 to 1.5)
  waveDensity: number;  // Spatial frequency / density multiplier for all base wave styles (0.25 to 4.0)
  attractorMode: AttractorMode; // How wavePoints sculpt the surface: Gaussian peaks/valleys or concentric ripples
  wallW: number;        // Panel width in mm
  wallH: number;        // Panel height in mm
  areaW: number;        // Surrounding lake / wave area width in mm (>= wallW)
  areaH: number;        // Surrounding lake / wave area height in mm (>= wallH)
  panelOffsetX: number; // Horizontal offset of panel center inside lake area (mm)
  panelOffsetY: number; // Vertical offset of panel center inside lake area (mm), +Y is up
  panelRotationDeg: number; // Counter-clockwise rotation of panel crop inside lake area (deg, -180 to 180)
  slatThick: number;    // Slat thickness in mm
  slatGap: number;      // Gap between slats in mm
  minDepth: number;     // Minimum relief protrusion depth in mm
  maxDepth: number;     // Maximum relief protrusion depth in mm
  sheetL: number;       // CNC sheet stock length in mm
  sheetW: number;       // CNC sheet stock width in mm
  sheetMargin: number;  // Perimeter margin on sheet in mm
  partGap: number;      // Gap / kerf clearance between nested parts in mm
  freeNesting: boolean; // False = horizontal grain-locked interlocking; True = any angle + flip to maximize yield
  engraveFontHeight: number; // Engraved slat ID font height in mm (DXF & SVG)
  useCleats: boolean;   // Include rear French cleat pockets & rails
  cleatX: number;       // French cleat flat roof width x in mm (default 100)
  cleatDepth: number;   // French cleat pocket depth y in mm (default 30)
  cleatAngle: number;   // French cleat undercut bevel angle a in degrees (default 45)
  cleatClearance: number; // Vertical hang clearance above wall beam at entry opening (mm, default 5)
  wallOffset: number;     // Extra beam thickness adding an air gap between panel back and wall (mm, default 0)
  omitMiddleCleat: boolean; // Omit the middle cleat cut (default true: 2 cuts top & bottom)
  cleatEdgeOffset: number;  // Distance from top/bottom segment edges to outer cleat edge (mm)
  cleatMidOffset: number;   // Distance above half segment height for the middle cut center (mm)
  ridgeSharpness: number; // 0 = smooth cosine ripples, 1 = pinched sculptural ridges
  wavePoints: WaveSource[]; // Custom attractor / concentric ripple centers
}

export interface SavedPresetRecord {
  id: string;
  name: string;
  savedAt: string;      // ISO timestamp
  params: WallParams;
}

export type MaterialFinishId = 'birch' | 'oak' | 'walnut' | 'charcoal';

export interface MaterialFinish {
  id: MaterialFinishId;
  name: string;
  subtitle: string;
  baseColor: string;
  grainColor: string;
  edgeColor: string;
  cleatColor: string;
  roughness: number;
  densityKgM3: number;
}

export const MATERIAL_FINISHES: Record<MaterialFinishId, MaterialFinish> = {
  birch: {
    id: 'birch',
    name: 'Baltic Birch',
    subtitle: '18mm Multi-Ply Veneer',
    baseColor: '#DFC7A7',
    grainColor: '#BE9B6E',
    edgeColor: '#C8A97E',
    cleatColor: '#A88962',
    roughness: 0.62,
    densityKgM3: 680,
  },
  oak: {
    id: 'oak',
    name: 'White Oak',
    subtitle: 'Quarter-Sawn Architectural Timber',
    baseColor: '#C7A274',
    grainColor: '#9A7245',
    edgeColor: '#B28A5B',
    cleatColor: '#8B6840',
    roughness: 0.56,
    densityKgM3: 740,
  },
  walnut: {
    id: 'walnut',
    name: 'American Walnut',
    subtitle: 'Oiled Dark Hardwood',
    baseColor: '#6D4B37',
    grainColor: '#472D1E',
    edgeColor: '#5B3D2B',
    cleatColor: '#8A7E72',
    roughness: 0.48,
    densityKgM3: 640,
  },
  charcoal: {
    id: 'charcoal',
    name: 'Valchromat Black',
    subtitle: 'Through-Dyed Architectural MDF',
    baseColor: '#36373B',
    grainColor: '#25262A',
    edgeColor: '#2E2F33',
    cleatColor: '#9E9B95',
    roughness: 0.72,
    densityKgM3: 780,
  },
};

export const DEFAULT_WAVE_POINTS: WaveSource[] = [
  {
    id: 'wp-1',
    x: -1750,
    y: 420,
    intensity: 2.2,
    wavelength: 950,
    falloff: 2900,
    phase: 0.0,
  },
  {
    id: 'wp-2',
    x: 1350,
    y: -680,
    intensity: 1.8,
    wavelength: 1180,
    falloff: 3200,
    phase: 0.25,
  },
  {
    id: 'wp-3',
    x: 120,
    y: 1650,
    intensity: 1.4,
    wavelength: 820,
    falloff: 2400,
    phase: 0.5,
  },
];

export const DEFAULT_WALL_PARAMS: WallParams = {
  waveStyle: 'organic_diagonal',
  baseWaveStrength: 1.0,
  waveDensity: 1.0,
  attractorMode: 'gauss',
  wallW: 5000,
  wallH: 2400,
  areaW: 8000,
  areaH: 4500,
  panelOffsetX: 0,
  panelOffsetY: 0,
  panelRotationDeg: 0,
  slatThick: 18,
  slatGap: 12,
  minDepth: 50,
  maxDepth: 250,
  sheetL: 2440,
  sheetW: 1220,
  sheetMargin: 15,
  partGap: 14,
  freeNesting: false,
  engraveFontHeight: 28,
  useCleats: true,
  cleatX: 100,
  cleatDepth: 30,
  cleatAngle: 45,
  cleatClearance: 5,
  wallOffset: 0,
  omitMiddleCleat: true,
  cleatEdgeOffset: 250,
  cleatMidOffset: 0,
  ridgeSharpness: 0.0,
  wavePoints: DEFAULT_WAVE_POINTS,
};

export const SCULPTED_RIBBON_4PT_PRESET_NAME = '4-Point Sculpted Ribbon';

export const SCULPTED_RIBBON_4PT_WAVE_POINTS: WaveSource[] = [
  {
    id: 'sr-1',
    x: -3800,
    y: 2100,
    intensity: 2.8,
    wavelength: 1750,
    falloff: 5500,
    phase: 0.15,
  },
  {
    id: 'sr-2',
    x: -2000,
    y: -500,
    intensity: 1.9,
    wavelength: 1650,
    falloff: 2400,
    phase: 0.0,
  },
  {
    id: 'sr-3',
    x: 1800,
    y: -2200,
    intensity: 1.7,
    wavelength: 1600,
    falloff: 3000,
    phase: 0.45,
  },
  {
    id: 'sr-4',
    x: -1200,
    y: 1850,
    intensity: 1.2,
    wavelength: 1400,
    falloff: 2600,
    phase: 0.65,
  },
];

export const SCULPTED_RIBBON_4PT_PARAMS: WallParams = {
  ...DEFAULT_WALL_PARAMS,
  waveStyle: 'concentric_ripple',
  baseWaveStrength: 0.0,
  waveDensity: 1.0,
  attractorMode: 'ripple',
  wallW: 5000,
  wallH: 2400,
  areaW: 11000,
  areaH: 7000,
  panelOffsetX: 0,
  panelOffsetY: 0,
  panelRotationDeg: 0,
  slatThick: 18,
  slatGap: 12,
  minDepth: 48,
  maxDepth: 290,
  ridgeSharpness: 0.48,
  wavePoints: SCULPTED_RIBBON_4PT_WAVE_POINTS,
};

export interface SheetPreset {
  id: string;
  label: string;
  sheetL: number;
  sheetW: number;
}

export const SHEET_PRESETS: SheetPreset[] = [
  { id: '8x4', label: '2440 × 1220 mm (8×4 ft)', sheetL: 2440, sheetW: 1220 },
  { id: '10x4', label: '3050 × 1220 mm (10×4 ft)', sheetL: 3050, sheetW: 1220 },
  { id: 'euro', label: '2500 × 1250 mm (Euro Birch)', sheetL: 2500, sheetW: 1250 },
  { id: 'metric', label: '2400 × 1200 mm (Metric)', sheetL: 2400, sheetW: 1200 },
];

export type Point2D = [number, number];

export interface SlatSegment {
  index: number;
  slat: number;          // 1-based column index
  part: number;          // 1-based vertical split part index
  code: string;          // SLAT-001 or SLAT-001-P1
  yLocal: Float64Array;  // Local length coordinates along slat
  z: Float64Array;       // Front wave relief depth along yLocal
  minZ: number;
  maxZ: number;
  areaMm2: number;       // Exact 2D cut profile area
  perimeterMm: number;   // Exact 2D cut perimeter
  backPts: Point2D[];    // Back edge vertices with French cleat pockets
  engraveYs: number[];   // Y coordinates for front/back engraved IDs
}

export interface NestedSheetItem {
  seg: SlatSegment;
  ox: number;            // X placement origin on sheet (mm)
  oy: number;            // Y placement origin on sheet (mm)
  flipWavyUp: boolean;   // True = wavy front faces +Y, False = vertically flipped across X
  rotationDeg?: number;  // In-plane CCW rotation in degrees (0 when grain-locked; any angle when freeNesting)
  oversized?: boolean;
}

export interface NestedSheet {
  sheetIndex: number;    // 0-based
  items: NestedSheetItem[];
  usedAreaMm2: number;
  utilizationPct: number;
}

export interface WallModelStats {
  totalParts: number;
  numSheets: number;
  averageUtilizationPct: number;
  totalProfileAreaM2: number;
  totalVolumeM3: number;
  totalCutLengthM: number;
  estimatedTriangles: number;
}

export interface WallModelData {
  params: WallParams;
  pitch: number;
  nSlats: number;
  actualW: number;
  xOffset: number;
  usableSheetL: number;
  nSplits: number;
  segH: number;
  ptsPerSeg: number;
  ySegLocal: Float64Array;
  yVals: Float64Array;
  zGrid: Float64Array[]; // zGrid[slatIdx][yIdx]
  rawMinInPanel: number;
  rawMaxInPanel: number;
  cleatFlat: number;
  cleatBevel: number;
  cleatAngle: number;
  beamBottomGap: number;    // Gap below seated wall beam inside notch (mm)
  beamHeightLong: number;   // Wall beam front/long vertical edge height (mm)
  beamHeightShort: number;  // Wall beam back/short vertical edge height against wall (mm)
  totalBeamDepth: number;   // Total wall beam thickness = cleatDepth + wallOffset (mm)
  localCleatYs: number[];
  localEngraveYs: number[];
  cleatYsFull: number[];
  backPtsFull: Point2D[];
  segments: SlatSegment[];
  sheets: NestedSheet[];
  hasOversizedWarning: boolean;
  stats: WallModelStats;
}

export type WorkspaceTab =
  | 'wavestyle'
  | 'wavefield'
  | '3d'
  | 'nesting'
  | 'profiles'
  | 'specs';
export type CameraPreset = 'perspective' | 'front' | 'side' | 'rear' | 'top';

/**
 * Formats a slat segment code for engraving (strips 'SLAT-' prefix and appends 'b'
 * right after the slat number digits when the part is flipped back-side up in nesting).
 */
export function formatEngraveLabel(code: string, isFlipped = false): string {
  const base = code.replace(/^SLAT-/i, '');
  return isFlipped ? base.replace(/^(\d+)/, '$1b') : base;
}
