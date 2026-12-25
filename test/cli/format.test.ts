import { expect, test } from 'vitest';
import type { AccountUsage } from '../../src/accountInfo';
import { paint, quotaLines, quotaSummary } from '../../src/cli/format';

test('paint tắt màu thì không có mã ANSI', () => {
  expect(paint('Work', 'charts.green', false)).toBe('Work');
});

test('paint đổi màu hồ sơ sang ANSI', () => {
  expect(paint('Work', 'charts.green', true)).toBe('\x1b[32mWork\x1b[39m');
  expect(paint('Work', 'không-có', true)).toBe('Work');
});

const usage: AccountUsage = {
  fetchedAt: 0,
  limits: [
    { kind: 'session', label: 'Session (5h)', percent: 12.4, resetsAt: 2 * 3_600_000 },
    { kind: 'weekly', label: 'Weekly', percent: 40 },
  ],
};

test('quotaSummary gọn trên một dòng', () => {
  expect(quotaSummary(usage)).toBe('Session (5h) 12% · Weekly 40%');
});

test('quotaLines có thanh, phần trăm, lúc đặt lại và lúc cập nhật', () => {
  const lines = quotaLines(usage, 3 * 60_000);
  expect(lines[0]).toMatch(/Session \(5h\)\s+▰▱{9}\s+12%\s+resets in 1h 57m/);
  expect(lines[1]).toMatch(/Weekly\s+▰{4}▱{6}\s+40%/);
  expect(lines[2]).toBe('Updated 3m ago');
});
