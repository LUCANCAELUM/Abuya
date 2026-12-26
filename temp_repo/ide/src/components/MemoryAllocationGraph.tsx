import React, { useMemo, useState } from "react";
import {
  buildMemoryGraphLayout,
  computeMemoryGraphDiff,
  type RuntimeStepSnapshot,
} from "../utils/runtimeInspectorHelpers";

interface MemoryAllocationGraphProps {
  snapshot: RuntimeStepSnapshot | null;
  prevSnapshot?: RuntimeStepSnapshot | null;
}

function edgeStroke(
  ownership: "owned" | "borrow-shared" | "borrow-mut" | "value",
  dropped: boolean,
): { color: string; dash?: string; label: string } {
  if (dropped) {
    return { color: "#475569", dash: "4 3", label: "dropped" };
  }
  switch (ownership) {
    case "owned":
      return { color: "#2DD4BF", label: "^" };
    case "borrow-mut":
      return { color: "#F59E0B", dash: "5 2", label: "&!" };
    case "borrow-shared":
      return { color: "#38BDF8", dash: "3 3", label: "&" };
    default:
      return { color: "#94A3B8", label: "val" };
  }
}

export const MemoryAllocationGraph: React.FC<MemoryAllocationGraphProps> = ({
  snapshot,
  prevSnapshot = null,
}) => {
  const [selectedHandleId, setSelectedHandleId] = useState<number | null>(null);
  const layout = useMemo(() => buildMemoryGraphLayout(snapshot), [snapshot]);
  const stepDiff = useMemo(
    () => computeMemoryGraphDiff(snapshot, prevSnapshot),
    [snapshot, prevSnapshot],
  );

  if (!snapshot) {
    return (
      <div className="rounded border border-[#1F242D] bg-[#0A0D12] p-4 text-center text-xs text-slate-500">
        Run or step through a program to visualize stack and heap memory allocations.
      </div>
    );
  }

  return (
    <div
      data-testid="memory-allocation-graph"
      className="overflow-hidden rounded border border-[#1F242D] bg-[#0A0D12]"
    >
      {/* Header & Utilization Meter */}
      <div className="border-b border-[#1F242D] bg-[#161A21]/60 px-2.5 py-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-slate-200">Stack &amp; Heap Memory Graph</span>
          <span className="font-mono text-[10px] tabular-nums text-slate-300">
            <span className="text-[#2DD4BF] transition-colors duration-200">{layout.liveBytes} B</span>
            <span className="text-slate-500"> / {layout.peakBytes} B peak ({layout.utilizationPct}%)</span>
          </span>
        </div>
        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded bg-[#0A0D12]">
          <div
            className="h-full bg-[#2DD4BF] transition-[width,background-color] duration-300 ease-out"
            style={{ width: `${Math.max(layout.liveBytes > 0 ? 4 : 0, Math.min(100, layout.utilizationPct))}%` }}
          />
        </div>
      </div>

      {/* SVG Graph Viewport */}
      <div className="overflow-x-auto bg-[#020617] p-2">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="abuya-mem-svg h-auto w-full min-w-[350px]"
          role="img"
          aria-label="Stack frames and heap memory allocation graph"
        >
          {/* Column Captions */}
          <text
            x={14}
            y={10}
            fill="#94A3B8"
            fontSize="9"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            letterSpacing="0.06em"
          >
            CALL STACK ({layout.stackFrames.length})
          </text>
          <text
            x={234}
            y={10}
            fill="#94A3B8"
            fontSize="9"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            letterSpacing="0.06em"
          >
            REGION HEAP ({layout.heapBlocks.length})
          </text>

          {/* Center Divider */}
          <line
            x1={208}
            y1={14}
            x2={208}
            y2={layout.height - 8}
            stroke="#1F242D"
            strokeDasharray="3 4"
            strokeWidth={1}
          />

          {/* Connecting Edges (Stack Variable Slot -> Heap Allocation Block) */}
          {layout.edges.map((edge) => {
            const style = edgeStroke(edge.ownership, edge.dropped);
            const isHighlighted = selectedHandleId === null || selectedHandleId === edge.handleId;
            const dx = (edge.toX - edge.fromX) * 0.5;
            const pathD = `M ${edge.fromX} ${edge.fromY} C ${edge.fromX + dx} ${edge.fromY}, ${edge.toX - dx} ${edge.toY}, ${edge.toX} ${edge.toY}`;
            const midX = (edge.fromX + edge.toX) / 2;
            const midY = (edge.fromY + edge.toY) / 2;
            return (
              <g
                key={edge.id}
                className="abuya-mem-edge"
                opacity={isHighlighted ? 1 : 0.2}
              >
                <path
                  d={pathD}
                  fill="none"
                  className="abuya-mem-edge-path"
                  stroke={style.color}
                  strokeWidth={selectedHandleId === edge.handleId ? 2 : 1.35}
                  strokeDasharray={style.dash}
                />
                <circle
                  cx={0}
                  cy={0}
                  r={2.5}
                  fill={style.color}
                  className="abuya-mem-node"
                  style={{ transform: `translate(${edge.fromX}px, ${edge.fromY}px)` }}
                />
                <polygon
                  points="-5,-3 0,0 -5,3"
                  fill={style.color}
                  className="abuya-mem-node"
                  style={{ transform: `translate(${edge.toX}px, ${edge.toY}px)` }}
                />
                <g
                  className="abuya-mem-node"
                  style={{ transform: `translate(${midX}px, ${midY}px)` }}
                >
                  <rect
                    x={-10}
                    y={-7}
                    width={20}
                    height={13}
                    rx={3}
                    fill="#0A0D12"
                    stroke={style.color}
                    strokeWidth={0.75}
                    className="abuya-mem-rect"
                  />
                  <text
                    x={0}
                    y={2}
                    textAnchor="middle"
                    fill={style.color}
                    fontSize="8"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {style.label}
                  </text>
                </g>
              </g>
            );
          })}

          {/* Stack Frames & Binding Slots */}
          {layout.stackFrames.map((frame) => {
            const frameStroke = frame.isActive ? "#2DD4BF" : "#1F242D";
            const isEntered = stepDiff.enteredFrameIds.has(frame.frameId);
            return (
              <g
                key={frame.frameId}
                data-frame-state={isEntered ? "entered" : frame.isActive ? "active" : "idle"}
                className={`abuya-mem-node ${isEntered ? "abuya-mem-frame-enter" : ""}`}
                style={{ transform: `translate(${frame.x}px, ${frame.y}px)` }}
              >
                <rect
                  x={0}
                  y={0}
                  width={frame.width}
                  height={frame.height}
                  rx={5}
                  fill="#0F141D"
                  stroke={frameStroke}
                  strokeWidth={frame.isActive ? 1.25 : 1}
                  className="abuya-mem-rect"
                />
                <text
                  x={8}
                  y={14}
                  fill={frame.isActive ? "#2DD4BF" : "#E2E8F0"}
                  fontSize="10"
                  fontWeight="600"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {frame.fnName}
                </text>
                <text
                  x={frame.width - 8}
                  y={14}
                  textAnchor="end"
                  fill="#64748B"
                  fontSize="9"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  d{frame.depth}
                </text>

                {frame.slots.length === 0 ? (
                  <text
                    x={8}
                    y={34}
                    fill="#64748B"
                    fontSize="9"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    (empty frame)
                  </text>
                ) : (
                  frame.slots.map((slot) => {
                    const isSlotHighlighted =
                      selectedHandleId !== null && slot.handleId === selectedHandleId;
                    const isSlotUpdated = stepDiff.changedSlotIds.has(slot.id);
                    const slotLabel =
                      slot.name.length > 9 ? `${slot.name.slice(0, 8)}..` : slot.name;
                    const valLabel =
                      slot.value.length > 10 ? `${slot.value.slice(0, 9)}..` : slot.value;
                    const relX = slot.x - frame.x;
                    const relY = slot.y - frame.y;
                    return (
                      <g
                        key={slot.id}
                        data-slot-state={isSlotUpdated ? "updated" : "steady"}
                        className="abuya-mem-node"
                        style={{
                          transform: `translate(${relX}px, ${relY}px)`,
                          cursor: slot.handleId !== undefined ? "pointer" : "default",
                        }}
                        onClick={() =>
                          setSelectedHandleId((prev) =>
                            slot.handleId === undefined ? null : prev === slot.handleId ? null : slot.handleId,
                          )
                        }
                      >
                        <rect
                          x={0}
                          y={0}
                          width={slot.width}
                          height={slot.height}
                          rx={3}
                          fill={isSlotHighlighted ? "#16202C" : "#161A21"}
                          stroke={isSlotHighlighted ? "#2DD4BF" : isSlotUpdated ? "#FBBF24" : "#1F242D"}
                          strokeWidth={1}
                          className={`abuya-mem-rect ${isSlotUpdated ? "abuya-mem-slot-changed" : ""}`}
                        />
                        <text
                          x={6}
                          y={15}
                          fill="#E2E8F0"
                          fontSize="9.5"
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {slotLabel}
                        </text>
                        <text
                          x={slot.width - 10}
                          y={15}
                          textAnchor="end"
                          fill={isSlotUpdated ? "#FDE68A" : "#FBBF24"}
                          fontSize="9"
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {valLabel}
                        </text>
                      </g>
                    );
                  })
                )}
              </g>
            );
          })}

          {/* Region Heap Allocation Blocks */}
          {layout.heapBlocks.length === 0 ? (
            <text
              x={236}
              y={36}
              fill="#64748B"
              fontSize="9.5"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              No heap allocations yet
            </text>
          ) : (
            layout.heapBlocks.map((block) => {
              const isSelected = selectedHandleId === block.handleId;
              const isJustAllocated = stepDiff.newlyAllocatedHandles.has(block.handleId);
              const isJustDropped = stepDiff.newlyDroppedHandles.has(block.handleId);
              const allocState = isJustDropped
                ? "dropped-now"
                : isJustAllocated
                  ? "allocated"
                  : block.dropped
                    ? "dropped"
                    : "live";
              const animClass = isJustAllocated
                ? "abuya-mem-heap-enter"
                : isJustDropped
                  ? "abuya-mem-heap-drop"
                  : "";
              const border = block.dropped ? "#334155" : isSelected ? "#FBBF24" : "#2DD4BF";
              const titleText =
                block.bindingName.length > 10
                  ? `#${block.handleId} ${block.bindingName.slice(0, 9)}..`
                  : `#${block.handleId} ${block.bindingName}`;
              return (
                <g
                  key={block.handleId}
                  data-alloc-state={allocState}
                  className={`abuya-mem-node ${animClass}`}
                  style={{
                    transform: `translate(${block.x}px, ${block.y}px)`,
                    cursor: "pointer",
                  }}
                  opacity={
                    selectedHandleId === null || selectedHandleId === block.handleId
                      ? block.dropped
                        ? 0.6
                        : 1
                      : 0.3
                  }
                  onClick={() =>
                    setSelectedHandleId((prev) => (prev === block.handleId ? null : block.handleId))
                  }
                >
                  <rect
                    x={0}
                    y={0}
                    width={block.width}
                    height={block.height}
                    rx={4}
                    fill={block.dropped ? "#0B0F17" : "#101822"}
                    stroke={border}
                    strokeWidth={isSelected ? 1.5 : 1}
                    strokeDasharray={block.dropped ? "3 2" : undefined}
                    className="abuya-mem-rect"
                  />
                  {/* Proportional Byte Bar */}
                  <rect
                    x={2}
                    y={block.height - 4}
                    width={Math.max(4, (block.width - 4) * block.fillRatio)}
                    height={2}
                    rx={1}
                    fill={block.dropped ? "#475569" : "#2DD4BF"}
                    className="abuya-mem-bar"
                  />
                  <text
                    x={7}
                    y={13}
                    fill={block.dropped ? "#64748B" : "#E2E8F0"}
                    fontSize="9.5"
                    fontWeight="600"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {titleText}
                  </text>
                  <text
                    x={block.width - 7}
                    y={13}
                    textAnchor="end"
                    fill={block.dropped ? "#64748B" : "#38BDF8"}
                    fontSize="9"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {block.sizeBytes} B
                  </text>
                  <text
                    x={7}
                    y={25}
                    fill={block.dropped ? "#64748B" : "#94A3B8"}
                    fontSize="8.5"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {block.dropped
                      ? `dropped @${block.droppedAtStep ?? "-"}`
                      : `${block.valueKind ?? "Alloc"} · live @${block.allocatedAtStep}`}
                  </text>
                </g>
              );
            })
          )}
        </svg>
      </div>

      {/* Compact Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1F242D] bg-[#101318] px-2.5 py-1.5 font-mono text-[10px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[#2DD4BF]">^ owned</span>
          <span className="text-[#38BDF8]">&amp; borrow</span>
          <span className="text-amber-400">&amp;! mut</span>
          <span className="text-slate-500">--- dropped</span>
        </div>
        {selectedHandleId !== null && (
          <button
            type="button"
            onClick={() => setSelectedHandleId(null)}
            className="text-slate-300 underline hover:text-white"
          >
            Clear selection (#{selectedHandleId})
          </button>
        )}
      </div>
    </div>
  );
};

