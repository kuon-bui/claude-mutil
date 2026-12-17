import { expect, test } from 'vitest';
import { cmdLine, fallbackClaude, findClaude, needsShell, quoteForCmd } from '../../src/cli/claude';

const has = (...files: string[]) => (p: string) => files.includes(p);

test('Windows: có claude.exe trên PATH thì trả đường dẫn đầy đủ', () => {
  const env = { Path: 'C:\\a;C:\\b', PATHEXT: '.COM;.EXE;.BAT;.CMD' };
  expect(findClaude(env, 'win32', has('C:\\b\\claude.exe'))).toBe('C:\\b\\claude.exe');
});

test('Windows: chỉ có claude.cmd (cài bằng npm) thì trả đường dẫn đầy đủ, để cmd không tìm trong thư mục hiện tại', () => {
  const env = { PATH: 'C:\\npm', PATHEXT: '.COM;.EXE;.BAT;.CMD' };
  expect(findClaude(env, 'win32', has('C:\\npm\\claude.cmd'))).toBe('C:\\npm\\claude.cmd');
});

test('Windows: thư mục đứng trước trên PATH thắng', () => {
  const env = { PATH: 'C:\\npm;C:\\bin' };
  expect(findClaude(env, 'win32', has('C:\\npm\\claude.cmd', 'C:\\bin\\claude.exe'))).toBe('C:\\npm\\claude.cmd');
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

test('fallbackClaude: ~/.local/bin trước, rồi bản đi kèm extension Claude Code mới nhất', () => {
  const ext = '/h/.vscode/extensions';
  const dirs: Record<string, string[]> = {
    [ext]: ['anthropic.claude-code-2.1.9-linux-x64', 'anthropic.claude-code-2.1.10-linux-x64', 'other.ext-1.0.0'],
  };
  const readdir = (d: string) => dirs[d] ?? [];
  const bin = (v: string) => `${ext}/anthropic.claude-code-${v}-linux-x64/resources/native-binary/claude`;
  expect(fallbackClaude('/h', 'linux', readdir, has(bin('2.1.9'), bin('2.1.10')))).toBe(bin('2.1.10'));
  expect(fallbackClaude('/h', 'linux', readdir, has('/h/.local/bin/claude', bin('2.1.10')))).toBe('/h/.local/bin/claude');
  expect(fallbackClaude('/h', 'linux', readdir, has())).toBeUndefined();
});

test('fallbackClaude trên Windows dùng claude.exe', () => {
  const ext = 'C:\\h\\.vscode\\extensions';
  const readdir = (d: string) => (d === ext ? ['anthropic.claude-code-2.1.332-win32-x64'] : []);
  const exe = `${ext}\\anthropic.claude-code-2.1.332-win32-x64\\resources\\native-binary\\claude.exe`;
  expect(fallbackClaude('C:\\h', 'win32', readdir, has(exe))).toBe(exe);
});

test('quoteForCmd nhân đôi dấu gạch ngược đứng trước dấu nháy và ở cuối', () => {
  expect(quoteForCmd('C:\\My Dir\\')).toBe('"C:\\My Dir\\\\"');
  expect(quoteForCmd('a\\"b c')).toBe('"a\\\\""b c"');
  expect(quoteForCmd('a\\b c')).toBe('"a\\b c"');
});

test('cmdLine bọc nháy đường dẫn claude.cmd và từ chối tham số có xuống dòng', () => {
  expect(cmdLine('C:\\Program Files\\npm\\claude.cmd', ['-p', 'hi there']))
    .toBe('"C:\\Program Files\\npm\\claude.cmd" -p "hi there"');
  expect(() => cmdLine('C:\\npm\\claude.cmd', ['-p', 'a\nb'])).toThrow(/line break/);
  expect(() => cmdLine('C:\\npm\\claude.cmd', ['a\rb'])).toThrow(/line break/);
});

test('needsShell chỉ với .cmd/.bat', () => {
  expect(needsShell('C:\\npm\\claude.CMD')).toBe(true);
  expect(needsShell('C:\\x\\claude.bat')).toBe(true);
  expect(needsShell('C:\\x\\claude.exe')).toBe(false);
  expect(needsShell('/usr/bin/claude')).toBe(false);
});
