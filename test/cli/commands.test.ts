import { expect, test } from 'vitest';
import type { AccountInfo } from '../../src/accountInfo';
import { BindingStore } from '../../src/bindingStore';
import { runCli, type CliDeps } from '../../src/cli/commands';
import { ProfileStore, type Profile } from '../../src/profileStore';
import { memoryStore } from '../helpers/memoryStore';

interface SpawnCall { cli: string; args: string[]; configDir: string | null; stdio: string }

function makeDeps(over: Partial<CliDeps> = {}) {
  const mem = memoryStore();
  const out: string[] = [];
  const err: string[] = [];
  const spawns: SpawnCall[] = [];
  const emails = new Map<string, string>();
  const removed: string[] = [];
  const deps: CliDeps = {
    home: '/home/u', cwd: '/repo/src', platform: 'linux', env: {},
    profiles: new ProfileStore(mem, '/home/u'), bindings: new BindingStore(mem, 'linux'),
    out: (s) => out.push(s), err: (s) => err.push(s), color: false, tty: false,
    findCli: () => '/usr/bin/claude',
    spawn: async (cli, args, configDir, stdio) => {
      spawns.push({ cli, args, configDir, stdio });
      return 0;
    },
    prepare: async () => [],
    removeDir: async (dir) => { removed.push(dir); },
    dirExists: () => true,
    confirm: async () => true,
    readInfo: async (p: Profile): Promise<AccountInfo> => ({ email: emails.get(p.id), kind: { label: 'Pro' } }),
    now: () => 0,
    version: '9.9.9',
    checkState: () => {},
    ...over,
  };
  return { deps, out, err, spawns, emails, removed };
}

test('không tham số: chạy claude bằng hồ sơ gắn với thư mục cha', async () => {
  const t = makeDeps();
  const work = await t.deps.profiles.add('Work');
  await t.deps.bindings.set('/repo', work.id);
  expect(await runCli([], t.deps)).toBe(0);
  expect(t.spawns).toEqual([{ cli: '/usr/bin/claude', args: [], configDir: work.configDir, stdio: 'inherit' }]);
});

test('tham số đầu là cờ thì chuyển nguyên cho claude', async () => {
  const t = makeDeps();
  await runCli(['-c', '--model', 'opus'], t.deps);
  expect(t.spawns[0].args).toEqual(['-c', '--model', 'opus']);
  expect(t.spawns[0].configDir).toBeNull();
});

test('run --as chọn hồ sơ, phần còn lại cho claude', async () => {
  const t = makeDeps();
  const work = await t.deps.profiles.add('Work');
  await runCli(['run', '--as', 'work', 'hi there'], t.deps);
  expect(t.spawns[0]).toMatchObject({ args: ['hi there'], configDir: work.configDir });
});

test('mã thoát của claude được trả lại', async () => {
  const t = makeDeps({ spawn: async () => 3 });
  expect(await runCli(['run'], t.deps)).toBe(3);
});

test('gõ sai tên lệnh: mã 2, không mở claude, gợi ý cca run', async () => {
  const t = makeDeps();
  expect(await runCli(['lsit'], t.deps)).toBe(2);
  expect(t.spawns).toEqual([]);
  expect(t.err.join('\n')).toMatch(/cca run/);
});

test('không tìm thấy claude: mã 1 kèm gợi ý cài', async () => {
  const t = makeDeps({ findCli: () => undefined });
  expect(await runCli([], t.deps)).toBe(1);
  expect(t.err.join('\n')).toMatch(/install/i);
});

test('hồ sơ không có: mã 1, báo No profile named', async () => {
  const t = makeDeps();
  expect(await runCli(['use', 'Ghost'], t.deps)).toBe(1);
  expect(t.err.join('\n')).toMatch(/No profile named "Ghost"/);
});

test('use gắn thư mục hiện tại, --folder gắn thư mục khác', async () => {
  const t = makeDeps();
  const work = await t.deps.profiles.add('Work');
  expect(await runCli(['use', 'Work'], t.deps)).toBe(0);
  expect(t.deps.bindings.get('/repo/src')).toBe(work.id);
  await runCli(['use', 'work', '--folder', '/other'], t.deps);
  expect(t.deps.bindings.get('/other')).toBe(work.id);
});

