'use client';

import React from 'react';

export interface DynamicStarRatingProps {
  scorePct: number;
  showPercentText?: boolean;
}

/**
 * Football Manager dynamic 5-star rating component with exact fractional fills.
 * Each star represents 20% (0..20, 20..40, 40..60, 60..80, 80..100).
 */
export function DynamicStarRating({ scorePct, showPercentText = true }: DynamicStarRatingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(scorePct)));
  const totalStars = (clamped / 20).toFixed(1);

  return (
    <div className="flex items-center gap-1.5 select-none" title={`${clamped}% (${totalStars} stars)`}>
      <div className="flex items-center gap-0.5">
        {[0, 1, 2, 3, 4].map((starIdx) => {
          const starStart = starIdx * 20;
          const fillRatio = Math.max(0, Math.min(1, (clamped - starStart) / 20));
          const fillPercent = Math.round(fillRatio * 100);
          const gradId = `star-grad-${starIdx}-${clamped}`;

          return (
            <svg
              key={starIdx}
              className="w-3.5 h-3.5 shrink-0"
              viewBox="0 0 24 24"
              fill={`url(#${gradId})`}
              stroke="#d97706"
              strokeWidth="1.2"
            >
              <defs>
                <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset={`${fillPercent}%`} stopColor="#f59e0b" />
                  <stop offset={`${fillPercent}%`} stopColor="#1e293b" />
                </linearGradient>
              </defs>
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
          );
        })}
      </div>
      {showPercentText && (
        <span className="text-[11px] font-mono font-bold text-[#f59e0b]">
          {totalStars} <span className="text-slate-400 font-normal">({clamped}%)</span>
        </span>
      )}
    </div>
  );
}
