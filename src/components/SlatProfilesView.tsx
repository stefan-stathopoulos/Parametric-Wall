import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Download, FolderDown, Loader2, Search, X } from 'lucide-react';
import {
  buildIndividualProfilesZip,
  buildProfilesDxf,
  buildSingleSegmentDxf,
  triggerDownload,
} from '../cad/exporters';
import {
  formatEngraveLabel,
  SlatSegment,
  WallModelData,
  WallParams,
} from '../cad/types';

interface SlatProfilesViewProps {
  model: WallModelData;
  selectedSegmentIndex: number;
  onSelectSegmentIndex: (index: number) => void;
  onChangeParams: (patch: Partial<WallParams>) => void;
  onOpenAssemblyGuide: () => void;
}

function splitSlatCode(code: string): { prefix: string; numPart: string } {
  const match = code.match(/^(SLAT-)(.*)$/i);
  if (match) {
    return { prefix: match[1], numPart: match[2] };
  }
  return { prefix: '', numPart: code };
}

function buildProfilePath(seg: SlatSegment, viewHeightMm: number, step = 1): string {
  const toY = (z: number) => viewHeightMm - z;
  const parts: string[] = [];
  for (let i = 0; i < seg.backPts.length; i++) {
    const [by, bz] = seg.backPts[i];
    parts.push(`${i === 0 ? 'M' : 'L'}${by.toFixed(1)},${toY(bz).toFixed(1)}`);
  }
  for (let idx = seg.yLocal.length - 1; idx >= 0; idx -= step) {
    parts.push(
      `L${seg.yLocal[idx].toFixed(1)},${toY(seg.z[idx]).toFixed(1)}`
    );
  }
  if (step > 1) {
    parts.push(`L${seg.yLocal[0].toFixed(1)},${toY(seg.z[0]).toFixed(1)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

export const SlatProfilesView: React.FC<SlatProfilesViewProps> = ({
  model,
  selectedSegmentIndex,
  onSelectSegmentIndex,
  onChangeParams,
  onOpenAssemblyGuide,
}) => {
  const [compareNeighbors, setCompareNeighbors] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isZipping, setIsZipping] = useState(false);
  const activeItemRef = useRef<HTMLButtonElement | null>(null);
  const engraveFontHeight = model.params.engraveFontHeight;
  const [fontDraft, setFontDraft] = useState(String(Math.round(engraveFontHeight)));

  useEffect(() => {
    setFontDraft(String(Math.round(engraveFontHeight)));
  }, [engraveFontHeight]);

  const commitFontHeight = (raw: string) => {
    const parsed = parseFloat(raw);
    if (Number.isNaN(parsed)) {
      setFontDraft(String(Math.round(engraveFontHeight)));
      return;
    }
    const clamped = Math.max(6, Math.min(120, Math.round(parsed)));
    setFontDraft(String(clamped));
    if (clamped !== Math.round(engraveFontHeight)) {
      onChangeParams({ engraveFontHeight: clamped });
    }
  };

  const safeIdx = Math.max(
    0,
    Math.min(selectedSegmentIndex, model.segments.length - 1)
  );
  const seg = model.segments[safeIdx];
  const prevSeg = safeIdx > 0 ? model.segments[safeIdx - 1] : null;
  const nextSeg =
    safeIdx < model.segments.length - 1 ? model.segments[safeIdx + 1] : null;

  // Map every segment code to its assigned 1-based sheet number and whether it is flipped in nesting
  const nestingInfoByCode = useMemo(() => {
    const map = new Map<string, { sheetNum: number; isFlipped: boolean }>();
    for (const s of model.sheets) {
      const sheetNum = s.sheetIndex + 1;
      for (const it of s.items) {
        map.set(it.seg.code, { sheetNum, isFlipped: !it.flipWavyUp });
      }
    }
    return map;
  }, [model.sheets]);

  const filteredSegments = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    if (!q) return model.segments;
    return model.segments.filter((s) => s.code.toUpperCase().includes(q));
  }, [model.segments, searchQuery]);

  // Keep active slat visible in the left vertical list
  useEffect(() => {
    activeItemRef.current?.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [safeIdx]);

  // Build neighbor strip: up to 3 slats before and 3 slats after the selected slat
  const neighborSegments = useMemo(() => {
    const total = model.segments.length;
    const radius = 3;
    let start = Math.max(0, safeIdx - radius);
    let end = Math.min(total - 1, safeIdx + radius);
    // Keep window balanced up to 7 items near edges if enough slats exist
    const targetCount = Math.min(7, total);
    if (end - start + 1 < targetCount) {
      if (start === 0) {
        end = Math.min(total - 1, start + targetCount - 1);
      } else if (end === total - 1) {
        start = Math.max(0, end - targetCount + 1);
      }
    }
    return model.segments.slice(start, end + 1);
  }, [model.segments, safeIdx]);

  const segLen = seg.yLocal[seg.yLocal.length - 1];
  const viewH = Math.max(model.params.maxDepth + 70, 260);
  const padX = Math.max(100, segLen * 0.045);
  const padTop = 126;
  const padBottom = 130;
  const maxDepthAcrossWall = model.params.maxDepth;

  // Locate peak & valley points along the selected segment
  const { peakPoint, valleyPoint } = useMemo(() => {
    let maxIdx = 0;
    let minIdx = 0;
    for (let i = 1; i < seg.z.length; i++) {
      if (seg.z[i] > seg.z[maxIdx]) maxIdx = i;
      if (seg.z[i] < seg.z[minIdx]) minIdx = i;
    }
    return {
      peakPoint: { y: seg.yLocal[maxIdx], z: seg.z[maxIdx] },
      valleyPoint: { y: seg.yLocal[minIdx], z: seg.z[minIdx] },
    };
  }, [seg]);

  const segNestInfo = nestingInfoByCode.get(seg.code);
  const assignedSheetNumber = segNestInfo?.sheetNum ?? 1;
  const isSegFlipped = segNestInfo?.isFlipped ?? false;
  const { prefix: segPrefix, numPart: segNumPart } = splitSlatCode(seg.code);

  const handleDownloadCurrentSlat = () => {
    const dxf = buildSingleSegmentDxf(model, safeIdx);
    const fname = `${seg.code}.dxf`;
    triggerDownload(new Blob([dxf], { type: 'application/dxf' }), fname);
  };

  const handleDownloadSeparateZip = async () => {
    if (isZipping) return;
    setIsZipping(true);
    try {
      const { blob, filename } = await buildIndividualProfilesZip(model);
      triggerDownload(blob, filename);
    } finally {
      setIsZipping(false);
    }
  };

  const handleDownloadProfiles = () => {
    const dxf = buildProfilesDxf(model);
    const fname = `parametric_wave_profiles_${Math.round(model.params.wallW)}x${Math.round(model.params.wallH)}mm_${model.segments.length}pcs.dxf`;
    triggerDownload(new Blob([dxf], { type: 'application/dxf' }), fname);
  };

  return (
    <div className="h-full w-full flex bg-[#F4F4F1] text-zinc-900 overflow-hidden">
      {/* Left Vertical List of All Slats */}
      <aside className="w-64 shrink-0 border-r border-zinc-200 bg-white flex flex-col">
        <div className="px-4 py-3.5 border-b border-zinc-200">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-zinc-900">All Slats</h2>
            <span className="text-xs font-mono tabular-nums text-zinc-500">
              {model.segments.length} pcs
            </span>
          </div>
          <div className="relative mt-2.5">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter slat ID..."
              aria-label="Filter slats by code"
              className="w-full pl-8 pr-7 py-1.5 text-xs font-mono bg-zinc-50 border border-zinc-200 rounded-md text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-amber-600 focus:bg-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter"
                className="p-0.5 text-zinc-400 hover:text-zinc-700 absolute right-1.5 top-1/2 -translate-y-1/2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
          {filteredSegments.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-zinc-500">
              No slats match “{searchQuery}”.
            </div>
          ) : (
            filteredSegments.map((s) => {
              const isSelected = s.index === safeIdx;
              const sInfo = nestingInfoByCode.get(s.code);
              const sSheet = sInfo?.sheetNum ?? 1;
              const sFlipped = sInfo?.isFlipped ?? false;
              const { prefix: sPrefix, numPart: sNumPart } = splitSlatCode(s.code);
              const depthPct = Math.min(100, (s.maxZ / maxDepthAcrossWall) * 100);
              return (
                <button
                  key={s.code}
                  ref={isSelected ? activeItemRef : null}
                  type="button"
                  onClick={() => onSelectSegmentIndex(s.index)}
                  className={`w-full text-left px-4 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-600 ${
                    isSelected
                      ? 'bg-zinc-900 text-white'
                      : 'bg-white text-zinc-900 hover:bg-zinc-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold tabular-nums">
                      <span>{sPrefix}</span>
                      <span
                        className={
                          sFlipped
                            ? isSelected
                              ? 'text-red-400'
                              : 'text-red-600'
                            : ''
                        }
                      >
                        {sNumPart}
                      </span>
                    </span>
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        isSelected ? 'text-amber-300' : 'text-zinc-500'
                      }`}
                    >
                      {s.maxZ.toFixed(0)} mm
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-mono tabular-nums ${
                        isSelected ? 'text-zinc-300' : 'text-zinc-400'
                      }`}
                    >
                      Col {s.slat} · Sheet {String(sSheet).padStart(2, '0')}
                    </span>
                    <div
                      className={`w-16 h-1 rounded-full overflow-hidden shrink-0 ${
                        isSelected ? 'bg-zinc-700' : 'bg-zinc-100'
                      }`}
                    >
                      <div
                        className={`h-full rounded-full ${
                          isSelected ? 'bg-amber-400' : 'bg-zinc-500'
                        }`}
                        style={{ width: `${depthPct}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Right Column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Profile Navigation Bar */}
        <div className="px-6 py-3 bg-white border-b border-zinc-200 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex items-center border border-zinc-200 rounded-md overflow-hidden bg-white">
              <button
                type="button"
                disabled={safeIdx <= 0}
                onClick={() => onSelectSegmentIndex(Math.max(0, safeIdx - 1))}
                aria-label="Previous slat profile"
                className="p-2 text-zinc-700 hover:bg-zinc-50 disabled:opacity-35"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 py-1.5 text-xs font-mono font-semibold tabular-nums text-zinc-900 border-x border-zinc-200 min-w-[110px] text-center">
                <span>{segPrefix}</span>
                <span className={isSegFlipped ? 'text-red-600' : 'text-zinc-900'}>
                  {segNumPart}
                </span>
              </span>
              <button
                type="button"
                disabled={safeIdx >= model.segments.length - 1}
                onClick={() =>
                  onSelectSegmentIndex(
                    Math.min(model.segments.length - 1, safeIdx + 1)
                  )
                }
                aria-label="Next slat profile"
                className="p-2 text-zinc-700 hover:bg-zinc-50 disabled:opacity-35"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-zinc-500">
              <span>
                Part {safeIdx + 1} / {model.segments.length}
              </span>
              <span aria-hidden="true">·</span>
              <span>Column {seg.slat}</span>
              {model.nSplits > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Split P{seg.part}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>Sheet {String(assignedSheetNumber).padStart(2, '0')}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-zinc-600 whitespace-nowrap">
              <input
                type="number"
                min={6}
                max={120}
                step={1}
                value={fontDraft}
                onChange={(e) => {
                  const raw = e.target.value;
                  setFontDraft(raw);
                  const parsed = parseFloat(raw);
                  if (!Number.isNaN(parsed) && parsed >= 6 && parsed <= 120) {
                    onChangeParams({ engraveFontHeight: Math.round(parsed) });
                  }
                }}
                onBlur={() => commitFontHeight(fontDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitFontHeight(fontDraft);
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    setFontDraft(String(Math.round(engraveFontHeight)));
                    e.currentTarget.blur();
                  }
                }}
                aria-label="Engrave font height in mm"
                title="Engraved number font height (6–120 mm)"
                className="w-12 px-1 py-0.5 text-right text-xs font-mono font-semibold tabular-nums text-zinc-900 bg-zinc-50 border border-zinc-200 rounded hover:border-zinc-400 focus:border-amber-600 focus:bg-white focus:outline-none"
              />
              <span>mm font</span>
            </label>

            <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-md">
              <button
                type="button"
                onClick={() => setCompareNeighbors((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  compareNeighbors
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Compare ±1 Slat
              </button>
              <button
                type="button"
                onClick={() => setShowDimensions((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showDimensions
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Dimensions
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenAssemblyGuide}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 border border-zinc-200 rounded-md transition-colors whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5 text-amber-700" />
              Assembly Guide
            </button>

            <button
              type="button"
              onClick={handleDownloadCurrentSlat}
              title={`Download ${seg.code} as an individual DXF file`}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {seg.code} DXF
            </button>

            <button
              type="button"
              onClick={handleDownloadSeparateZip}
              disabled={isZipping}
              title={`Download all ${model.segments.length} slats as separate DXF files inside one ZIP archive`}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              {isZipping ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FolderDown className="w-3.5 h-3.5" />
              )}
              {isZipping ? 'Packing…' : 'All Separate (ZIP)'}
            </button>

            <button
              type="button"
              onClick={handleDownloadProfiles}
              title={`Download all ${model.segments.length} slats stacked inside a single DXF file`}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              All in One DXF
            </button>
          </div>
        </div>

        {/* Scrollable Drafting Sheet + Neighbor Strip + Elevation Scrubber */}
        <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center gap-5 bg-[#EEEDE9]">
          {/* Primary Drafting Card */}
          <div className="w-full max-w-5xl bg-white border border-zinc-200 shadow-xs p-5">
            <svg
              viewBox={`${-padX} ${-padTop} ${segLen + padX * 2} ${viewH + padTop + padBottom}`}
              className="w-full h-auto block max-h-[420px]"
              role="img"
              aria-label={`CNC cutting profile for ${seg.code}`}
            >
              <defs>
                <pattern
                  id="profileGrid50"
                  width="50"
                  height="50"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 50 0 L 0 0 0 50"
                    fill="none"
                    stroke="#F1F1EE"
                    strokeWidth="1.2"
                  />
                </pattern>
              </defs>

              {/* Large Slat ID Header Label inside SVG */}
              <text
                x={0}
                y={-76}
                textAnchor="start"
                fontFamily="JetBrains Mono, monospace"
                fontSize="44"
                fontWeight="700"
              >
                <tspan fill="#18181B">{segPrefix}</tspan>
                <tspan fill={isSegFlipped ? '#DC2626' : '#18181B'}>
                  {segNumPart}
                </tspan>
                {isSegFlipped && (
                  <tspan fill="#DC2626" fontSize="24" fontWeight="600" dx="14">
                    Flipped
                  </tspan>
                )}
              </text>

              {/* Drafting Backdrop */}
              <rect
                x={0}
                y={0}
                width={segLen}
                height={viewH}
                fill="url(#profileGrid50)"
                stroke="#E4E4E0"
                strokeWidth="1.5"
              />

              {/* Min / Max Relief Reference Lines */}
              {showDimensions && (
                <g strokeDasharray="8 8" strokeWidth="1.5">
                  <line
                    x1={0}
                    y1={viewH - model.params.maxDepth}
                    x2={segLen}
                    y2={viewH - model.params.maxDepth}
                    stroke="#D4D4D8"
                  />
                  <line
                    x1={0}
                    y1={viewH - model.params.minDepth}
                    x2={segLen}
                    y2={viewH - model.params.minDepth}
                    stroke="#D4D4D8"
                  />
                </g>
              )}

              {/* Neighbor Ghost Comparison */}
              {compareNeighbors && prevSeg && prevSeg.part === seg.part && (
                <path
                  d={buildProfilePath(prevSeg, viewH)}
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth="2"
                  strokeDasharray="10 7"
                  opacity="0.55"
                />
              )}
              {compareNeighbors && nextSeg && nextSeg.part === seg.part && (
                <path
                  d={buildProfilePath(nextSeg, viewH)}
                  fill="none"
                  stroke="#B45309"
                  strokeWidth="2"
                  strokeDasharray="6 6"
                  opacity="0.45"
                />
              )}

              {/* Primary Slat Cutting Profile */}
              <path
                d={buildProfilePath(seg, viewH)}
                fill="#EADEC9"
                fillOpacity="0.82"
                stroke="#18181B"
                strokeWidth="3.2"
                strokeLinejoin="round"
              />

              {/* Engraved Slat IDs (top & bottom, single ENGRAVE layer) */}
              {seg.engraveYs.map((ey, idx) => {
                const label = formatEngraveLabel(seg.code, false);
                const fontSize = Math.max(6, Math.min(120, engraveFontHeight));
                const edgeOffset = Math.max(
                  22,
                  Math.round(model.params.minDepth * 0.56)
                );
                return (
                  <text
                    key={idx}
                    x={ey}
                    y={viewH - edgeOffset}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={fontSize}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                    fill="#15803D"
                  >
                    {label}
                  </text>
                );
              })}

              {/* Peak & Valley Callouts + French Cleat Pocket Callouts */}
              {showDimensions && (
                <g fontFamily="JetBrains Mono, monospace">
                  <circle
                    cx={peakPoint.y}
                    cy={viewH - peakPoint.z}
                    r="6"
                    fill="#B45309"
                  />
                  <line
                    x1={peakPoint.y}
                    y1={viewH - peakPoint.z}
                    x2={peakPoint.y}
                    y2={-10}
                    stroke="#B45309"
                    strokeWidth="1.5"
                  />
                  <text
                    x={peakPoint.y}
                    y={-16}
                    textAnchor="middle"
                    fontSize="44"
                    fontWeight="600"
                    fill="#92400E"
                  >
                    Peak {peakPoint.z.toFixed(1)} mm @ Y={peakPoint.y.toFixed(0)}
                  </text>

                  <circle
                    cx={valleyPoint.y}
                    cy={viewH - valleyPoint.z}
                    r="5"
                    fill="#3F3F46"
                  />
                  <text
                    x={valleyPoint.y}
                    y={viewH - valleyPoint.z - 22}
                    textAnchor="middle"
                    fontSize="36"
                    fill="#3F3F46"
                  >
                    Min {valleyPoint.z.toFixed(1)} mm
                  </text>

                  {model.params.useCleats && model.params.wallOffset > 0 && (
                    <line
                      x1={0}
                      y1={viewH + model.params.wallOffset}
                      x2={segLen}
                      y2={viewH + model.params.wallOffset}
                      stroke="#71717A"
                      strokeWidth="1.5"
                      strokeDasharray="10 6"
                    />
                  )}

                  {model.params.useCleats &&
                    model.localCleatYs.map((cy, idx) => {
                      const cx = cy + model.cleatFlat * 0.5;
                      const cDepth = model.params.cleatDepth;
                      const cOff = model.params.wallOffset;
                      const cFlat = model.cleatFlat;
                      const cBevel = Math.max(0, Math.min(model.cleatBevel, cFlat - 2));
                      const cClear = model.beamBottomGap;
                      const beamPoints =
                        cOff > 0
                          ? [
                              `${(cy + cClear).toFixed(1)},${(viewH + cOff).toFixed(1)}`,
                              `${(cy + cClear).toFixed(1)},${(viewH - cDepth).toFixed(1)}`,
                              `${(cy + cFlat).toFixed(1)},${(viewH - cDepth).toFixed(1)}`,
                              `${(cy + cFlat - cBevel).toFixed(1)},${viewH.toFixed(1)}`,
                              `${(cy + cFlat - cBevel).toFixed(1)},${(viewH + cOff).toFixed(1)}`,
                            ].join(' ')
                          : [
                              `${(cy + cClear).toFixed(1)},${viewH.toFixed(1)}`,
                              `${(cy + cClear).toFixed(1)},${(viewH - cDepth).toFixed(1)}`,
                              `${(cy + cFlat).toFixed(1)},${(viewH - cDepth).toFixed(1)}`,
                              `${(cy + cFlat - cBevel).toFixed(1)},${viewH.toFixed(1)}`,
                            ].join(' ');
                      return (
                        <g key={idx}>
                          <polygon
                            points={beamPoints}
                            fill="#DC2626"
                            fillOpacity="0.28"
                            stroke="#DC2626"
                            strokeWidth="2"
                            strokeLinejoin="round"
                          />
                          <line
                            x1={cx}
                            y1={viewH + cOff}
                            x2={cx}
                            y2={viewH + cOff + 22}
                            stroke="#2563EB"
                            strokeWidth="1.5"
                          />
                          <text
                            x={cx}
                            y={viewH + cOff + 54}
                            textAnchor="middle"
                            fontSize="36"
                            fill="#1D4ED8"
                          >
                            Cleat {Math.round(cy)}mm
                          </text>
                        </g>
                      );
                    })}

                  <line
                    x1={0}
                    y1={viewH + 114}
                    x2={segLen}
                    y2={viewH + 114}
                    stroke="#52525B"
                    strokeWidth="2"
                  />
                  <line
                    x1={0}
                    y1={viewH + 98}
                    x2={0}
                    y2={viewH + 126}
                    stroke="#52525B"
                    strokeWidth="2"
                  />
                  <line
                    x1={segLen}
                    y1={viewH + 98}
                    x2={segLen}
                    y2={viewH + 126}
                    stroke="#52525B"
                    strokeWidth="2"
                  />
                  <text
                    x={segLen / 2}
                    y={viewH + 104}
                    textAnchor="middle"
                    fontSize="44"
                    fill="#3F3F46"
                  >
                    {segLen.toFixed(1)} mm Segment Length
                  </text>

                  <text
                    x={-16}
                    y={viewH}
                    textAnchor="end"
                    dominantBaseline="central"
                    fontSize="18"
                    fill="#52525B"
                  >
                    0
                  </text>
                  <text
                    x={-16}
                    y={viewH - model.params.maxDepth}
                    textAnchor="end"
                    dominantBaseline="central"
                    fontSize="18"
                    fill="#52525B"
                  >
                    {Math.round(model.params.maxDepth)}
                  </text>
                </g>
              )}
            </svg>

            {/* Compact Metric Strip */}
            <div className="mt-4 pt-4 border-t border-zinc-100 grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
              <div>
                <div className="text-zinc-500">Peak Protrusion</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900">
                  {seg.maxZ.toFixed(1)} mm
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Minimum Depth</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900">
                  {seg.minZ.toFixed(1)} mm
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Profile Area</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900">
                  {(seg.areaMm2 / 1e4).toFixed(1)} dm²
                </div>
              </div>
              <div>
                <div className="text-zinc-500">CNC Cut Perimeter</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900">
                  {(seg.perimeterMm / 1000).toFixed(2)} m
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Rear Cleat Pockets</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900">
                  {model.params.useCleats
                    ? `${model.localCleatYs.length} × ${Math.round(model.params.cleatX)}×${Math.round(model.params.cleatDepth)}mm @ ${Math.round(model.params.cleatAngle)}°`
                    : 'Disabled'}
                </div>
              </div>
            </div>
          </div>

          {/* Neighboring Slats Small Preview Strip (±3 Slats) */}
          <div className="w-full max-w-5xl bg-white border border-zinc-200 px-5 py-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-zinc-700">
                Adjacent Slat Profiles (±3 Neighbors)
              </span>
              <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                Click any profile to preview in center
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
              {neighborSegments.map((ns) => {
                const isActive = ns.index === safeIdx;
                const nFlipped = nestingInfoByCode.get(ns.code)?.isFlipped ?? false;
                const { prefix: nPrefix, numPart: nNumPart } = splitSlatCode(ns.code);
                const nLen = ns.yLocal[ns.yLocal.length - 1];
                const miniH = Math.max(model.params.maxDepth + 30, 220);
                return (
                  <button
                    key={ns.code}
                    type="button"
                    onClick={() => onSelectSegmentIndex(ns.index)}
                    className={`flex flex-col p-2.5 rounded-md border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
                      isActive
                        ? 'border-amber-600 bg-amber-50/70'
                        : 'border-zinc-200 bg-zinc-50/50 hover:border-zinc-400 hover:bg-white'
                    }`}
                  >
                    <svg
                      viewBox={`-30 -20 ${nLen + 60} ${miniH + 40}`}
                      className="w-full h-11 block"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path
                        d={buildProfilePath(ns, miniH, 4)}
                        fill={isActive ? '#FCD34D' : '#E5D8C0'}
                        fillOpacity={isActive ? 0.7 : 0.85}
                        stroke={isActive ? '#B45309' : '#3F3F46'}
                        strokeWidth={isActive ? '12' : '8'}
                        strokeLinejoin="round"
                      />
                    </svg>
                    <div className="mt-2 flex items-baseline justify-between gap-1 w-full">
                      <span
                        className={`text-[10px] font-mono font-semibold truncate ${
                          isActive ? 'text-amber-900' : 'text-zinc-800'
                        }`}
                      >
                        <span>{nPrefix}</span>
                        <span className={nFlipped ? 'text-red-600' : ''}>
                          {nNumPart}
                        </span>
                      </span>
                      <span
                        className={`text-[10px] font-mono tabular-nums shrink-0 ${
                          isActive ? 'text-amber-700' : 'text-zinc-500'
                        }`}
                      >
                        {ns.maxZ.toFixed(0)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Wall-Width Slat Scrubber Strip */}
          <div className="w-full max-w-5xl bg-white border border-zinc-200 px-5 py-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-zinc-700">
                Select Slat Across Wall Elevation
              </span>
              <span className="text-xs font-mono tabular-nums text-zinc-500">
                <span className="text-zinc-900 font-semibold">{segPrefix}</span>
                <span
                  className={
                    isSegFlipped
                      ? 'text-red-600 font-semibold'
                      : 'text-zinc-900 font-semibold'
                  }
                >
                  {segNumPart}
                </span>{' '}
                ({safeIdx + 1} of {model.segments.length})
              </span>
            </div>
            <div
              className="h-12 flex items-end gap-[2px] cursor-pointer"
              role="list"
              aria-label="Slat elevation scrubber"
            >
              {model.segments.map((s) => {
                const isActive = s.index === safeIdx;
                const pct = Math.max(15, (s.maxZ / maxDepthAcrossWall) * 100);
                return (
                  <button
                    key={s.code}
                    type="button"
                    title={`${s.code}: max ${s.maxZ.toFixed(1)} mm`}
                    onClick={() => onSelectSegmentIndex(s.index)}
                    className={`flex-1 min-w-[2px] rounded-t-[1px] transition-colors ${
                      isActive
                        ? 'bg-amber-600'
                        : 'bg-zinc-300 hover:bg-zinc-600'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                );
              })}
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0, model.segments.length - 1)}
              value={safeIdx}
              onChange={(e) => onSelectSegmentIndex(Number(e.target.value))}
              aria-label="Scrub slat index"
              className="cad-slider w-full mt-3"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