test('use không kèm tên: hiện menu, trỏ sẵn vào hồ sơ của thư mục, gắn hồ sơ được chọn', async () => {
  const seen: { title: string; rows: string[]; initial: number }[] = [];
  const t = makeDeps({ pick: async (title, rows, initial) => { seen.push({ title, rows, initial }); return 2; } });
  const work = await t.deps.profiles.add('Work');
  const home = await t.deps.profiles.add('Home');
  await t.deps.bindings.set('/repo', work.id);
  t.emails.set(work.id, 'me@corp.com');
  expect(await runCli(['use'], t.deps)).toBe(0);
  expect(seen[0].title).toContain('/repo/src');
  expect(seen[0].rows).toHaveLength(3);
  expect(seen[0].rows[1]).toMatch(/Work.*me@corp\.com/);
  expect(seen[0].initial).toBe(1);
  expect(t.deps.bindings.get('/repo/src')).toBe(home.id);
});

test('use --folder không kèm tên: menu trỏ vào hồ sơ của thư mục đó', async () => {
  let initial = -1;
  const t = makeDeps({ pick: async (_title, _rows, i) => { initial = i; return i; } });
  const work = await t.deps.profiles.add('Work');
  await t.deps.bindings.set('/other', work.id);
  await runCli(['use', '--folder', '/other/sub'], t.deps);
  expect(initial).toBe(1);
  expect(t.deps.bindings.get('/other/sub')).toBe(work.id);
});

test('use: thoát menu thì không đổi gì, mã 1', async () => {
  const t = makeDeps({ pick: async () => undefined });
  expect(await runCli(['use'], t.deps)).toBe(1);
  expect(t.deps.bindings.get('/repo/src')).toBeUndefined();
});

test('use không kèm tên khi không có terminal: mã 2 như cũ', async () => {
  const t = makeDeps();
  expect(await runCli(['use'], t.deps)).toBe(2);
});

test('forget bỏ gắn thư mục gắn gần nhất', async () => {
  const t = makeDeps();
  const work = await t.deps.profiles.add('Work');
  await t.deps.bindings.set('/repo', work.id);
  expect(await runCli(['forget'], t.deps)).toBe(0);
  expect(t.deps.bindings.get('/repo')).toBeUndefined();
});

test('add tạo hồ sơ rồi đăng nhập trong terminal này', async () => {
  const t = makeDeps();
  t.deps.spawn = async (cli, args, configDir, stdio) => {
    t.spawns.push({ cli, args, configDir, stdio });
    const p = t.deps.profiles.find('Work')!;
    t.emails.set(p.id, 'me@corp.com');
    return 0;
  };
  expect(await runCli(['add', 'Work'], t.deps)).toBe(0);
  const work = t.deps.profiles.find('Work')!;
  expect(t.spawns).toEqual([{ cli: '/usr/bin/claude', args: ['auth', 'login'], configDir: work.configDir, stdio: 'inherit' }]);
  expect(t.out.join('\n')).toMatch(/me@corp\.com/);
});

test('add mà đăng nhập không xong: giữ hồ sơ, mã 1, gợi ý cca login', async () => {
  const t = makeDeps({ spawn: async () => 1 });
  expect(await runCli(['add', 'Work'], t.deps)).toBe(1);
  expect(t.deps.profiles.find('Work')).toBeDefined();
  expect(t.err.join('\n')).toMatch(/cca login/);
});

test('remove --yes xoá hồ sơ, thư mục và cặp gắn', async () => {
  const t = makeDeps();
  const work = await t.deps.profiles.add('Work');
  await t.deps.bindings.set('/repo', work.id);
  expect(await runCli(['remove', 'Work', '--yes'], t.deps)).toBe(0);
  expect(t.deps.profiles.find('Work')).toBeUndefined();
  expect(t.deps.bindings.get('/repo')).toBeUndefined();
  expect(t.removed).toEqual([work.configDir]);
});

