import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Combines Tailwind class names safely without style conflicts.
 * Used across all shadcn/ui and custom Kairo components.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Formats large token counts cleanly (e.g., 42850 -> "42.9k").
 */
export function formatCompactNumber(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}k`;
  }
  return value.toString();
}

/**
 * Masks an API key while preserving prefix and last 4 characters for confirmation.
 */
export function maskApiKey(key: string): string {
  if (!key || key.length < 10) return '••••••••••••';
  return `${key.slice(0, 6)}••••••••••••${key.slice(-4)}`;
}
