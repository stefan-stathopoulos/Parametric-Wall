import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { WallModelData } from '../cad/types';

interface AssemblyGuideModalProps {
  open: boolean;
  model: WallModelData;
  onClose: () => void;
}

type GuideStep = 1 | 2 | 3 | 4 | 5;

const STEP_META: { id: GuideStep; short: string; title: string }[] = [
  { id: 1, short: 'Battens', title: 'Rip & Prepare Wall Battens' },
  { id: 2, short: 'Mount', title: 'Mark Elevations & Fix Battens' },
  { id: 3, short: 'Hook Fit', title: 'Engage Slat with Clearance' },
  { id: 4, short: 'Hang Slats', title: 'Hang Interlocking Slats in Order' },
  { id: 5, short: 'Inspect', title: 'Tier Alignment & Final Check' },
];

export const AssemblyGuideModal: React.FC<AssemblyGuideModalProps> = ({
  open,
  model,
  onClose,
}) => {
  const [step, setStep] = useState<GuideStep>(1);
  const [hangPct, setHangPct] = useState<number>(35);
  const [playingHang, setPlayingHang] = useState<boolean>(false);
  const [mountedCount, setMountedCount] = useState<number>(
    Math.min(Math.max(3, Math.floor(model.nSlats * 0.45)), model.nSlats)
  );
  const [playingSlats, setPlayingSlats] = useState<boolean>(false);

  const {
    params,
    nSlats,
    nSplits,
    segH,
    actualW,
    xOffset,
    pitch,
    cleatFlat,
    cleatBevel,
    cleatAngle,
    beamBottomGap,
    beamHeightLong,
    beamHeightShort,
    totalBeamDepth,
    cleatYsFull,
  } = model;

  const {
    wallW,
    wallH,
    slatThick,
    slatGap,
    cleatDepth,
    cleatClearance,
    wallOffset,
    useCleats,
  } = params;

  const safeBevel = Math.max(1, Math.min(cleatBevel, Math.max(1, cleatFlat - 2)));
  const entryOpening = Math.max(2, cleatFlat - safeBevel);
  const hasSpacer = wallOffset > 0.01;
  const totalBattenLinearM = (cleatYsFull.length * wallW) / 1000;

  // Reset mounted count if wall slat count shrinks
  useEffect(() => {
    setMountedCount((prev) => Math.min(prev, nSlats));
  }, [nSlats]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') {
        setStep((s) => (s < 5 ? ((s + 1) as GuideStep) : s));
      }
      if (e.key === 'ArrowLeft') {
        setStep((s) => (s > 1 ? ((s - 1) as GuideStep) : s));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Smooth animation for Step 3 (Hang simulation)
  useEffect(() => {
    if (!open || step !== 3 || !playingHang) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setHangPct((prev) => {
        const next = prev + dt * 28;
        if (next >= 100) {
          setPlayingHang(false);
          return 100;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, step, playingHang]);

  // Sequential animation for Step 4 (Hanging slats in order)
  useEffect(() => {
    if (!open || step !== 4 || !playingSlats) return;
    const timer = window.setInterval(() => {
      setMountedCount((prev) => {
        if (prev >= nSlats) {
          setPlayingSlats(false);
          return nSlats;
        }
        return prev + 1;
      });
    }, Math.max(40, Math.min(180, Math.round(2800 / Math.max(1, nSlats)))));
    return () => window.clearInterval(timer);
  }, [open, step, playingSlats, nSlats]);

  // Stop animations when closing or leaving step
  useEffect(() => {
    if (!open || step !== 3) setPlayingHang(false);
    if (!open || step !== 4) setPlayingSlats(false);
  }, [open, step]);

  const slatHeights = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i < nSlats; i++) {
      const row = model.zGrid[i];
      let maxZ = params.minDepth;
      if (row) {
        for (let k = 0; k < row.length; k++) {
          if (row[k] > maxZ) maxZ = row[k];
        }
      }
      arr.push(maxZ);
    }
    return arr;
  }, [model.zGrid, nSlats, params.minDepth]);

  if (!open) return null;

  const activeMeta = STEP_META[step - 1];

  // Computed Step 3 kinematics (in mm)
  // Phase 0..60: horizontal approach from room toward wall at elevated Position 1
  // Phase 60..100: straight vertical drop onto the beveled cradle (Position 2)
  const slideT = Math.max(0, Math.min(1, hangPct / 60));
  const dropT = Math.max(0, Math.min(1, (hangPct - 60) / 40));
  // Smooth easing
  const slideEase = 1 - Math.pow(1 - slideT, 2);
  const dropEase = dropT * dropT * (3 - 2 * dropT);
  const startGapOut = Math.max(38, cleatDepth + 18);
  const slatShiftOut = (1 - slideEase) * startGapOut; // mm away from final wall offset plane
  const slatLiftUp = (1 - dropEase) * beamBottomGap; // mm elevated above seated Position 2
  const hangPhaseLabel =
    hangPct < 48
      ? 'Position 1 — Align & approach with clearance'
      : hangPct < 70
        ? 'Push flat onto wall batten'
        : hangPct < 98
          ? 'Lower slat straight onto bevel'
          : 'Position 2 — Seated & locked flush';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/45 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Interactive Assembly Guide"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-6xl h-[min(780px,94vh)] bg-[#F4F4F1] border border-zinc-300 rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header Bar */}
        <div className="shrink-0 bg-white border-b border-zinc-200 px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-zinc-900 tracking-tight truncate">
              Interactive Assembly Guide
            </h2>
            <p className="text-[11px] font-mono tabular-nums text-zinc-500 mt-0.5 truncate">
              {Math.round(wallW)} × {Math.round(wallH)} mm wall · {nSlats} slats
              {nSplits > 1 ? ` (${nSplits} vertical tiers)` : ''} ·{' '}
              {useCleats
                ? `Beam ${beamHeightLong}/${beamHeightShort} × ${totalBeamDepth} mm @ ${Math.round(cleatAngle)}°`
                : 'Cleats disabled'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assembly guide"
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Navigation Bar */}
        <div className="shrink-0 bg-white border-b border-zinc-200 px-5 py-2 flex items-center gap-1.5 overflow-x-auto">
          {STEP_META.map((s) => {
            const active = s.id === step;
            const done = s.id < step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-zinc-900 text-white'
                    : done
                      ? 'bg-amber-50 text-amber-900 hover:bg-amber-100'
                      : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-mono font-bold ${
                    active
                      ? 'bg-amber-500 text-zinc-950'
                      : done
                        ? 'bg-amber-700 text-white'
                        : 'bg-zinc-200 text-zinc-700'
                  }`}
                >
                  {s.id}
                </span>
                <span>{s.short}</span>
              </button>
            );
          })}
        </div>

        {/* Warning banner if French cleats are turned off */}
        {!useCleats && (
          <div className="shrink-0 bg-amber-50 border-b border-amber-200 px-5 py-2 text-xs text-amber-900">
            French Cleats are currently disabled. Illustrations show the preview
            profile based on your current cleat parameters.
          </div>
        )}

        {/* Main Content Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-full">
            {/* Left Interactive Diagram Stage */}
            <div className="lg:col-span-8 bg-white border border-zinc-200 rounded-md p-4 flex flex-col min-h-[360px]">
              <div className="flex items-center justify-between gap-3 mb-3">
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  Step {step} of 5 · Live Scaled Drawing
                </span>
                {step === 3 && (
                  <span
                    className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded ${
                      hangPct >= 98
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-amber-50 text-amber-900 border border-amber-200'
                    }`}
                  >
                    {hangPhaseLabel}
                  </span>
                )}
                {step === 4 && (
                  <span className="text-[11px] font-mono tabular-nums text-zinc-600">
                    Mounted: <strong className="text-zinc-900">{mountedCount}</strong> / {nSlats} slats
                  </span>
                )}
              </div>

              <div className="flex-1 min-h-[280px] flex items-center justify-center bg-[#FAFAF8] border border-zinc-100 rounded overflow-hidden">
                {step === 1 && (
                  <BattenRipSvg
                    beamHeightLong={beamHeightLong}
                    beamHeightShort={beamHeightShort}
                    cleatDepth={cleatDepth}
                    wallOffset={wallOffset}
                    totalBeamDepth={totalBeamDepth}
                    cleatAngle={cleatAngle}
                    hasSpacer={hasSpacer}
                  />
                )}

                {step === 2 && (
                  <WallElevationBattensSvg
                    wallW={wallW}
                    wallH={wallH}
                    nSplits={nSplits}
                    segH={segH}
                    cleatYsFull={cleatYsFull}
                    beamBottomGap={beamBottomGap}
                    cleatFlat={cleatFlat}
                    beamHeightLong={beamHeightLong}
                  />
                )}

                {step === 3 && (
                  <HangCrossSectionSvg
                    cleatFlat={cleatFlat}
                    cleatDepth={cleatDepth}
                    cleatAngle={cleatAngle}
                    safeBevel={safeBevel}
                    beamBottomGap={beamBottomGap}
                    beamHeightLong={beamHeightLong}
                    beamHeightShort={beamHeightShort}
                    wallOffset={wallOffset}
                    totalBeamDepth={totalBeamDepth}
                    cleatClearance={Math.max(0, entryOpening - beamHeightLong)}
                    slatShiftOut={slatShiftOut}
                    slatLiftUp={slatLiftUp}
                    hangPct={hangPct}
                  />
                )}

                {step === 4 && (
                  <HangSequenceElevationSvg
                    wallW={wallW}
                    wallH={wallH}
                    actualW={actualW}
                    xOffset={xOffset}
                    nSlats={nSlats}
                    nSplits={nSplits}
                    segH={segH}
                    pitch={pitch}
                    slatThick={slatThick}
                    slatGap={slatGap}
                    cleatYsFull={cleatYsFull}
                    beamBottomGap={beamBottomGap}
                    cleatFlat={cleatFlat}
                    mountedCount={mountedCount}
                    slatHeights={slatHeights}
                    maxDepth={params.maxDepth}
                  />
                )}

                {step === 5 && (
                  <FinalInspectionSvg
                    wallW={wallW}
                    wallH={wallH}
                    segH={segH}
                    nSplits={nSplits}
                    cleatYsFull={cleatYsFull}
                    beamBottomGap={beamBottomGap}
                    cleatFlat={cleatFlat}
                    beamHeightLong={beamHeightLong}
                    beamHeightShort={beamHeightShort}
                    wallOffset={wallOffset}
                    totalBeamDepth={totalBeamDepth}
                    cleatDepth={cleatDepth}
                    safeBevel={safeBevel}
                  />
                )}
              </div>

              {/* Interactive Playback Bar for Step 3 */}
              {step === 3 && (
                <div className="mt-3 pt-3 border-t border-zinc-100 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (hangPct >= 99) setHangPct(0);
                      setPlayingHang((p) => !p);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {playingHang ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        {hangPct >= 99 ? 'Replay' : 'Animate Hang'}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlayingHang(false);
                      setHangPct(35);
                    }}
                    title="Jump to entry clearance position"
                    className="px-2.5 py-1.5 text-[11px] font-mono text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-md whitespace-nowrap shrink-0"
                  >
                    Pos 1
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlayingHang(false);
                      setHangPct(100);
                    }}
                    title="Jump to seated locked position"
                    className="px-2.5 py-1.5 text-[11px] font-mono text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-md whitespace-nowrap shrink-0"
                  >
                    Pos 2
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={0.5}
                    value={hangPct}
                    onChange={(e) => {
                      setPlayingHang(false);
                      setHangPct(parseFloat(e.target.value));
                    }}
                    aria-label="Hang simulation progress"
                    className="cad-slider flex-1"
                  />
                  <span className="text-[11px] font-mono tabular-nums text-zinc-500 w-9 text-right shrink-0">
                    {Math.round(hangPct)}%
                  </span>
                </div>
              )}

              {/* Interactive Playback Bar for Step 4 */}
              {step === 4 && (
                <div className="mt-3 pt-3 border-t border-zinc-100 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (mountedCount >= nSlats) setMountedCount(0);
                      setPlayingSlats((p) => !p);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {playingSlats ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        {mountedCount >= nSlats ? 'Replay' : 'Play Sequence'}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlayingSlats(false);
                      setMountedCount(0);
                    }}
                    aria-label="Reset mounted slats"
                    className="p-1.5 text-zinc-600 bg-zinc-100 hover:bg-zinc-200 rounded-md shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={nSlats}
                    step={1}
                    value={mountedCount}
                    onChange={(e) => {
                      setPlayingSlats(false);
                      setMountedCount(parseInt(e.target.value, 10));
                    }}
                    aria-label="Mounted slats count"
                    className="cad-slider flex-1"
                  />
                  <span className="text-[11px] font-mono tabular-nums text-zinc-500 w-12 text-right shrink-0">
                    {mountedCount}/{nSlats}
                  </span>
                </div>
              )}
            </div>

            {/* Right Instructions & Exact Shop Dimensions Panel */}
            <div className="lg:col-span-4 flex flex-col gap-4 min-h-0">
              <div className="bg-white border border-zinc-200 rounded-md p-5 flex-1 overflow-y-auto">
                <h3 className="text-sm font-bold text-zinc-900 mb-3">
                  {activeMeta.id}. {activeMeta.title}
                </h3>

                {step === 1 && (
                  <div className="space-y-3 text-xs text-zinc-600 leading-relaxed">
                    <p>
                      Cut <strong className="text-zinc-900">{cleatYsFull.length} wall batten(s)</strong> to the full wall width of{' '}
                      <strong className="font-mono text-zinc-900">{Math.round(wallW)} mm</strong>.
                    </p>
                    <ul className="space-y-2 list-disc pl-4">
                      <li>
                        Start with straight stock <strong className="font-mono text-zinc-900">{beamHeightLong} mm</strong> tall ×{' '}
                        <strong className="font-mono text-zinc-900">{totalBeamDepth} mm</strong> thick.
                      </li>
                      <li>
                        Rip the top edge at <strong className="font-mono text-zinc-900">{Math.round(cleatAngle)}°</strong> across the front{' '}
                        <strong className="font-mono text-zinc-900">{Math.round(cleatDepth)} mm</strong> depth, leaving a short wall-side face of{' '}
                        <strong className="font-mono text-zinc-900">{beamHeightShort} mm</strong>.
                      </li>
                      {hasSpacer ? (
                        <li>
                          Keep the rear <strong className="font-mono text-zinc-900">{Math.round(wallOffset)} mm</strong> flat so it acts as a rigid stand-off spacer behind the bevel.
                        </li>
                      ) : (
                        <li>
                          To float panels clear of an uneven wall, increase <strong>Wall Offset</strong> in the French Cleats row.
                        </li>
                      )}
                      <li>
                        Total batten length needed:{' '}
                        <strong className="font-mono text-zinc-900">{totalBattenLinearM.toFixed(2)} m</strong>.
                      </li>
                    </ul>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-3 text-xs text-zinc-600 leading-relaxed">
                    <p>
                      Snap level laser lines from the floor Datum (Y = 0) and fasten each batten with the <strong className="text-red-700">bevel sloping UP and AWAY from the wall</strong> (tall face toward the slats).
                    </p>
                    <div className="border border-zinc-200 rounded overflow-hidden">
                      <table className="w-full text-[11px] font-mono tabular-nums">
                        <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                          <tr>
                            <th className="py-1.5 px-2.5 text-left font-medium">Rail</th>
                            <th className="py-1.5 px-2.5 text-right font-medium">Bottom Edge</th>
                            <th className="py-1.5 px-2.5 text-right font-medium">Top Lip</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 text-zinc-800">
                          {cleatYsFull.map((cy, idx) => (
                            <tr key={idx}>
                              <td className="py-1.5 px-2.5 font-semibold">B{idx + 1}</td>
                              <td className="py-1.5 px-2.5 text-right">{Math.round(cy + beamBottomGap)} mm</td>
                              <td className="py-1.5 px-2.5 text-right">{Math.round(cy + cleatFlat)} mm</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p>
                      Use wall studs or rated masonry anchors every 400–600 mm and countersink screw heads flush with the front face so they do not rub inside the slat pockets.
                    </p>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-3 text-xs text-zinc-600 leading-relaxed">
                    <p>
                      Use the slider or press <strong>Animate Hang</strong> to verify the exact mechanical clearance from entry to final seat.
                    </p>
                    <ol className="space-y-2 list-decimal pl-4">
                      <li>
                        <strong>Position 1 (Elevated):</strong> Hold the slat{' '}
                        <strong className="font-mono text-zinc-900">{beamBottomGap} mm</strong> above final height so the batten tip clears the notch entry opening ({entryOpening} mm) with{' '}
                        <strong className="font-mono text-emerald-700">{Math.round(entryOpening - beamHeightLong)} mm</strong> clearance.
                      </li>
                      <li>
                        <strong>Push In:</strong> Press the slat horizontally toward the wall until its flat back meets the{' '}
                        {hasSpacer ? (
                          <strong className="font-mono text-zinc-900">{Math.round(wallOffset)} mm spacer face</strong>
                        ) : (
                          <strong>backing wall face</strong>
                        )}
                        .
                      </li>
                      <li>
                        <strong>Position 2 (Seated):</strong> Lower straight down until the {Math.round(cleatAngle)}° hook face mates flush onto the wall batten bevel. Gravity pulls the panel tight against the battens.
                      </li>
                    </ol>
                  </div>
                )}

                {step === 4 && (
                  <div className="space-y-3 text-xs text-zinc-600 leading-relaxed">
                    <p>
                      Begin from the left edge leaving a{' '}
                      <strong className="font-mono text-zinc-900">{Math.round(xOffset)} mm</strong> margin so all {nSlats} slats sit centered across the {Math.round(wallW)} mm span.
                    </p>
                    <ul className="space-y-2 list-disc pl-4">
                      <li>
                        Place <strong className="font-mono text-zinc-900">SLAT-1</strong> first and verify perfectly plumb with a spirit level.
                      </li>
                      <li>
                        Cut two spacer blocks exactly{' '}
                        <strong className="font-mono text-zinc-900">{Math.round(slatGap)} mm</strong> thick to hold uniform gaps (pitch ={' '}
                        <strong className="font-mono text-zinc-900">{Math.round(pitch)} mm</strong> center-to-center).
                      </li>
                      <li>
                        Match the engraved part ID on each slat. A <code className="text-red-600 font-semibold">b</code> suffix on the nesting sheet only notes it was cut flipped face-down—always face the wavy edge outward.
                      </li>
                    </ul>
                  </div>
                )}

                {step === 5 && (
                  <div className="space-y-3 text-xs text-zinc-600 leading-relaxed">
                    <p>
                      Confirm each item below before releasing the installation:
                    </p>
                    <ul className="space-y-2">
                      {[
                        nSplits > 1
                          ? `Align all ${nSplits} vertical tiers along the ${Math.round(segH)} mm seam line with zero step between upper and lower halves.`
                          : 'Confirm all slat tops and bottoms sit flush along a single horizontal datum.',
                        hasSpacer
                          ? `Verify consistent ${Math.round(wallOffset)} mm shadow/ventilation gap between panel backs and the wall.`
                          : 'Confirm panel backs sit flat against the backing wall with zero rocking.',
                        `Verify every slat is fully dropped onto all ${model.localCleatYs.length} cleat rail(s) per tier (no slat caught high).`,
                        `Check uniform ${Math.round(slatGap)} mm reveal gaps across the full ${Math.round(actualW)} mm slat span.`,
                      ].map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Compact Key Measurements Card */}
              <div className="bg-white border border-zinc-200 rounded-md p-4 grid grid-cols-2 gap-x-3 gap-y-2.5 text-[11px]">
                <div>
                  <div className="text-zinc-500">Beam Cross-Section</div>
                  <div className="font-mono font-semibold tabular-nums text-zinc-900">
                    {beamHeightLong}/{beamHeightShort} × {totalBeamDepth} mm
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500">Hang Clearance</div>
                  <div className="font-mono font-semibold tabular-nums text-zinc-900">
                    {Math.round(cleatClearance)} mm @ {Math.round(cleatAngle)}°
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500">Wall Offset Gap</div>
                  <div className="font-mono font-semibold tabular-nums text-zinc-900">
                    {Math.round(wallOffset)} mm
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500">Drop Travel</div>
                  <div className="font-mono font-semibold tabular-nums text-zinc-900">
                    {beamBottomGap} mm
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="shrink-0 bg-white border-t border-zinc-200 px-5 py-3 flex items-center justify-between gap-4">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => (s > 1 ? ((s - 1) as GuideStep) : s))}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Previous Step
          </button>

          <div className="text-[11px] text-zinc-400 hidden sm:block">
            Use arrow keys ← → to step · Esc to close
          </div>

          {step < 5 ? (
            <button
              type="button"
              onClick={() => setStep((s) => ((s + 1) as GuideStep))}
              className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors"
            >
              Next Step
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-md transition-colors"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/* ---------- Step 1 SVG: Batten Rip Cross-Section ---------- */
const BattenRipSvg: React.FC<{
  beamHeightLong: number;
  beamHeightShort: number;
  cleatDepth: number;
  wallOffset: number;
  totalBeamDepth: number;
  cleatAngle: number;
  hasSpacer: boolean;
}> = ({
  beamHeightLong,
  beamHeightShort,
  cleatDepth,
  wallOffset,
  totalBeamDepth,
  cleatAngle,
  hasSpacer,
}) => {
  const scale = Math.min(260 / Math.max(25, totalBeamDepth), 220 / Math.max(25, beamHeightLong));
  const wTotal = totalBeamDepth * scale;
  const wCleat = cleatDepth * scale;
  const hLong = beamHeightLong * scale;
  const hShort = beamHeightShort * scale;
  const cx = 310;
  const botY = 290;
  const xFront = cx - wTotal * 0.5;
  const xBevelStart = xFront + wCleat;
  const xWall = xFront + wTotal;
  const yTopLong = botY - hLong;
  const yTopShort = botY - hShort;

  const polyPts = hasSpacer
    ? `${xFront},${botY} ${xFront},${yTopLong} ${xBevelStart},${yTopShort} ${xWall},${yTopShort} ${xWall},${botY}`
    : `${xFront},${botY} ${xFront},${yTopLong} ${xWall},${yTopShort} ${xWall},${botY}`;

  return (
    <svg viewBox="0 0 640 380" className="w-full h-full max-h-[460px]">
      <defs>
        <pattern id="ripHatch" width="8" height="8" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="0" y2="8" stroke="#A1A1AA" strokeWidth="1" />
        </pattern>
      </defs>

      {/* Rectangular raw stock dashed outline */}
      <rect
        x={xFront}
        y={yTopLong}
        width={wTotal}
        height={hLong}
        fill="url(#ripHatch)"
        fillOpacity="0.22"
        stroke="#A1A1AA"
        strokeWidth="1.5"
        strokeDasharray="6 4"
      />
      <text
        x={xFront + wTotal * 0.55}
        y={yTopLong + Math.min(18, (hLong - hShort) * 0.35)}
        textAnchor="middle"
        fontSize="11"
        fontFamily="JetBrains Mono, monospace"
        fill="#71717A"
      >
        Offcut ({Math.round(cleatAngle)}°)
      </text>

      {/* Final wall batten */}
      <polygon
        points={polyPts}
        fill="#DC2626"
        fillOpacity="0.22"
        stroke="#DC2626"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />

      {/* Divider between bevel section and rear wall offset spacer */}
      {hasSpacer && (
        <>
          <line
            x1={xBevelStart}
            y1={yTopShort}
            x2={xBevelStart}
            y2={botY}
            stroke="#DC2626"
            strokeWidth="1.5"
            strokeDasharray="5 4"
          />
          <text
            x={xBevelStart + (xWall - xBevelStart) * 0.5}
            y={botY - hShort * 0.45}
            textAnchor="middle"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
            fill="#991B1B"
            fontWeight="600"
          >
            SPACER
          </text>
        </>
      )}

      {/* Long front edge dimension (left) */}
      <line x1={xFront - 28} y1={yTopLong} x2={xFront - 28} y2={botY} stroke="#18181B" strokeWidth="1.5" />
      <line x1={xFront - 34} y1={yTopLong} x2={xFront - 8} y2={yTopLong} stroke="#A1A1AA" strokeWidth="1" />
      <line x1={xFront - 34} y1={botY} x2={xFront - 8} y2={botY} stroke="#A1A1AA" strokeWidth="1" />
      <text
        x={xFront - 38}
        y={(yTopLong + botY) * 0.5}
        textAnchor="end"
        dominantBaseline="central"
        fontSize="12"
        fontFamily="JetBrains Mono, monospace"
        fontWeight="700"
        fill="#18181B"
      >
        {beamHeightLong} mm
      </text>
      <text
        x={xFront - 38}
        y={(yTopLong + botY) * 0.5 + 15}
        textAnchor="end"
        fontSize="10"
        fill="#71717A"
      >
        Long face (panel)
      </text>

      {/* Short wall edge dimension (right) */}
      <line x1={xWall + 28} y1={yTopShort} x2={xWall + 28} y2={botY} stroke="#18181B" strokeWidth="1.5" />
      <line x1={xWall + 8} y1={yTopShort} x2={xWall + 34} y2={yTopShort} stroke="#A1A1AA" strokeWidth="1" />
      <line x1={xWall + 8} y1={botY} x2={xWall + 34} y2={botY} stroke="#A1A1AA" strokeWidth="1" />
      <text
        x={xWall + 38}
        y={(yTopShort + botY) * 0.5}
        textAnchor="start"
        dominantBaseline="central"
        fontSize="12"
        fontFamily="JetBrains Mono, monospace"
        fontWeight="700"
        fill="#18181B"
      >
        {beamHeightShort} mm
      </text>
      <text
        x={xWall + 38}
        y={(yTopShort + botY) * 0.5 + 15}
        textAnchor="start"
        fontSize="10"
        fill="#71717A"
      >
        Short face (wall)
      </text>

      {/* Bottom thickness dimensions */}
      <line x1={xFront} y1={botY + 26} x2={xWall} y2={botY + 26} stroke="#18181B" strokeWidth="1.5" />
      <line x1={xFront} y1={botY + 8} x2={xFront} y2={botY + 32} stroke="#A1A1AA" strokeWidth="1" />
      <line x1={xWall} y1={botY + 8} x2={xWall} y2={botY + 32} stroke="#A1A1AA" strokeWidth="1" />
      <text
        x={(xFront + xWall) * 0.5}
        y={botY + 46}
        textAnchor="middle"
        fontSize="12"
        fontFamily="JetBrains Mono, monospace"
        fontWeight="700"
        fill="#18181B"
      >
        {totalBeamDepth} mm total thickness
      </text>
      {hasSpacer && (
        <>
          <text
            x={(xFront + xBevelStart) * 0.5}
            y={botY + 18}
            textAnchor="middle"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
            fill="#52525B"
          >
            y={Math.round(cleatDepth)}
          </text>
          <text
            x={(xBevelStart + xWall) * 0.5}
            y={botY + 18}
            textAnchor="middle"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
            fill="#B45309"
            fontWeight="600"
          >
            +{Math.round(wallOffset)}
          </text>
        </>
      )}

      {/* Angle label */}
      <text
        x={(xFront + xBevelStart) * 0.5}
        y={yTopLong - 16}
        textAnchor="middle"
        fontSize="12"
        fontFamily="JetBrains Mono, monospace"
        fontWeight="700"
        fill="#B45309"
      >
        Rip bevel at a = {Math.round(cleatAngle)}°
      </text>
    </svg>
  );
};

/* ---------- Step 2 SVG: Wall Elevation with Mounted Battens ---------- */
const WallElevationBattensSvg: React.FC<{
  wallW: number;
  wallH: number;
  nSplits: number;
  segH: number;
  cleatYsFull: number[];
  beamBottomGap: number;
  cleatFlat: number;
  beamHeightLong: number;
}> = ({ wallW, wallH, nSplits, segH, cleatYsFull, beamBottomGap, cleatFlat, beamHeightLong }) => {
  const padX = 110;
  const padY = 48;
  const maxW = 640 - padX * 2;
  const maxH = 380 - padY * 2;
  const scale = Math.min(maxW / wallW, maxH / wallH);
  const drawW = wallW * scale;
  const drawH = wallH * scale;
  const x0 = (640 - drawW) * 0.5;
  const y0 = (380 - drawH) * 0.5;
  const toY = (yMm: number) => y0 + drawH - yMm * scale;

  return (
    <svg viewBox="0 0 640 380" className="w-full h-full max-h-[460px]">
      {/* Backing wall area */}
      <rect
        x={x0}
        y={y0}
        width={drawW}
        height={drawH}
        fill="#ECEAE4"
        stroke="#52525B"
        strokeWidth="2"
      />

      {/* Floor datum line */}
      <line x1={x0 - 28} y1={y0 + drawH} x2={x0 + drawW + 28} y2={y0 + drawH} stroke="#18181B" strokeWidth="2.5" />
      <text x={x0 + drawW * 0.5} y={y0 + drawH + 20} textAnchor="middle" fontSize="11" fontFamily="JetBrains Mono, monospace" fill="#52525B">
        Floor Datum (Y = 0) · Span {Math.round(wallW)} mm
      </text>

      {/* Split tier seam lines */}
      {nSplits > 1 &&
        Array.from({ length: nSplits - 1 }, (_, i) => {
          const sy = toY((i + 1) * segH);
          return (
            <line
              key={i}
              x1={x0}
              y1={sy}
              x2={x0 + drawW}
              y2={sy}
              stroke="#B45309"
              strokeWidth="1.5"
              strokeDasharray="6 5"
            />
          );
        })}

      {/* Horizontal batten rails */}
      {cleatYsFull.map((cy, idx) => {
        const yTop = toY(cy + cleatFlat);
        const hPx = Math.max(5, beamHeightLong * scale);
        return (
          <g key={idx}>
            <rect
              x={x0}
              y={yTop}
              width={drawW}
              height={hPx}
              fill="#DC2626"
              fillOpacity="0.82"
              stroke="#991B1B"
              strokeWidth="1"
            />
            {/* Fastener tick marks */}
            {(() => {
              const fastenerCount = Math.max(3, Math.round(wallW / 600));
              return Array.from({ length: fastenerCount }, (_, k) => {
                const fx = x0 + ((k + 0.5) / fastenerCount) * drawW;
                return (
                  <circle key={k} cx={fx} cy={yTop + hPx * 0.5} r="2" fill="#FEF2F2" />
                );
              });
            })()}
            <line x1={x0 + drawW + 4} y1={yTop + hPx} x2={x0 + drawW + 18} y2={yTop + hPx} stroke="#DC2626" strokeWidth="1" />
            <text
              x={x0 + drawW + 22}
              y={yTop + hPx * 0.5}
              dominantBaseline="central"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="600"
              fill="#991B1B"
            >
              B{idx + 1}: {Math.round(cy + beamBottomGap)} mm
            </text>
          </g>
        );
      })}

      {/* Height dimension on left */}
      <line x1={x0 - 20} y1={y0} x2={x0 - 20} y2={y0 + drawH} stroke="#18181B" strokeWidth="1.2" />
      <text
        x={x0 - 28}
        y={y0 + drawH * 0.5}
        textAnchor="end"
        dominantBaseline="central"
        fontSize="11"
        fontFamily="JetBrains Mono, monospace"
        fill="#3F3F46"
      >
        {Math.round(wallH)} mm
      </text>
    </svg>
  );
};

/* ---------- Step 3 SVG: Animated Hang Cross-Section ---------- */
const HangCrossSectionSvg: React.FC<{
  cleatFlat: number;
  cleatDepth: number;
  cleatAngle: number;
  safeBevel: number;
  beamBottomGap: number;
  beamHeightLong: number;
  beamHeightShort: number;
  wallOffset: number;
  totalBeamDepth: number;
  cleatClearance: number;
  slatShiftOut: number;
  slatLiftUp: number;
  hangPct: number;
}> = ({
  cleatFlat,
  cleatDepth,
  cleatAngle,
  safeBevel,
  beamBottomGap,
  beamHeightLong,
  beamHeightShort,
  wallOffset,
  totalBeamDepth,
  cleatClearance,
  slatShiftOut,
  slatLiftUp,
  hangPct,
}) => {
  // Coordinate system: X = distance left from wall face (z = 0 at wallX, +z goes LEFT), Y = height up
  const s = Math.min(2.15, 220 / Math.max(90, cleatFlat + 20));
  const wallX = 500;
  const notchBotY = 278; // Final seated notch bottom shelf Y on screen

  const toX = (zMm: number) => wallX - zMm * s;
  const toY = (yRelMm: number) => notchBotY - yRelMm * s;

  const hasSpacer = wallOffset > 0.01;
  const bBot = beamBottomGap;
  const bTopShort = cleatFlat - safeBevel;
  const bTopLong = cleatFlat;

  const beamPts = hasSpacer
    ? [
        `${toX(0)},${toY(bBot)}`,
        `${toX(totalBeamDepth)},${toY(bBot)}`,
        `${toX(totalBeamDepth)},${toY(bTopLong)}`,
        `${toX(wallOffset)},${toY(bTopShort)}`,
        `${toX(0)},${toY(bTopShort)}`,
      ].join(' ')
    : [
        `${toX(0)},${toY(bBot)}`,
        `${toX(totalBeamDepth)},${toY(bBot)}`,
        `${toX(totalBeamDepth)},${toY(bTopLong)}`,
        `${toX(0)},${toY(bTopShort)}`,
      ].join(' ');

  // Slat polygon translated by (slatShiftOut left, slatLiftUp up)
  const sz = (zLocal: number) => toX(wallOffset + slatShiftOut + zLocal);
  const sy = (yLocal: number) => toY(slatLiftUp + yLocal);
  const slatOuterZ = cleatDepth + 58;
  const slatBotExt = -55;
  const slatTopExt = cleatFlat + 55;

  const slatPts = [
    `${sz(slatOuterZ)},${sy(slatBotExt)}`,
    `${sz(0)},${sy(slatBotExt)}`,
    `${sz(0)},${sy(0)}`,
    `${sz(cleatDepth)},${sy(0)}`,
    `${sz(cleatDepth)},${sy(cleatFlat)}`,
    `${sz(0)},${sy(cleatFlat - safeBevel)}`,
    `${sz(0)},${sy(slatTopExt)}`,
    `${sz(slatOuterZ)},${sy(slatTopExt)}`,
  ].join(' ');

  const isSeated = hangPct >= 98;
  const showClearanceCallout = hangPct >= 20 && hangPct <= 75;

  return (
    <svg viewBox="0 0 640 380" className="w-full h-full max-h-[460px]">
      <defs>
        <pattern id="wallStripe" width="10" height="10" patternTransform="rotate(-45)" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="0" y2="10" stroke="#D4D4D8" strokeWidth="2" />
        </pattern>
      </defs>

      {/* Backing Wall */}
      <rect x={wallX} y={18} width={115} height={344} fill="url(#wallStripe)" stroke="#71717A" strokeWidth="1.5" />
      <text x={wallX + 58} y={40} textAnchor="middle" fontSize="11" fontFamily="JetBrains Mono, monospace" fontWeight="700" fill="#52525B">
        WALL
      </text>

      {/* Wall offset dashed guide line */}
      {hasSpacer && (
        <>
          <line
            x1={toX(wallOffset)}
            y1={24}
            x2={toX(wallOffset)}
            y2={356}
            stroke="#B45309"
            strokeWidth="1"
            strokeDasharray="4 4"
          />
          <line x1={toX(0)} y1={346} x2={toX(wallOffset)} y2={346} stroke="#B45309" strokeWidth="1.5" />
          <text
            x={toX(wallOffset * 0.5)}
            y={339}
            textAnchor="middle"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="600"
            fill="#92400E"
          >
            {Math.round(wallOffset)} mm gap
          </text>
        </>
      )}

      {/* Fixed Wall Batten Beam */}
      <polygon
        points={beamPts}
        fill="#DC2626"
        fillOpacity="0.28"
        stroke="#DC2626"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <text
        x={toX(totalBeamDepth * 0.5)}
        y={toY(bBot + (bTopShort - bBot) * 0.45)}
        textAnchor="middle"
        fontSize="10"
        fontFamily="JetBrains Mono, monospace"
        fontWeight="700"
        fill="#991B1B"
      >
        {beamHeightLong}/{beamHeightShort}
      </text>

      {/* Moving Interlocking Slat */}
      <polygon
        points={slatPts}
        fill="#EADEC9"
        fillOpacity="0.88"
        stroke={isSeated ? '#15803D' : '#18181B'}
        strokeWidth="2.6"
        strokeLinejoin="round"
      />

      {/* Flush locked bevel highlight when seated */}
      {isSeated && (
        <>
          <line
            x1={toX(totalBeamDepth)}
            y1={toY(bTopLong)}
            x2={toX(wallOffset)}
            y2={toY(bTopShort)}
            stroke="#15803D"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <text
            x={toX(wallOffset + cleatDepth + 28)}
            y={toY(bTopLong + 28)}
            textAnchor="end"
            fontSize="12"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="700"
            fill="#15803D"
          >
            Locked {Math.round(cleatAngle)}° bevel flush
          </text>
        </>
      )}

      {/* Entry Clearance Highlight in Position 1 */}
      {showClearanceCallout && (
        <g>
          <line
            x1={toX(totalBeamDepth) - 6}
            y1={toY(bTopLong)}
            x2={sz(0) + 12}
            y2={toY(bTopLong)}
            stroke="#DC2626"
            strokeWidth="1.2"
            strokeDasharray="3 2"
          />
          <line
            x1={sz(0) - 8}
            y1={sy(cleatFlat - safeBevel)}
            x2={toX(totalBeamDepth) + 6}
            y2={sy(cleatFlat - safeBevel)}
            stroke="#15803D"
            strokeWidth="1.2"
            strokeDasharray="3 2"
          />
          <text
            x={toX(totalBeamDepth) - 10}
            y={(toY(bTopLong) + sy(cleatFlat - safeBevel)) * 0.5}
            textAnchor="end"
            dominantBaseline="central"
            fontSize="11"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="700"
            fill="#DC2626"
          >
            clearance: {Math.round(cleatClearance)} mm
          </text>
        </g>
      )}

      {/* Slat label */}
      <text
        x={sz(cleatDepth + 29)}
        y={sy(cleatFlat * 0.5)}
        textAnchor="middle"
        fontSize="11"
        fontFamily="JetBrains Mono, monospace"
        fontWeight="700"
        fill="#57534E"
      >
        SLAT
      </text>

      {/* Motion hint arrow */}
      {!isSeated && (
        <text
          x={20}
          y={34}
          fontSize="11"
          fontFamily="JetBrains Mono, monospace"
          fill="#52525B"
        >
          {hangPct < 60 ? '→ Slide horizontally toward wall' : '↓ Drop straight down onto bevel'}
        </text>
      )}
    </svg>
  );
};

/* ---------- Step 4 SVG: Sequential Slat Hanging ---------- */
const HangSequenceElevationSvg: React.FC<{
  wallW: number;
  wallH: number;
  actualW: number;
  xOffset: number;
  nSlats: number;
  nSplits: number;
  segH: number;
  pitch: number;
  slatThick: number;
  slatGap: number;
  cleatYsFull: number[];
  beamBottomGap: number;
  cleatFlat: number;
  mountedCount: number;
  slatHeights: number[];
  maxDepth: number;
}> = ({
  wallW,
  wallH,
  actualW,
  xOffset,
  nSlats,
  nSplits,
  segH,
  pitch,
  slatThick,
  slatGap,
  cleatYsFull,
  beamBottomGap,
  cleatFlat,
  mountedCount,
  slatHeights,
  maxDepth,
}) => {
  const padX = 70;
  const padY = 48;
  const scale = Math.min((640 - padX * 2) / wallW, (380 - padY * 2) / wallH);
  const drawW = wallW * scale;
  const drawH = wallH * scale;
  const x0 = (640 - drawW) * 0.5;
  const y0 = (380 - drawH) * 0.5;
  const toY = (yMm: number) => y0 + drawH - yMm * scale;

  return (
    <svg viewBox="0 0 640 380" className="w-full h-full max-h-[460px]">
      <rect x={x0} y={y0} width={drawW} height={drawH} fill="#ECEAE4" stroke="#A1A1AA" strokeWidth="1.5" />

      {/* Exposed wall battens behind slats */}
      {cleatYsFull.map((cy, idx) => (
        <rect
          key={idx}
          x={x0}
          y={toY(cy + cleatFlat)}
          width={drawW}
          height={Math.max(4, (cleatFlat - beamBottomGap) * scale)}
          fill="#DC2626"
          fillOpacity="0.6"
        />
      ))}

      {/* Mounted slats */}
      {Array.from({ length: mountedCount }, (_, i) => {
        const sx = x0 + (xOffset + i * pitch) * scale;
        const sw = Math.max(1.5, slatThick * scale);
        const depthNorm = Math.min(1, (slatHeights[i] ?? maxDepth) / Math.max(1, maxDepth));
        const fillTone = i === mountedCount - 1 ? '#D97706' : depthNorm > 0.72 ? '#8B6242' : '#A67C52';
        return (
          <rect
            key={i}
            x={sx}
            y={y0}
            width={sw}
            height={drawH}
            fill={fillTone}
            opacity={i === mountedCount - 1 ? 0.96 : 0.9}
          />
        );
      })}

      {/* Next ghost slat hint */}
      {mountedCount < nSlats && (
        <rect
          x={x0 + (xOffset + mountedCount * pitch) * scale}
          y={y0 - 12}
          width={Math.max(2, slatThick * scale)}
          height={drawH}
          fill="none"
          stroke="#B45309"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />
      )}

      {/* Split line */}
      {nSplits > 1 &&
        Array.from({ length: nSplits - 1 }, (_, i) => (
          <line
            key={i}
            x1={x0}
            y1={toY((i + 1) * segH)}
            x2={x0 + drawW}
            y2={toY((i + 1) * segH)}
            stroke="#18181B"
            strokeWidth="1"
            strokeDasharray="5 4"
            opacity="0.55"
          />
        ))}

      <text x={x0 + drawW * 0.5} y={y0 + drawH + 22} textAnchor="middle" fontSize="11" fontFamily="JetBrains Mono, monospace" fill="#52525B">
        Center offset {Math.round(xOffset)} mm · Gap {Math.round(slatGap)} mm · Span {Math.round(actualW)} mm
      </text>
    </svg>
  );
};

/* ---------- Step 5 SVG: Final Assembly Side Verification ---------- */
const FinalInspectionSvg: React.FC<{
  wallW: number;
  wallH: number;
  segH: number;
  nSplits: number;
  cleatYsFull: number[];
  beamBottomGap: number;
  cleatFlat: number;
  beamHeightLong: number;
  beamHeightShort: number;
  wallOffset: number;
  totalBeamDepth: number;
  cleatDepth: number;
  safeBevel: number;
}> = ({
  wallH,
  cleatYsFull,
  beamBottomGap,
  cleatFlat,
  wallOffset,
  totalBeamDepth,
  cleatDepth,
  safeBevel,
}) => {
  const padY = 42;
  const maxH = 380 - padY * 2;
  const scale = maxH / Math.max(400, wallH);
  const drawH = wallH * scale;
  const y0 = (380 - drawH) * 0.5;
  const toY = (yMm: number) => y0 + drawH - yMm * scale;
  const wallX = 430;
  const gapPx = Math.min(70, Math.max(wallOffset > 0 ? 18 : 0, wallOffset * 0.9));
  const slatBackX = wallX - gapPx;
  const slatFrontX = slatBackX - 58;

  return (
    <svg viewBox="0 0 640 380" className="w-full h-full max-h-[460px]">
      <defs>
        <pattern id="inspectWall" width="8" height="8" patternTransform="rotate(-45)" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="0" y2="8" stroke="#D4D4D8" strokeWidth="1.5" />
        </pattern>
      </defs>

      {/* Wall */}
      <rect x={wallX} y={y0 - 12} width={84} height={drawH + 24} fill="url(#inspectWall)" stroke="#71717A" strokeWidth="1.5" />

      {/* Floor */}
      <line x1={200} y1={y0 + drawH} x2={540} y2={y0 + drawH} stroke="#18181B" strokeWidth="2.5" />

      {/* Seated slat side silhouette */}
      <rect
        x={slatFrontX}
        y={y0}
        width={slatBackX - slatFrontX}
        height={drawH}
        fill="#EADEC9"
        stroke="#18181B"
        strokeWidth="2"
      />

      {/* Seated wall battens at full height positions */}
      {cleatYsFull.map((cy, idx) => {
        const yB = toY(cy + beamBottomGap);
        const yT = toY(cy + cleatFlat);
        const notchD = Math.min(26, Math.max(10, cleatDepth * 0.65));
        const yBevel = toY(cy + cleatFlat - safeBevel);
        return (
          <g key={idx}>
            <polygon
              points={`${wallX},${yB} ${slatBackX - notchD},${yB} ${slatBackX - notchD},${yT} ${slatBackX},${yBevel} ${wallX},${yBevel}`}
              fill="#DC2626"
              fillOpacity="0.82"
              stroke="#991B1B"
              strokeWidth="1"
            />
            <text
              x={slatFrontX - 16}
              y={(yB + yT) * 0.5}
              textAnchor="end"
              dominantBaseline="central"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="600"
              fill="#15803D"
            >
              ✓ B{idx + 1} @ {Math.round(cy + beamBottomGap)} mm
            </text>
          </g>
        );
      })}

      {/* Wall offset dimension if enabled */}
      {wallOffset > 0 && (
        <>
          <line x1={slatBackX} y1={y0 - 16} x2={wallX} y2={y0 - 16} stroke="#B45309" strokeWidth="1.5" />
          <text
            x={(slatBackX + wallX) * 0.5}
            y={y0 - 22}
            textAnchor="middle"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="700"
            fill="#92400E"
          >
            {Math.round(wallOffset)} mm
          </text>
        </>
      )}

      <text x={wallX + 42} y={y0 + drawH + 22} textAnchor="middle" fontSize="10" fontFamily="JetBrains Mono, monospace" fill="#52525B">
        Total batten: {totalBeamDepth} mm
      </text>
    </svg>
  );
};