test('remove không --yes mà người dùng không đồng ý thì giữ nguyên', async () => {
  const t = makeDeps({ confirm: async () => false });
  await t.deps.profiles.add('Work');
  expect(await runCli(['remove', 'Work'], t.deps)).toBe(1);
  expect(t.deps.profiles.find('Work')).toBeDefined();
});

test('remove Mặc định bị từ chối', async () => {
  const t = makeDeps();
  expect(await runCli(['remove', 'Default', '--yes'], t.deps)).toBe(1);
});

test('rename đổi tên hồ sơ', async () => {
  const t = makeDeps();
  await t.deps.profiles.add('Work');
  expect(await runCli(['rename', 'work', 'Office', 'A'], t.deps)).toBe(0);
  expect(t.deps.profiles.find('Office A')).toBeDefined();
});

test('env in lệnh PowerShell đặt CLAUDE_CONFIG_DIR', async () => {
  const t = makeDeps();
  const work = await t.deps.profiles.add('Work');
  expect(await runCli(['env', 'work', '--shell', 'powershell'], t.deps)).toBe(0);
  expect(t.out).toEqual([`$env:CLAUDE_CONFIG_DIR = '${work.configDir}'`]);
});

test('env cho Mặc định (không có thư mục ngoài) thì gỡ biến', async () => {
  const t = makeDeps();
  await runCli(['env', 'default', '--shell', 'sh'], t.deps);
  expect(t.out).toEqual(['unset CLAUDE_CONFIG_DIR']);
});

test('env sh trích dẫn dấu nháy đơn trong đường dẫn', async () => {
  const t = makeDeps({ home: "/home/o'neil" });
  t.deps.profiles = new ProfileStore(memoryStore(), "/home/o'neil");
  const work = await t.deps.profiles.add('Work');
  await runCli(['env', 'work', '--shell', 'sh'], t.deps);
  expect(t.out[0]).toBe(`export CLAUDE_CONFIG_DIR='${work.configDir.replace(/'/g, `'\\''`)}'`);
});

test('list đánh dấu hồ sơ của thư mục này và in email', async () => {
  const t = makeDeps();
  const work = await t.deps.profiles.add('Work');
  await t.deps.bindings.set('/repo', work.id);
  t.emails.set(work.id, 'me@corp.com');
  expect(await runCli(['list'], t.deps)).toBe(0);
  const text = t.out.join('\n');
  expect(text).toMatch(/\* Work\s+me@corp\.com/);
  expect(text).toMatch(/ {2}Default\s+not signed in/);
});

test('status cho biết thư mục gắn và hồ sơ', async () => {
  const t = makeDeps();
  const work = await t.deps.profiles.add('Work');
  await t.deps.bindings.set('/repo', work.id);
  await runCli(['status'], t.deps);
  expect(t.out.join('\n')).toMatch(/Work/);
  expect(t.out.join('\n')).toMatch(/\/repo/);
});

test('usage lấy lại quota bằng claude -p /usage cho hồ sơ đang dùng', async () => {
  const t = makeDeps();
  t.emails.set('default', 'me@x.com');
  expect(await runCli(['usage'], t.deps)).toBe(0);
  expect(t.spawns).toEqual([{ cli: '/usr/bin/claude', args: ['-p', '/usage'], configDir: null, stdio: 'ignore' }]);
});

test('--version và help', async () => {
  const t = makeDeps();
  await runCli(['--version'], t.deps);
  expect(t.out).toEqual(['9.9.9']);
  expect(await runCli(['help'], t.deps)).toBe(0);
  expect(t.out.join('\n')).toMatch(/cca use \[<profile>\]/);
});

test('file trạng thái hỏng: mọi lệnh (trừ help) báo lỗi, không chạy claude bằng Mặc định', async () => {
  const t = makeDeps({ checkState: () => { throw new Error('state.json is not valid JSON'); } });
  expect(await runCli([], t.deps)).toBe(1);
  expect(await runCli(['list'], t.deps)).toBe(1);
  expect(t.spawns).toEqual([]);
  expect(t.err.join('\n')).toMatch(/not valid JSON/);
  expect(await runCli(['--version'], t.deps)).toBe(0);
});
