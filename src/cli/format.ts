import type { AccountUsage } from '../accountInfo';
import { duration, quotaBar } from '../statusBar';

/** Màu hồ sơ (id `ThemeColor` của VS Code) → mã màu chữ ANSI 16 màu. */
const ANSI: Record<string, number> = {
  'charts.blue': 34, 'charts.green': 32, 'charts.orange': 33, 'charts.purple': 35, 'charts.red': 31,
  'charts.yellow': 93, 'terminal.ansiCyan': 36, 'terminal.ansiBrightBlack': 90,
};

/** Tô màu hồ sơ; `enabled` sai (không phải TTY, `NO_COLOR`) hoặc màu lạ thì giữ nguyên chữ. */
export function paint(text: string, color: string, enabled: boolean): string {
  const code = ANSI[color];
  return enabled && code !== undefined ? `\x1b[${code}m${text}\x1b[39m` : text;
}

export const bold = (text: string, enabled: boolean) => (enabled ? `\x1b[1m${text}\x1b[22m` : text);
export const dim = (text: string, enabled: boolean) => (enabled ? `\x1b[2m${text}\x1b[22m` : text);

/** Quota trên một dòng: "Session (5h) 12% · Weekly 40%". */
export function quotaSummary(usage: AccountUsage): string {
  return usage.limits.map((l) => `${l.label} ${Math.round(l.percent)}%`).join(' · ');
}

/** Bảng quota: mỗi hạn mức một dòng căn cột, rồi dòng cho biết bản lưu lấy lúc nào. */
export function quotaLines(usage: AccountUsage, now: number): string[] {
  const width = Math.max(...usage.limits.map((l) => l.label.length));
  const rows = usage.limits.map((l) => {
    let resets = '';
    if (l.resetsAt !== undefined) resets = l.resetsAt > now ? `resets in ${duration(l.resetsAt - now)}` : 'reset since last update';
    return `${l.label.padEnd(width)}  ${quotaBar(l.percent)}  ${`${Math.round(l.percent)}%`.padStart(4)}  ${resets}`.trimEnd();
  });
  const age = now - usage.fetchedAt;
  return [...rows, age < 60_000 ? 'Updated just now' : `Updated ${duration(age)} ago`];
}

/** Căn các cột chữ (không tính mã ANSI) bằng khoảng trắng. */
export function columns(rows: string[][], gap = 2): string[] {
  const visible = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '').length;
  const widths: number[] = [];
  for (const row of rows) row.forEach((cell, i) => { widths[i] = Math.max(widths[i] ?? 0, visible(cell)); });
  return rows.map((row) => row
    .map((cell, i) => (i === row.length - 1 ? cell : cell + ' '.repeat(widths[i] - visible(cell) + gap)))
    .join('')
    .trimEnd());
}
