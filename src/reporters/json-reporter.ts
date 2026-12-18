import type { ScanResult } from '../types/index.js';

export function formatJsonReport(result: ScanResult): string {
  return JSON.stringify(result, null, 2);
}
