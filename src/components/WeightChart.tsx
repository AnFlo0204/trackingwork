'use client';

import type { WeightLogItem } from '@/lib/healthTypes';

interface WeightChartProps {
  logs: WeightLogItem[];
  targetWeightKg: number | null;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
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
  const minW = Math.min(...weights) - 0.8;
  const maxW = Math.max(...weights) + 0.8;
  const span = Math.max(1.8, maxW - minW);

  const w = 340;
  const h = 118;
  const padX = 14;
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

  const linePath = buildSmoothPath(points);
  const last = points[points.length - 1];
  const first = points[0];
  const areaPath =
    points.length > 1
      ? `${linePath} L ${last.x.toFixed(1)} ${(h - padY).toFixed(1)} L ${first.x.toFixed(1)} ${(h - padY).toFixed(1)} Z`
      : '';
  const targetY = targetWeightKg && targetWeightKg > 0 ? toY(targetWeightKg) : null;

  return (
    <div className="pt-2">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-28 w-full overflow-visible">
        <defs>
          <linearGradient id="visionWeightStroke" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#06B6D4" />
          </linearGradient>
          <linearGradient id="visionWeightArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0.32" />
            <stop offset="60%" stopColor="#06B6D4" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#06B6D4" stopOpacity="0.0" />
          </linearGradient>
          <filter id="visionCurveGlow" x="-15%" y="-25%" width="130%" height="150%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {targetY !== null && (
          <>
            <line
              x1={padX}
              y1={targetY}
              x2={w - padX}
              y2={targetY}
              stroke="#34D399"
              strokeDasharray="4 4"
              strokeOpacity="0.55"
              strokeWidth="1.25"
            />
            <text
              x={w - padX}
              y={Math.max(11, targetY - 5)}
              textAnchor="end"
              fontSize="10"
              fontWeight="600"
              fill="#34D399"
              className="tabular-nums"
            >
              Mục tiêu {targetWeightKg?.toFixed(1)}kg
            </text>
          </>
        )}

        {areaPath && <path d={areaPath} fill="url(#visionWeightArea)" />}

        {points.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="url(#visionWeightStroke)"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter="url(#visionCurveGlow)"
          />
        )}

        {points.map((pt, idx) => {
          const isLast = idx === points.length - 1;
          return (
            <g key={`${pt.date}-${idx}`}>
              {isLast && (
                <circle cx={pt.x} cy={pt.y} r="9" fill="#06B6D4" fillOpacity="0.22" />
              )}
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isLast ? 4.5 : 2.5}
                fill={isLast ? '#06B6D4' : '#34D399'}
                stroke={isLast ? '#FFFFFF' : 'none'}
                strokeWidth={isLast ? 2 : 0}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
