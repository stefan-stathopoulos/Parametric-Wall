import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookmarkPlus,
  Check,
  Download,
  Layers,
  RotateCcw,
  Trash2,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react';
import {
  buildIndividualSheetDxf,
  buildMasterNestingDxf,
  triggerDownload,
} from '../cad/exporters';
import { transformNestedPoint } from '../cad/parametricEngine';
import {
  formatEngraveLabel,
  NestedSheetItem,
  SHEET_PRESETS,
  SheetPreset,
  WallModelData,
  WallParams,
} from '../cad/types';

interface SheetNestingViewProps {
  model: WallModelData;
  onChangeParams: (patch: Partial<WallParams>) => void;
  onInspectSegment: (segmentIndex: number) => void;
  customSheetPresets: SheetPreset[];
  onChangeCustomSheetPresets: (next: SheetPreset[]) => void;
}

function buildItemSvgPath(item: NestedSheetItem, sheetW: number): string {
  const { seg, ox, oy, flipWavyUp } = item;
  const rotDeg = item.rotationDeg ?? 0;
  const { yLocal, z, backPts, maxZ } = seg;
  const parts: string[] = [];

  // Map CAD Y (0 at bottom, sheetW at top) to SVG Y (0 at top, sheetW at bottom)
  const toSvgY = (cadY: number) => sheetW - cadY;

  for (let i = 0; i < backPts.length; i++) {
    const [by, bz] = backPts[i];
    const [wx, wy] = transformNestedPoint(by, bz, ox, oy, maxZ, flipWavyUp, rotDeg);
    const cmd = i === 0 ? 'M' : 'L';
    parts.push(`${cmd}${wx.toFixed(1)},${toSvgY(wy).toFixed(1)}`);
  }
  for (let idx = yLocal.length - 1; idx >= 0; idx -= 2) {
    const [wx, wy] = transformNestedPoint(
      yLocal[idx],
      z[idx],
      ox,
      oy,
      maxZ,
      flipWavyUp,
      rotDeg
    );
    parts.push(`L${wx.toFixed(1)},${toSvgY(wy).toFixed(1)}`);
  }
  // Ensure idx 0 is included
  const [x0, y0] = transformNestedPoint(
    yLocal[0],
    z[0],
    ox,
    oy,
    maxZ,
    flipWavyUp,
    rotDeg
  );
  parts.push(`L${x0.toFixed(1)},${toSvgY(y0).toFixed(1)}`);
  parts.push('Z');
  return parts.join(' ');
}

