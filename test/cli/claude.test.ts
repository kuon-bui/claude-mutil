import { expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cmdLine, fallbackClaude, findClaude, findOnPath, needsShell, quoteForCmd, spawnClaude } from '../../src/cli/claude';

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

test('findOnPath tìm lệnh khác claude, trên Windows trả .cmd kèm đường dẫn đầy đủ', () => {
  expect(findOnPath('npx', { Path: 'C:\\node' }, 'win32', has('C:\\node\\npx', 'C:\\node\\npx.cmd'))).toBe('C:\\node\\npx.cmd');
  expect(findOnPath('npx', { PATH: '/usr/bin' }, 'linux', has('/usr/bin/claude'))).toBeUndefined();
});

test('spawnClaude chạy trong thư mục được chỉ định, với CLAUDE_CONFIG_DIR của hồ sơ', async () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cca-spawn-')));
  try {
    const script = "require('fs').writeFileSync('seen.json', JSON.stringify([process.cwd(), process.env.CLAUDE_CONFIG_DIR]))";
    expect(await spawnClaude(process.execPath, ['-e', script], '/cfg/work', 'ignore', process.env, dir)).toBe(0);
    const [cwd, configDir] = JSON.parse(fs.readFileSync(path.join(dir, 'seen.json'), 'utf8')) as string[];
    expect(fs.realpathSync.native(cwd)).toBe(dir);
    expect(configDir).toBe('/cfg/work');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('findOnPath với absoluteOnly bỏ qua mục PATH tương đối', () => {
  const exists = has('node_modules/.bin/npx', '/usr/bin/npx');
  const env = { PATH: 'node_modules/.bin:/usr/bin' };
  expect(findOnPath('npx', env, 'linux', exists)).toBe('node_modules/.bin/npx');
  expect(findOnPath('npx', env, 'linux', exists, true)).toBe('/usr/bin/npx');
});

test.runIf(process.platform === 'win32')('spawnClaude chạy .cmd trong thư mục được chỉ định', async () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cca spawn-')));
  try {
    const work = path.join(dir, 'work');
    fs.mkdirSync(work);
    fs.writeFileSync(path.join(dir, 'tool.cmd'), '@echo %CLAUDE_CONFIG_DIR%> "seen.txt"\r\n');
    expect(await spawnClaude(path.join(dir, 'tool.cmd'), [], 'C:\\cfg\\work', 'ignore', process.env, work)).toBe(0);
    expect(fs.readFileSync(path.join(work, 'seen.txt'), 'utf8').trim()).toBe('C:\\cfg\\work');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
