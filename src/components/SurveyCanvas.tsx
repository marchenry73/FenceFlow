import React, { useMemo, useRef, useState } from 'react';
import { Undo2, Trash2, DoorOpen, PenTool, CornerDownLeft, Check } from 'lucide-react';
import type { DrawnGate, DrawnPoint, GateMounting, WebFenceRun } from '../types';
import { FENCE_TYPE_LABELS, GATE_MOUNTING_LABELS } from '../utils/format';

interface SurveyCanvasProps {
  runs: WebFenceRun[];
  activeRunId: string;
  pixelsPerFoot: number;
  onSelectRun: (runId: string) => void;
  onUpdateRun: (runId: string, updater: (run: WebFenceRun) => WebFenceRun) => void;
  onChangeCalibration: (pxPerFoot: number) => void;
}

const CANVAS_W = 680;
const CANVAS_H = 440;

function dist(a: DrawnPoint, b: DrawnPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function projectOntoSegment(p: DrawnPoint, a: DrawnPoint, b: DrawnPoint): { point: DrawnPoint; d: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return { point: a, d: dist(p, a) };
  const t = Math.max(0.08, Math.min(0.92, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return { point: proj, d: dist(p, proj) };
}

export const SurveyCanvas: React.FC<SurveyCanvasProps> = ({
  runs,
  activeRunId,
  pixelsPerFoot,
  onSelectRun,
  onUpdateRun,
  onChangeCalibration,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [tool, setTool] = useState<'draw' | 'gate'>('draw');
  const [snapFt, setSnapFt] = useState<number>(5);
  const [gateWidthFt, setGateWidthFt] = useState<number>(5);
  const [gateMounting, setGateMounting] = useState<GateMounting>('LINE');
  const [hoverPoint, setHoverPoint] = useState<DrawnPoint | null>(null);

  const activeRun = runs.find((r) => r.id === activeRunId) ?? runs[0];
  const gridStepPx = Math.max(12, pixelsPerFoot * 5);

  const getSvgCoords = (e: React.MouseEvent<SVGSVGElement>): DrawnPoint | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const rawX = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const rawY = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
    const snapPx = Math.max(1, snapFt * pixelsPerFoot);
    const x = Math.round(rawX / snapPx) * snapPx;
    const y = Math.round(rawY / snapPx) * snapPx;
    return {
      x: Math.max(10, Math.min(CANVAS_W - 10, x)),
      y: Math.max(10, Math.min(CANVAS_H - 10, y)),
    };
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!activeRun) return;
    const pt = getSvgCoords(e);
    if (!pt) return;

    if (tool === 'draw') {
      onUpdateRun(activeRun.id, (run) => {
        const last = run.points[run.points.length - 1];
        if (last && dist(last, pt) < 4) return run;
        return {
          ...run,
          manualLinearFeet: null,
          points: [...run.points, pt],
        };
      });
    } else if (tool === 'gate') {
      onUpdateRun(activeRun.id, (run) => {
        let gatePos = pt;
        if (run.points.length >= 2) {
          let best = { point: pt, d: Infinity };
          const segCount = run.closedLoop ? run.points.length : run.points.length - 1;
          for (let i = 0; i < segCount; i++) {
            const a = run.points[i];
            const b = run.points[(i + 1) % run.points.length];
            const proj = projectOntoSegment(pt, a, b);
            if (proj.d < best.d) best = proj;
          }
          if (best.d < 48) gatePos = best.point;
        }
        const newGate: DrawnGate = {
          x: Math.round(gatePos.x),
          y: Math.round(gatePos.y),
          widthFt: gateWidthFt,
          mounting: gateMounting,
          swing: 'IN',
        };
        return {
          ...run,
          gates: [...run.gates, newGate],
        };
      });
    }
  };

  const activeDrawnLengthFt = useMemo(() => {
    if (!activeRun || activeRun.points.length < 2) return 0;
    let totalPx = 0;
    const pts = activeRun.points;
    for (let i = 0; i < pts.length - 1; i++) {
      totalPx += dist(pts[i], pts[i + 1]);
    }
    if (activeRun.closedLoop && pts.length >= 3) {
      totalPx += dist(pts[pts.length - 1], pts[0]);
    }
    return totalPx / pixelsPerFoot;
  }, [activeRun, pixelsPerFoot]);

  const gridLines = useMemo(() => {
    const vertical: number[] = [];
    const horizontal: number[] = [];
    for (let x = gridStepPx; x < CANVAS_W; x += gridStepPx) vertical.push(x);
    for (let y = gridStepPx; y < CANVAS_H; y += gridStepPx) horizontal.push(y);
    return { vertical, horizontal };
  }, [gridStepPx]);

  return (
    <div className="bg-white border border-[#D7DEE8] rounded-md overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#D7DEE8] bg-[#F7F8FA]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTool('draw')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tool === 'draw'
                ? 'bg-[#0F1826] text-white'
                : 'bg-white text-[#3A4048] border border-[#D7DEE8] hover:bg-[#EEF0F4]'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            Draw Fence
          </button>
          <button
            type="button"
            onClick={() => setTool('gate')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tool === 'gate'
                ? 'bg-[#FF5A1F] text-white'
                : 'bg-white text-[#3A4048] border border-[#D7DEE8] hover:bg-[#EEF0F4]'
            }`}
          >
            <DoorOpen className="w-3.5 h-3.5" />
            Place Gate
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {tool === 'gate' ? (
            <>
              <label className="flex items-center gap-1.5 text-[#3A4048]">
                <span>Width</span>
                <select
                  value={gateWidthFt}
                  onChange={(e) => setGateWidthFt(Number(e.target.value))}
                  className="bg-white border border-[#D7DEE8] rounded px-2 py-1 text-xs font-mono tabular-nums text-[#12151A]"
                >
                  {[3, 4, 5, 6, 8, 10, 12].map((w) => (
                    <option key={w} value={w}>
                      {w} ft
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1.5 text-[#3A4048]">
                <span>Mount</span>
                <select
                  value={gateMounting}
                  onChange={(e) => setGateMounting(e.target.value as GateMounting)}
                  className="bg-white border border-[#D7DEE8] rounded px-2 py-1 text-xs text-[#12151A]"
                >
                  {(Object.keys(GATE_MOUNTING_LABELS) as GateMounting[]).map((m) => (
                    <option key={m} value={m}>
                      {GATE_MOUNTING_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <>
              <label className="flex items-center gap-1.5 text-[#3A4048]">
                <span>Snap</span>
                <select
                  value={snapFt}
                  onChange={(e) => setSnapFt(Number(e.target.value))}
                  className="bg-white border border-[#D7DEE8] rounded px-2 py-1 text-xs font-mono tabular-nums text-[#12151A]"
                >
                  <option value={1}>1 ft</option>
                  <option value={5}>5 ft</option>
                  <option value={10}>10 ft</option>
                </select>
              </label>
              <label className="flex items-center gap-1.5 text-[#3A4048]">
                <span>Scale</span>
                <select
                  value={pixelsPerFoot}
                  onChange={(e) => onChangeCalibration(Number(e.target.value))}
                  className="bg-white border border-[#D7DEE8] rounded px-2 py-1 text-xs font-mono tabular-nums text-[#12151A]"
                >
                  <option value={4}>4 px/ft (Wide Lot)</option>
                  <option value={5}>5 px/ft (Commercial)</option>
                  <option value={6}>6 px/ft (Standard)</option>
                  <option value={10}>10 px/ft (Compact)</option>
                </select>
              </label>
            </>
          )}

          {activeRun && (
            <>
              <button
                type="button"
                onClick={() =>
                  onUpdateRun(activeRun.id, (r) => ({ ...r, closedLoop: !r.closedLoop }))
                }
                disabled={activeRun.points.length < 3}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  activeRun.closedLoop
                    ? 'bg-[#0E8C7B]/10 border-[#0E8C7B] text-[#07473D]'
                    : 'bg-white border-[#D7DEE8] text-[#3A4048] hover:bg-[#EEF0F4]'
                }`}
              >
                {activeRun.closedLoop ? <Check className="w-3 h-3" /> : <CornerDownLeft className="w-3 h-3" />}
                Closed Loop
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateRun(activeRun.id, (r) => ({
                    ...r,
                    points: r.points.slice(0, -1),
                    closedLoop: r.points.length <= 3 ? false : r.closedLoop,
                  }))
                }
                disabled={activeRun.points.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D7DEE8] bg-white text-[#3A4048] hover:bg-[#EEF0F4] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Undo2 className="w-3 h-3" />
                Undo
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateRun(activeRun.id, (r) => ({
                    ...r,
                    points: [],
                    gates: [],
                    closedLoop: false,
                  }))
                }
                disabled={activeRun.points.length === 0 && activeRun.gates.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D7DEE8] bg-white text-[#E5484D] hover:bg-[#E5484D]/5 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
            </>
          )}
        </div>
      </div>

      {/* SVG Engineering Plan Grid */}
      <div className="relative bg-[#0F1826]">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
          onClick={handleCanvasClick}
          onMouseMove={(e) => setHoverPoint(getSvgCoords(e))}
          onMouseLeave={() => setHoverPoint(null)}
          className="w-full h-[380px] md:h-[420px] block cursor-crosshair select-none"
          role="img"
          aria-label="Interactive Fence Survey Plan Canvas"
        >
          {/* Grid lines */}
          {gridLines.vertical.map((x) => (
            <line key={`v-${x}`} x1={x} y1={0} x2={x} y2={CANVAS_H} stroke="#1E2A3D" strokeWidth={1} />
          ))}
          {gridLines.horizontal.map((y) => (
            <line key={`h-${y}`} x1={0} y1={y} x2={CANVAS_W} y2={y} stroke="#1E2A3D" strokeWidth={1} />
          ))}

          {/* Scale bar */}
          <g transform="translate(20, 412)">
            <line x1={0} y1={0} x2={pixelsPerFoot * 20} y2={0} stroke="#AEBBCC" strokeWidth={2} />
            <line x1={0} y1={-4} x2={0} y2={4} stroke="#AEBBCC" strokeWidth={2} />
            <line x1={pixelsPerFoot * 20} y1={-4} x2={pixelsPerFoot * 20} y2={4} stroke="#AEBBCC" strokeWidth={2} />
            <text x={pixelsPerFoot * 20 + 8} y={4} fill="#AEBBCC" fontSize={11} fontFamily="IBM Plex Mono, monospace">
              20 ft
            </text>
          </g>

          {/* Render all fence runs */}
          {runs.map((run) => {
            const isActive = run.id === activeRun?.id;
            const strokeColor = isActive ? '#FF5A1F' : '#0E8C7B';
            const pts = run.points;
            const segCount = run.closedLoop && pts.length >= 3 ? pts.length : Math.max(0, pts.length - 1);

            return (
              <g key={run.id} onClick={() => !isActive && onSelectRun(run.id)}>
                {/* Segments */}
                {Array.from({ length: segCount }).map((_, idx) => {
                  const a = pts[idx];
                  const b = pts[(idx + 1) % pts.length];
                  const lengthFt = dist(a, b) / pixelsPerFoot;
                  const midX = (a.x + b.x) / 2;
                  const midY = (a.y + b.y) / 2;
                  return (
                    <g key={`${run.id}-seg-${idx}`}>
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke={strokeColor}
                        strokeWidth={isActive ? 3.5 : 2.5}
                        strokeLinecap="round"
                      />
                      <rect
                        x={midX - 24}
                        y={midY - 10}
                        width={48}
                        height={18}
                        rx={3}
                        fill="#090E17"
                        fillOpacity={0.88}
                        stroke={strokeColor}
                        strokeOpacity={0.5}
                        strokeWidth={1}
                      />
                      <text
                        x={midX}
                        y={midY + 3}
                        textAnchor="middle"
                        fill="#F7F8FA"
                        fontSize={10.5}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {lengthFt.toFixed(1)}&apos;
                      </text>
                    </g>
                  );
                })}

                {/* Vertices / Posts */}
                {pts.map((p, idx) => (
                  <circle
                    key={`${run.id}-pt-${idx}`}
                    cx={p.x}
                    cy={p.y}
                    r={isActive ? 5 : 4}
                    fill={idx === 0 ? '#FFFFFF' : strokeColor}
                    stroke="#090E17"
                    strokeWidth={1.5}
                  />
                ))}

                {/* Gates */}
                {run.gates.map((gate, gIdx) => (
                  <g
                    key={`${run.id}-gate-${gIdx}`}
                    transform={`translate(${gate.x}, ${gate.y})`}
                    className="cursor-pointer"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onUpdateRun(run.id, (r) => ({
                        ...r,
                        gates: r.gates.filter((_, idx) => idx !== gIdx),
                      }));
                    }}
                  >
                    <circle r={11} fill="#FF5A1F" stroke="#FFFFFF" strokeWidth={2} />
                    <text
                      y={3.5}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize={9.5}
                      fontWeight={700}
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {gate.widthFt}&apos;
                    </text>
                    <title>{`${gate.widthFt}ft Gate (${gate.mounting}) — click to remove`}</title>
                  </g>
                ))}
              </g>
            );
          })}

          {/* Live rubber-band preview while drawing */}
          {tool === 'draw' && activeRun && hoverPoint && activeRun.points.length > 0 && !activeRun.closedLoop && (
            <g pointerEvents="none">
              <line
                x1={activeRun.points[activeRun.points.length - 1].x}
                y1={activeRun.points[activeRun.points.length - 1].y}
                x2={hoverPoint.x}
                y2={hoverPoint.y}
                stroke="#FFC49A"
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              <text
                x={(activeRun.points[activeRun.points.length - 1].x + hoverPoint.x) / 2}
                y={(activeRun.points[activeRun.points.length - 1].y + hoverPoint.y) / 2 - 8}
                textAnchor="middle"
                fill="#FFC49A"
                fontSize={11}
                fontFamily="IBM Plex Mono, monospace"
              >
                {(dist(activeRun.points[activeRun.points.length - 1], hoverPoint) / pixelsPerFoot).toFixed(1)} ft
              </text>
            </g>
          )}

          {hoverPoint && (
            <circle
              cx={hoverPoint.x}
              cy={hoverPoint.y}
              r={4}
              fill="none"
              stroke={tool === 'gate' ? '#FF5A1F' : '#A9EEE1'}
              strokeWidth={1.5}
              pointerEvents="none"
            />
          )}
        </svg>

        {activeRun && activeRun.points.length === 0 && activeRun.manualLinearFeet !== null && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="bg-[#090E17]/90 border border-[#1E2A3D] px-5 py-3.5 rounded text-center max-w-sm">
              <p className="text-sm font-medium text-white">
                Using typed footage ({activeRun.manualLinearFeet} LF)
              </p>
              <p className="text-xs text-[#AEBBCC] mt-1">
                Click anywhere on the grid to switch this run to a drawn survey plan.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Footer status legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#F7F8FA] border-t border-[#D7DEE8] text-xs text-[#3A4048]">
        <div className="flex items-center gap-2">
          <span className="font-medium text-[#0F1826]">{activeRun?.label ?? 'Run'}</span>
          <span aria-hidden="true">·</span>
          <span>{activeRun ? FENCE_TYPE_LABELS[activeRun.fenceType] : ''}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {activeRun?.manualLinearFeet !== null && activeRun?.manualLinearFeet !== undefined
              ? `${activeRun.manualLinearFeet} LF (typed)`
              : `${activeDrawnLengthFt.toFixed(1)} LF (drawn)`}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{activeRun?.gates.length ?? 0} gates</span>
        </div>
        <span className="text-[#5A6577]">
          {tool === 'draw'
            ? 'Click grid to add fence vertices · Click a gate circle to remove it'
            : 'Click along a fence line to place a gate marker'}
        </span>
      </div>
    </div>
  );
};