export const SheetNestingView: React.FC<SheetNestingViewProps> = ({
  model,
  onChangeParams,
  onInspectSegment,
  customSheetPresets,
  onChangeCustomSheetPresets,
}) => {
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [selectedPartCode, setSelectedPartCode] = useState<string | null>(null);
  const [hoveredPartCode, setHoveredPartCode] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [showMargins, setShowMargins] = useState(true);
  const [showEngraving, setShowEngraving] = useState(true);
  const [showOrientationTint, setShowOrientationTint] = useState(true);
  const viewportRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });

  const handleResetZoom = () => {
    setZoom(1);
    const el = viewportRef.current;
    if (el) {
      el.scrollLeft = 0;
      el.scrollTop = 0;
    }
  };

  const handlePanPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1 || e.button !== 0) return;
    const el = viewportRef.current;
    if (!el) return;
    panStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      moved: false,
    };
    suppressClickRef.current = false;

    const handleMove = (ev: PointerEvent) => {
      const state = panStateRef.current;
      const vp = viewportRef.current;
      if (!state || !vp) return;
      const dx = ev.clientX - state.startX;
      const dy = ev.clientY - state.startY;
      if (!state.moved && Math.hypot(dx, dy) > 4) {
        state.moved = true;
        suppressClickRef.current = true;
        setIsPanning(true);
      }
      if (state.moved) {
        vp.scrollLeft = state.scrollLeft - dx;
        vp.scrollTop = state.scrollTop - dy;
      }
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      panStateRef.current = null;
      setIsPanning(false);
      // Allow the immediate click event (if any) to see suppressClickRef, then reset it
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const style = window.getComputedStyle(el);
      const padX =
        parseFloat(style.paddingLeft || '0') +
        parseFloat(style.paddingRight || '0');
      const padY =
        parseFloat(style.paddingTop || '0') +
        parseFloat(style.paddingBottom || '0');
      setViewportSize({
        w: Math.max(0, el.clientWidth - padX),
        h: Math.max(0, el.clientHeight - padY),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const safeSheetIdx = Math.min(selectedSheetIdx, Math.max(0, model.sheets.length - 1));
  const activeSheet = model.sheets[safeSheetIdx];
  const { sheetL, sheetW, sheetMargin, partGap, engraveFontHeight } = model.params;
  const [sheetLDraft, setSheetLDraft] = useState(String(Math.round(sheetL)));
  const [sheetWDraft, setSheetWDraft] = useState(String(Math.round(sheetW)));
  const [fontDraft, setFontDraft] = useState(String(Math.round(engraveFontHeight)));

  useEffect(() => {
    setSheetLDraft(String(Math.round(sheetL)));
  }, [sheetL]);

  useEffect(() => {
    setSheetWDraft(String(Math.round(sheetW)));
  }, [sheetW]);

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

  const commitSheetL = (raw: string) => {
    const parsed = parseFloat(raw);
    if (Number.isNaN(parsed)) {
      setSheetLDraft(String(Math.round(sheetL)));
      return;
    }
    const clamped = Math.max(600, Math.min(4500, Math.round(parsed)));
    setSheetLDraft(String(clamped));
    if (clamped !== Math.round(sheetL)) {
      onChangeParams({ sheetL: clamped });
    }
  };

  const commitSheetW = (raw: string) => {
    const parsed = parseFloat(raw);
    if (Number.isNaN(parsed)) {
      setSheetWDraft(String(Math.round(sheetW)));
      return;
    }
    const clamped = Math.max(400, Math.min(2500, Math.round(parsed)));
    setSheetWDraft(String(clamped));
    if (clamped !== Math.round(sheetW)) {
      onChangeParams({ sheetW: clamped });
    }
  };

  const [justStored, setJustStored] = useState(false);

  const allSheetPresets = useMemo(
    () => [...SHEET_PRESETS, ...customSheetPresets],
    [customSheetPresets]
  );

  const pendingL = useMemo(() => {
    const parsed = parseFloat(sheetLDraft);
    return Number.isNaN(parsed)
      ? Math.round(sheetL)
      : Math.max(600, Math.min(4500, Math.round(parsed)));
  }, [sheetLDraft, sheetL]);

  const pendingW = useMemo(() => {
    const parsed = parseFloat(sheetWDraft);
    return Number.isNaN(parsed)
      ? Math.round(sheetW)
      : Math.max(400, Math.min(2500, Math.round(parsed)));
  }, [sheetWDraft, sheetW]);

  const matchedPreset = useMemo(
    () =>
      allSheetPresets.find(
        (p) => p.sheetL === pendingL && p.sheetW === pendingW
      ) ?? null,
    [allSheetPresets, pendingL, pendingW]
  );

  const isSelectedCustomPreset = useMemo(
    () =>
      matchedPreset !== null &&
      customSheetPresets.some((p) => p.id === matchedPreset.id),
    [matchedPreset, customSheetPresets]
  );

  const handleStorePanelSize = () => {
    const clampedL = pendingL;
    const clampedW = pendingW;
    setSheetLDraft(String(clampedL));
    setSheetWDraft(String(clampedW));
    if (clampedL !== Math.round(sheetL) || clampedW !== Math.round(sheetW)) {
      onChangeParams({ sheetL: clampedL, sheetW: clampedW });
    }
    const exists = allSheetPresets.some(
      (p) => p.sheetL === clampedL && p.sheetW === clampedW
    );
    if (exists) return;
    const nextPreset: SheetPreset = {
      id: `custom-${clampedL}x${clampedW}-${Date.now()}`,
      label: `${clampedL} × ${clampedW} mm (Saved)`,
      sheetL: clampedL,
      sheetW: clampedW,
    };
    onChangeCustomSheetPresets([...customSheetPresets, nextPreset]);
    setJustStored(true);
    window.setTimeout(() => setJustStored(false), 1400);
  };

  const handleRemoveCustomPreset = () => {
    if (!matchedPreset || !isSelectedCustomPreset) return;
    onChangeCustomSheetPresets(
      customSheetPresets.filter((p) => p.id !== matchedPreset.id)
    );
  };

  const renderedItems = useMemo(() => {
    if (!activeSheet) return [];
    return activeSheet.items.map((item) => ({
      item,
      pathD: buildItemSvgPath(item, sheetW),
    }));
  }, [activeSheet, sheetW]);

  const activePartItem = useMemo(() => {
    if (!activeSheet) return null;
    const targetCode = hoveredPartCode || selectedPartCode;
    if (!targetCode) return null;
    return activeSheet.items.find((it) => it.seg.code === targetCode) || null;
  }, [activeSheet, hoveredPartCode, selectedPartCode]);

  const handleDownloadCurrentSheet = () => {
    const dxf = buildIndividualSheetDxf(model, safeSheetIdx);
    const numSheets = model.sheets.length;
    const fname = `sheet_${String(safeSheetIdx + 1).padStart(2, '0')}_of_${String(numSheets).padStart(2, '0')}_${Math.round(sheetL)}x${Math.round(sheetW)}mm.dxf`;
    triggerDownload(new Blob([dxf], { type: 'application/dxf' }), fname);
  };

  const handleDownloadMasterNest = () => {
    const dxf = buildMasterNestingDxf(model);
    const fname = `nesting_layout_${Math.round(sheetL)}x${Math.round(sheetW)}mm_${model.sheets.length}_sheets.dxf`;
    triggerDownload(new Blob([dxf], { type: 'application/dxf' }), fname);
  };

  const pad = 95;
  const vbW = sheetL + pad * 2;
  const vbH = sheetW + pad * 2;

  return (
    <div className="h-full w-full flex bg-[#F4F4F1] text-zinc-900 overflow-hidden">
      {/* Left Sheet Manifest Column */}
      <aside className="w-72 shrink-0 border-r border-zinc-200 bg-white flex flex-col">
        <div className="px-5 py-4 border-b border-zinc-200">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-zinc-900">
              Nested CNC Sheets
            </h2>
            <span className="text-xs font-mono tabular-nums text-zinc-500">
              {model.sheets.length} total
            </span>
          </div>
          <div className="mt-2.5 flex items-center gap-1.5">
            <select
              value={matchedPreset ? matchedPreset.id : '__custom__'}
              onChange={(e) => {
                const chosen = allSheetPresets.find((p) => p.id === e.target.value);
                if (chosen) {
                  setSheetLDraft(String(chosen.sheetL));
                  setSheetWDraft(String(chosen.sheetW));
                  onChangeParams({ sheetL: chosen.sheetL, sheetW: chosen.sheetW });
                }
              }}
              aria-label="Select panel size preset"
              className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono text-zinc-800 bg-zinc-50 border border-zinc-200 rounded hover:border-zinc-400 focus:border-amber-600 focus:bg-white focus:outline-none cursor-pointer"
            >
              {!matchedPreset && (
                <option value="__custom__">
                  Custom ({Math.round(sheetL)} × {Math.round(sheetW)} mm)
                </option>
              )}
              <optgroup label="Standard Sizes">
                {SHEET_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              {customSheetPresets.length > 0 && (
                <optgroup label="Saved Sizes">
                  {customSheetPresets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {isSelectedCustomPreset && (
              <button
                type="button"
                onClick={handleRemoveCustomPreset}
                title="Remove saved panel size"
                aria-label="Remove saved panel size"
                className="p-1 text-zinc-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="mt-2 flex items-center gap-1.5 text-xs font-mono tabular-nums text-zinc-500">
            <input
              type="number"
              min={600}
              max={4500}
              value={sheetLDraft}
              onChange={(e) => {
                const raw = e.target.value;
                setSheetLDraft(raw);
                const parsed = parseFloat(raw);
                if (!Number.isNaN(parsed) && parsed >= 600 && parsed <= 4500) {
                  onChangeParams({ sheetL: Math.round(parsed) });
                }
              }}
              onBlur={() => commitSheetL(sheetLDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitSheetL(sheetLDraft);
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setSheetLDraft(String(Math.round(sheetL)));
                  e.currentTarget.blur();
                }
              }}
              aria-label="Sheet length in mm"
              title="Sheet length (600–4500 mm)"
              className="no-spinner w-[58px] px-1.5 py-0.5 text-right text-xs font-mono font-semibold tabular-nums text-zinc-900 bg-zinc-50 border border-zinc-200 rounded hover:border-zinc-400 focus:border-amber-600 focus:bg-white focus:outline-none"
            />
            <span aria-hidden="true">×</span>
            <input
              type="number"
              min={400}
              max={2500}
              value={sheetWDraft}
              onChange={(e) => {
                const raw = e.target.value;
                setSheetWDraft(raw);
                const parsed = parseFloat(raw);
                if (!Number.isNaN(parsed) && parsed >= 400 && parsed <= 2500) {
                  onChangeParams({ sheetW: Math.round(parsed) });
                }
              }}
              onBlur={() => commitSheetW(sheetWDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitSheetW(sheetWDraft);
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setSheetWDraft(String(Math.round(sheetW)));
                  e.currentTarget.blur();
                }
              }}
              aria-label="Sheet width in mm"
              title="Sheet width (400–2500 mm)"
              className="no-spinner w-[58px] px-1.5 py-0.5 text-right text-xs font-mono font-semibold tabular-nums text-zinc-900 bg-zinc-50 border border-zinc-200 rounded hover:border-zinc-400 focus:border-amber-600 focus:bg-white focus:outline-none"
            />
            <span className="shrink-0">mm</span>
            <button
              type="button"
              onClick={handleStorePanelSize}
              disabled={matchedPreset !== null && !justStored}
              title={
                matchedPreset
                  ? 'This panel size is already in the list'
                  : `Store ${pendingL} × ${pendingW} mm as a saved panel size`
              }
              className={`ml-auto inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-sans font-medium rounded transition-colors shrink-0 ${
                justStored
                  ? 'bg-emerald-600 text-white'
                  : matchedPreset
                    ? 'bg-zinc-100 text-zinc-400 cursor-not-allowed'
                    : 'bg-zinc-900 text-white hover:bg-zinc-800'
              }`}
            >
              {justStored ? (
                <>
                  <Check className="w-3 h-3" />
                  Stored
                </>
              ) : (
                <>
                  <BookmarkPlus className="w-3 h-3" />
                  Store
                </>
              )}
            </button>
          </div>
          <p className="text-[11px] font-mono tabular-nums text-zinc-500 mt-1.5">
            {model.stats.averageUtilizationPct.toFixed(1)}% avg yield
          </p>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
          {model.sheets.map((sheet) => {
            const isSelected = sheet.sheetIndex === safeSheetIdx;
            const flippedCount = sheet.items.filter((it) => !it.flipWavyUp).length;
            const hasFlipped = flippedCount > 0;
            const firstCode = sheet.items[0]?.seg.code ?? '—';
            const lastCode = sheet.items[sheet.items.length - 1]?.seg.code ?? '—';
            const lastShort = lastCode.replace(/^SLAT-/i, '');
            const codeRange =
              sheet.items.length <= 1 ? firstCode : `${firstCode} - ${lastShort}`;

            return (
              <button
                key={sheet.sheetIndex}
                type="button"
                onClick={() => {
                  setSelectedSheetIdx(sheet.sheetIndex);
                  setSelectedPartCode(null);
                }}
                className={`w-full text-left px-5 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-600 ${
                  isSelected
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white text-zinc-900 hover:bg-zinc-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold font-mono tabular-nums">
                    Sheet {String(sheet.sheetIndex + 1).padStart(2, '0')} /{' '}
                    {String(model.sheets.length).padStart(2, '0')}
                  </span>
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      isSelected ? 'text-amber-300' : 'text-zinc-600'
                    }`}
                  >
                    {sheet.utilizationPct.toFixed(1)}%
                  </span>
                </div>
                <div
                  className={`mt-1 flex items-center justify-between text-[11px] font-mono tabular-nums ${
                    isSelected ? 'text-zinc-300' : 'text-zinc-500'
                  }`}
                >
                  <span
                    className={`truncate ${
                      hasFlipped
                        ? isSelected
                          ? 'text-red-400 font-semibold'
                          : 'text-red-600 font-semibold'
                        : isSelected
                          ? 'text-white'
                          : 'text-zinc-900'
                    }`}
                  >
                    {codeRange}
                  </span>
                  <span className="shrink-0 ml-2">
                    {sheet.items.length} pcs
                    {hasFlipped && (
                      <>
                        {' / '}
                        <span
                          className={
                            isSelected
                              ? 'text-red-400 font-semibold'
                              : 'text-red-600 font-semibold'
                          }
                        >
                          {flippedCount}
                        </span>
                      </>
                    )}
                  </span>
                </div>
                <div
                  className={`mt-2 h-1 w-full rounded-full overflow-hidden ${
                    isSelected ? 'bg-zinc-700' : 'bg-zinc-100'
                  }`}
                >
                  <div
                    className={`h-full rounded-full ${
                      isSelected ? 'bg-amber-400' : 'bg-zinc-800'
                    }`}
                    style={{ width: `${Math.min(100, sheet.utilizationPct)}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-4 border-t border-zinc-200 bg-zinc-50/70 flex flex-col gap-2">
          <button
            type="button"
            onClick={handleDownloadCurrentSheet}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Sheet {String(safeSheetIdx + 1).padStart(2, '0')} DXF
          </button>
          <button
            type="button"
            onClick={handleDownloadMasterNest}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 hover:bg-zinc-100 rounded-md transition-colors whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            Download Master Layout DXF
          </button>
        </div>
      </aside>

      {/* Main Sheet CAD Canvas */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Toolbar */}
        <div className="px-6 py-3 bg-white border-b border-zinc-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 text-xs">
            <span className="font-semibold text-zinc-900 font-mono tabular-nums">
              Sheet {String(safeSheetIdx + 1).padStart(2, '0')} of{' '}
              {String(model.sheets.length).padStart(2, '0')}
            </span>
            <span aria-hidden="true" className="text-zinc-300">|</span>
            <div className="flex flex-wrap items-center gap-2 text-zinc-600 font-mono tabular-nums">
              <span>
                {activeSheet?.items.length ?? 0}{' '}
                {model.params.freeNesting ? 'free-angle' : 'interlocked'} parts
              </span>
              <span aria-hidden="true" className="text-zinc-300">·</span>
              <label className="inline-flex items-center gap-1 whitespace-nowrap">
                <input
                  type="number"
                  min={5}
                  max={80}
                  step={1}
                  value={Math.round(sheetMargin)}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    if (!Number.isNaN(parsed)) {
                      onChangeParams({
                        sheetMargin: Math.max(5, Math.min(80, Math.round(parsed))),
                      });
                    }
                  }}
                  aria-label="Sheet margin in mm"
                  className="w-12 px-1 py-0.5 text-right text-xs font-mono font-semibold tabular-nums text-zinc-900 bg-zinc-50 border border-zinc-200 rounded hover:border-zinc-400 focus:border-amber-600 focus:bg-white focus:outline-none"
                />
                <span>mm margin</span>
              </label>
              <span aria-hidden="true" className="text-zinc-300">·</span>
              <label className="inline-flex items-center gap-1 whitespace-nowrap">
                <input
                  type="number"
                  min={4}
                  max={60}
                  step={1}
                  value={Math.round(partGap)}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    if (!Number.isNaN(parsed)) {
                      onChangeParams({
                        partGap: Math.max(4, Math.min(60, Math.round(parsed))),
                      });
                    }
                  }}
                  aria-label="Kerf gap in mm"
                  className="w-12 px-1 py-0.5 text-right text-xs font-mono font-semibold tabular-nums text-zinc-900 bg-zinc-50 border border-zinc-200 rounded hover:border-zinc-400 focus:border-amber-600 focus:bg-white focus:outline-none"
                />
                <span>mm kerf gap</span>
              </label>
              <span aria-hidden="true" className="text-zinc-300">·</span>
              <label className="inline-flex items-center gap-1 whitespace-nowrap">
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
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label
              title="Disable grain direction lock so slats can rotate to any angle and flip to maximize sheet yield"
              className="inline-flex items-center gap-2 px-2.5 py-1 text-xs font-medium text-zinc-700 cursor-pointer select-none whitespace-nowrap"
            >
              <input
                type="checkbox"
                checked={model.params.freeNesting}
                onChange={(e) =>
                  onChangeParams({ freeNesting: e.target.checked })
                }
                className="w-3.5 h-3.5 rounded border-zinc-300 accent-amber-700 cursor-pointer"
              />
              No Grain
            </label>

            <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-md">
              <button
                type="button"
                onClick={() => setShowMargins((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showMargins
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Margins
              </button>
              <button
                type="button"
                onClick={() => setShowEngraving((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showEngraving
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Engraving IDs
              </button>
              <button
                type="button"
                onClick={() => setShowOrientationTint((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showOrientationTint
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Alternating Tint
              </button>
            </div>

            <div className="flex items-center gap-2 px-2.5 py-1 border border-zinc-200 rounded-md bg-white">
              <ZoomOut className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <input
                type="range"
                min={0.5}
                max={4}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(parseFloat(e.target.value))}
                aria-label="Sheet zoom level"
                className="cad-slider w-24 shrink-0"
              />
              <ZoomIn className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-mono tabular-nums text-zinc-700 w-9 text-right shrink-0">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={handleResetZoom}
                disabled={Math.abs(zoom - 1) < 0.001}
                title="Reset zoom to fit frame (100%)"
                aria-label="Reset zoom"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 disabled:opacity-35 disabled:hover:bg-transparent rounded transition-colors shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>
          </div>
        </div>

        {model.hasOversizedWarning && (
          <div className="px-6 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
            <span>
              Maximum relief depth ({Math.round(model.params.maxDepth)} mm) exceeds usable sheet width ({Math.round(sheetW - 2 * sheetMargin)} mm). Increase sheet width or reduce max depth for clean nesting.
            </span>
          </div>
        )}

        {/* Interactive SVG CAD Viewport */}
        <div
          ref={viewportRef}
          onPointerDown={handlePanPointerDown}
          onClickCapture={(e) => {
            if (suppressClickRef.current) {
              e.stopPropagation();
              e.preventDefault();
            }
          }}
          className={`flex-1 min-h-0 overflow-auto p-5 flex bg-[#EEEDE9] ${
            zoom > 1 ? (isPanning ? 'cursor-grabbing select-none' : 'cursor-grab') : ''
          }`}
        >
          {(() => {
            const fitScale =
              viewportSize.w > 0 && viewportSize.h > 0
                ? Math.min(viewportSize.w / vbW, viewportSize.h / vbH)
                : 0;
            const frameStyle =
              fitScale > 0
                ? {
                    width: `${Math.round(vbW * fitScale * zoom)}px`,
                    height: `${Math.round(vbH * fitScale * zoom)}px`,
                  }
                : {
                    width: `${Math.round(92 * zoom)}%`,
                    maxWidth: zoom === 1 ? '1080px' : 'none',
                  };
            return (
              <div
                className="m-auto shrink-0 bg-white border border-zinc-200 shadow-xs"
                style={frameStyle}
              >
                <svg
                  viewBox={`${-pad} ${-pad} ${vbW} ${vbH}`}
                  preserveAspectRatio="xMidYMid meet"
                  className="w-full h-full block"
                  role="img"
                  aria-label={`CNC sheet nesting layout for sheet ${safeSheetIdx + 1}`}
                >
              {/* Subtle drafting grid */}
              <defs>
                <pattern
                  id="cadGrid100"
                  width="100"
                  height="100"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 100 0 L 0 0 0 100"
                    fill="none"
                    stroke="#ECECE8"
                    strokeWidth="1.5"
                  />
                </pattern>
              </defs>

              {/* Raw Stock Sheet Perimeter (SHEET_BOUNDARY) */}
              <rect
                x={0}
                y={0}
                width={sheetL}
                height={sheetW}
                fill="url(#cadGrid100)"
                stroke="#3F3F46"
                strokeWidth="3.5"
              />

              {/* Usable Margin Inset */}
              {showMargins && (
                <rect
                  x={sheetMargin}
                  y={sheetMargin}
                  width={Math.max(0, sheetL - 2 * sheetMargin)}
                  height={Math.max(0, sheetW - 2 * sheetMargin)}
                  fill="none"
                  stroke="#A1A1AA"
                  strokeWidth="2"
                  strokeDasharray="16 10"
                />
              )}

              {/* Nested Slats */}
              {renderedItems.map(({ item, pathD }) => {
                const isHovered = hoveredPartCode === item.seg.code;
                const isSelected = selectedPartCode === item.seg.code;
                const fill = item.oversized
                  ? '#FEE2E2'
                  : isSelected
                    ? '#FDE68A'
                    : isHovered
                      ? '#FEF3C7'
                      : showOrientationTint
                        ? (Math.abs(Math.round(item.rotationDeg ?? 0)) === 180
                            ? !item.flipWavyUp
                            : item.flipWavyUp)
                          ? '#E9DEC9'
                          : '#D8C7AB'
                        : '#F7F5F0';

                return (
                  <g
                    key={item.seg.code}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredPartCode(item.seg.code)}
                    onMouseLeave={() => setHoveredPartCode(null)}
                    onClick={() => setSelectedPartCode(item.seg.code)}
                  >
                    <path
                      d={pathD}
                      fill={fill}
                      stroke={isSelected || isHovered ? '#B45309' : '#18181B'}
                      strokeWidth={isSelected || isHovered ? '4' : '2.4'}
                      strokeLinejoin="round"
                    />
                    {showEngraving &&
                      item.seg.engraveYs.map((ey, idx) => {
                        const label = formatEngraveLabel(item.seg.code, !item.flipWavyUp);
                        const rotDeg = item.rotationDeg ?? 0;
                        const fontSize = Math.max(6, Math.min(120, engraveFontHeight));
                        const edgeOffset = Math.max(
                          22,
                          Math.round(model.params.minDepth * 0.56)
                        );
                        const [cadTx, cadTy] = transformNestedPoint(
                          ey,
                          edgeOffset,
                          item.ox,
                          item.oy,
                          item.seg.maxZ,
                          item.flipWavyUp,
                          rotDeg
                        );
                        const svgTy = sheetW - cadTy;
                        const textTransform =
                          Math.abs(rotDeg) > 0.01
                            ? `rotate(${(-rotDeg).toFixed(2)}, ${cadTx.toFixed(1)}, ${svgTy.toFixed(1)})`
                            : undefined;
                        return (
                          <text
                            key={idx}
                            x={cadTx}
                            y={svgTy}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize={fontSize}
                            fontFamily="JetBrains Mono, monospace"
                            fontWeight="700"
                            fill="#15803D"
                            transform={textTransform}
                            className="pointer-events-none select-none"
                          >
                            {label}
                          </text>
                        );
                      })}
                  </g>
                );
              })}

              {/* Millimeter Dimension Callouts */}
              <g
                stroke="#71717A"
                strokeWidth="2"
                fill="#52525B"
                fontFamily="JetBrains Mono, monospace"
                fontSize="28"
              >
                {/* Bottom X length dimension */}
                <line x1={0} y1={sheetW + 46} x2={sheetL} y2={sheetW + 46} />
                <line x1={0} y1={sheetW + 28} x2={0} y2={sheetW + 62} />
                <line x1={sheetL} y1={sheetW + 28} x2={sheetL} y2={sheetW + 62} />
                <text
                  x={sheetL / 2}
                  y={sheetW + 40}
                  textAnchor="middle"
                  stroke="none"
                >
                  {Math.round(sheetL)} mm (Sheet Length)
                </text>

                {/* Left Y width dimension */}
                <line x1={-46} y1={0} x2={-46} y2={sheetW} />
                <line x1={-62} y1={0} x2={-28} y2={0} />
                <line x1={-62} y1={sheetW} x2={-28} y2={sheetW} />
                <text
                  x={-56}
                  y={sheetW / 2}
                  textAnchor="middle"
                  stroke="none"
                  transform={`rotate(-90, -56, ${sheetW / 2})`}
                >
                  {Math.round(sheetW)} mm (Sheet Width)
                </text>

                {/* Top annotation header */}
                <text
                  x={0}
                  y={-28}
                  textAnchor="start"
                  stroke="none"
                  fontSize="30"
                  fontWeight="600"
                  fill="#18181B"
                >
                  SHEET {String(safeSheetIdx + 1).padStart(2, '0')}/
                  {String(model.sheets.length).padStart(2, '0')} ·{' '}
                  {activeSheet?.items.length ?? 0} PARTS ·{' '}
                  {activeSheet?.utilizationPct.toFixed(1) ?? '0.0'}% YIELD
                </text>
              </g>
                </svg>
              </div>
            );
          })()}
        </div>

        {/* Bottom Part Inspection Readout Strip (fixed height so SVG never jumps on selection) */}
        <div className="h-12 shrink-0 px-6 bg-white border-t border-zinc-200 flex items-center justify-between gap-4 text-xs overflow-hidden">
          {activePartItem ? (
            <>
              <div className="flex items-center gap-3 font-mono tabular-nums text-zinc-700 min-w-0 truncate">
                <span className="font-semibold text-zinc-900 shrink-0">
                  {formatEngraveLabel(activePartItem.seg.code, !activePartItem.flipWavyUp)}
                  {!activePartItem.flipWavyUp ? ' (back)' : ''}
                </span>
                <span aria-hidden="true" className="text-zinc-300 shrink-0">·</span>
                <span className="whitespace-nowrap shrink-0">
                  Length {activePartItem.seg.yLocal[activePartItem.seg.yLocal.length - 1].toFixed(0)} mm
                </span>
                <span aria-hidden="true" className="text-zinc-300 shrink-0">·</span>
                <span className="whitespace-nowrap shrink-0">
                  Depth {activePartItem.seg.minZ.toFixed(1)}–{activePartItem.seg.maxZ.toFixed(1)} mm
                </span>
                <span aria-hidden="true" className="text-zinc-300 shrink-0">·</span>
                <span className="whitespace-nowrap shrink-0">
                  {(Math.abs(Math.round(activePartItem.rotationDeg ?? 0)) === 180
                    ? !activePartItem.flipWavyUp
                    : activePartItem.flipWavyUp)
                    ? 'Wavy Up'
                    : 'Wavy Down'}
                  {Math.abs(activePartItem.rotationDeg ?? 0) > 0.01
                    ? ` · Rot ${Math.round(activePartItem.rotationDeg ?? 0)}°`
                    : !activePartItem.flipWavyUp
                      ? ' · Flipped'
                      : ''}
                </span>
                <span aria-hidden="true" className="text-zinc-300 shrink-0">·</span>
                <span className="whitespace-nowrap truncate">
                  Cut perimeter {(activePartItem.seg.perimeterMm / 1000).toFixed(2)} m
                </span>
              </div>
              <button
                type="button"
                onClick={() => onInspectSegment(activePartItem.seg.index)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 hover:text-amber-950 bg-amber-50 hover:bg-amber-100 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Inspect Profile
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <div className="flex items-center justify-between w-full text-zinc-500 min-w-0">
              <span className="truncate">
                Hover or click any nested slat on the sheet to inspect its exact CNC cutting profile, kerf placement, and engraving ID.
              </span>
              <span className="font-mono text-[11px] text-zinc-400 whitespace-nowrap ml-4 shrink-0">
                Units: mm ($INSUNITS = 4)
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
