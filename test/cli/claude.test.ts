import { expect, test } from 'vitest';
import { findClaude, quoteForCmd } from '../../src/cli/claude';

const has = (...files: string[]) => (p: string) => files.includes(p);

test('Windows: có claude.exe trên PATH thì trả đường dẫn đầy đủ', () => {
  const env = { Path: 'C:\\a;C:\\b', PATHEXT: '.COM;.EXE;.BAT;.CMD' };
  expect(findClaude(env, 'win32', has('C:\\b\\claude.exe'))).toBe('C:\\b\\claude.exe');
});

test('Windows: chỉ có claude.cmd (cài bằng npm) thì trả tên trần để chạy qua shell', () => {
  const env = { PATH: 'C:\\npm', PATHEXT: '.COM;.EXE;.BAT;.CMD' };
  expect(findClaude(env, 'win32', has('C:\\npm\\claude.cmd'))).toBe('claude');
});

test('Windows: thư mục đứng trước trên PATH thắng', () => {
  const env = { PATH: 'C:\\npm;C:\\bin' };
  expect(findClaude(env, 'win32', has('C:\\npm\\claude.cmd', 'C:\\bin\\claude.exe'))).toBe('claude');
});

test('Linux: trả đường dẫn đầy đủ', () => {
  expect(findClaude({ PATH: '/usr/local/bin:/usr/bin' }, 'linux', has('/usr/bin/claude'))).toBe('/usr/bin/claude');
});

test('không có claude thì undefined', () => {
  expect(findClaude({ PATH: '/usr/bin' }, 'linux', has())).toBeUndefined();
  expect(findClaude({}, 'win32', has())).toBeUndefined();
});

test('quoteForCmd giữ nguyên tham số an toàn, bọc nháy phần còn lại', () => {
  expect(quoteForCmd('-c')).toBe('-c');
  expect(quoteForCmd('--model=opus')).toBe('--model=opus');
  expect(quoteForCmd('fix "a" b')).toBe('"fix ""a"" b"');
  expect(quoteForCmd('a&b')).toBe('"a&b"');
  expect(quoteForCmd('')).toBe('""');
});
