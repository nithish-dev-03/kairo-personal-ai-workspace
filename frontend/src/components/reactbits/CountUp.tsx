import { useEffect, useState } from 'react';
import { useReducedMotion } from 'motion/react';

interface CountUpProps {
  to: number;
  decimals?: number;
  durationMs?: number;
  suffix?: string;
  className?: string;
}

/**
 * Subtle numeric counter animation for KPI metrics (e.g., Memory stats and Analytics).
 */
export function CountUp({
  to,
  decimals = 0,
  durationMs = 550,
  suffix = '',
  className,
}: CountUpProps) {
  const prefersReducedMotion = useReducedMotion();
  const [value, setValue] = useState(prefersReducedMotion ? to : 0);

  useEffect(() => {
    if (prefersReducedMotion) {
      setValue(to);
      return;
    }

    let frameId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(elapsed / durationMs, 1);
      // Ease-out cubic curve
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(to * eased);
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      }
    };

    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [to, durationMs, prefersReducedMotion]);

  const formatted =
    decimals > 0
      ? value.toFixed(decimals)
      : Math.round(value).toLocaleString();

  return (
    <span className={className}>
      {formatted}
      {suffix}
    </span>
  );
}
