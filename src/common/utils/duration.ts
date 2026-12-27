const UNITS: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** Parses "15m", "7d", "3600s" (or a bare number of seconds) into milliseconds. */
export function parseDurationMs(value: string): number {
  const m = /^(\d+)\s*([smhd])?$/.exec(value.trim());
  if (!m) throw new Error(`Invalid duration "${value}" (use e.g. 15m, 12h, 7d)`);
  return Number(m[1]) * (m[2] ? UNITS[m[2]] : 1000);
}
