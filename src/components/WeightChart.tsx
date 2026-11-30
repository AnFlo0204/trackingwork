'use client';

import type { WeightLogItem } from '@/lib/healthTypes';

interface WeightChartProps {
  logs: WeightLogItem[];
  targetWeightKg: number | null;
}

export function WeightChart({ logs, targetWeightKg }: WeightChartProps) {
  if (logs.length === 0) return null;

  const chronological = [...logs]
    .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at))
    .slice(-14);
  const weights = chronological.map((l) => l.weight_kg);
  if (targetWeightKg && targetWeightKg > 0) {
    weights.push(targetWeightKg);
  }
  const minW = Math.min(...weights) - 1;
  const maxW = Math.max(...weights) + 1;
  const span = Math.max(2, maxW - minW);

  const w = 320;
  const h = 110;
  const padX = 16;
  const padY = 14;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const toY = (val: number) => padY + ((maxW - val) / span) * innerH;
  const toX = (idx: number) =>
    chronological.length === 1
      ? padX + innerW / 2
      : padX + (idx / (chronological.length - 1)) * innerW;

  const points = chronological.map((item, idx) => ({
    x: toX(idx),
    y: toY(item.weight_kg),
    weight: item.weight_kg,
    date: item.recorded_at,
  }));

  const polylinePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const targetY = targetWeightKg && targetWeightKg > 0 ? toY(targetWeightKg) : null;

  return (
    <div className="pt-2">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-28 overflow-visible">
        {targetY !== null && (
          <>
            <line
              x1={padX}
              y1={targetY}
              x2={w - padX}
              y2={targetY}
              stroke="#059669"
              strokeDasharray="4 4"
              strokeOpacity="0.6"
              strokeWidth="1.5"
            />
            <text
              x={w - padX}
              y={Math.max(10, targetY - 4)}
              textAnchor="end"
              className="fill-[#059669] text-[9px] font-semibold tabular-nums"
            >
              Mục tiêu {targetWeightKg}kg
            </text>
          </>
        )}

        {points.length > 1 && (
          <polyline
            fill="none"
            stroke="#0284C7"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}

        {points.map((p, idx) => (
          <circle
            key={`${p.date}-${idx}`}
            cx={p.x}
            cy={p.y}
            r={idx === points.length - 1 ? 4 : 2.5}
            className="fill-[#0284C7] stroke-white dark:stroke-[#1E293B]"
            strokeWidth="1.5"
          />
        ))}
      </svg>
      <div className="flex items-center justify-between text-[10px] text-[#9CA3AF] dark:text-[#64748B] tabular-nums px-1">
        <span>{chronological[0].recorded_at.slice(5).split('-').reverse().join('/')}</span>
        <span>{chronological[chronological.length - 1].recorded_at.slice(5).split('-').reverse().join('/')}</span>
      </div>
    </div>
  );
}
