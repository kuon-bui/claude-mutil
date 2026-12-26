import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { AccountInfo } from '../../src/accountInfo';
import { BindingStore } from '../../src/bindingStore';
import { runCli, type CliDeps } from '../../src/cli/commands';
import { ProfileStore, type Profile } from '../../src/profileStore';
import { memoryStore } from '../helpers/memoryStore';

const WORK = '0000000a';
const SPARE = '0000000b';

/** Hai hồ sơ có id cố định ngoài Mặc định; `/repo` gắn với Work. */
function setup(over: Partial<CliDeps> = {}) {
  const mem = memoryStore();
  void mem.update('claudeAccounts.profiles', {
    profiles: [
      { id: WORK, name: 'Work', color: 'charts.green', icon: 'briefcase' },
      { id: SPARE, name: 'Dự phòng', color: 'charts.orange', icon: 'home' },
    ],
  });
  const infos: Record<string, AccountInfo> = {
    default: { email: 'me@example.com', kind: { label: 'Pro' } },
    [WORK]: {
      email: 'work@example.com',
      kind: { label: 'Team', organization: 'Example Org' },
      usage: {
        fetchedAt: 1000,
        limits: [
          { kind: 'session', label: 'Session (5h)', percent: 32.5, resetsAt: 2000 },
          { kind: 'weekly_scoped', label: 'Weekly (Opus)', percent: 100 },
        ],
      },
    },
    [SPARE]: { kind: { label: 'Unknown' } },
  };
  const out: string[] = [];
  const err: string[] = [];
  const spawns: { args: string[]; configDir: string | null; stdio: string }[] = [];
  const bindings = new BindingStore(mem, 'linux');
  const deps: CliDeps = {
    home: '/home/u', cwd: '/elsewhere', platform: 'linux', env: {},
    profiles: new ProfileStore(mem, '/home/u'), bindings,
    out: (s) => out.push(s), err: (s) => err.push(s), color: true, tty: true,
    findCli: () => '/usr/bin/claude', findTool: () => undefined,
    spawn: async (_cli, args, configDir, stdio) => { spawns.push({ args, configDir, stdio }); return 0; },
    prepare: async () => [], removeDir: async () => {}, dirExists: () => true, confirm: async () => false,
    readInfo: async (p: Profile) => infos[p.id]!,
    now: () => 0, version: '9.9.9', checkState: () => {},
    ...over,
  };
  return { deps, out, err, spawns, infos };
}

const normalize = (text: string) => JSON.parse(text.replaceAll('\\\\', '/')) as unknown;

test('list --json: một JSON đúng mẫu', async () => {
  const t = setup();
  await t.deps.bindings.set('/repo', WORK);
  expect(await runCli(['list', '--json', '--folder', '/repo'], t.deps)).toBe(0);
  expect(t.out).toHaveLength(1);
  expect(t.err).toEqual([]);
  const fixture = fs.readFileSync(path.join(import.meta.dirname, '../fixtures/list-v1.json'), 'utf8');
  expect(normalize(t.out[0]!)).toEqual(JSON.parse(fixture));
  expect(t.spawns).toEqual([]);
});

test('list --json: active theo thư mục cha gần nhất của --folder, không theo cwd', async () => {
  const t = setup();
  await t.deps.bindings.set('/repo', WORK);
  await runCli(['list', '--json', '--folder', '/repo/packages/a'], t.deps);
  expect(JSON.parse(t.out[0]!)).toMatchObject({ active: { id: WORK, reason: 'bound', folder: '/repo' } });
  t.out.length = 0;
  await runCli(['list', '--json'], t.deps);
  expect(JSON.parse(t.out[0]!)).toMatchObject({ active: { id: 'default', reason: 'unbound', folder: '/elsewhere' } });
});

test('list --json: hồ sơ đã gắn mà mất thư mục thì nói rõ lý do và available: false', async () => {
  const t = setup({ dirExists: (dir) => !dir.includes(WORK) });
  await t.deps.bindings.set('/repo', WORK);
  await runCli(['list', '--json', '--folder', '/repo'], t.deps);
  const got = JSON.parse(t.out[0]!) as { active: unknown; accounts: { id: string; available: boolean; signedIn: boolean }[] };
  expect(got.active).toMatchObject({ id: 'default', reason: 'missing-profile' });
  expect(got.accounts.find((a) => a.id === WORK)).toMatchObject({ available: false, signedIn: false });
});

test('list --json: Mặc định dùng CLAUDE_CONFIG_DIR đặt ngoài thì trả đúng thư mục đó', async () => {
  const mem = memoryStore();
  const t = setup({ profiles: new ProfileStore(mem, '/home/u', '/custom/claude') });
  await runCli(['list', '--json'], t.deps);
  expect(JSON.parse(t.out[0]!)).toMatchObject({ accounts: [{ id: 'default', configDir: '/custom/claude' }] });
});

test('list: tham số lạ bị từ chối', async () => {
  const t = setup();
  expect(await runCli(['list', '--json', 'x'], t.deps)).toBe(2);
  expect(await runCli(['list', 'x'], t.deps)).toBe(2);
  expect(t.out).toEqual([]);
});

test('list --folder không có --json: đánh dấu tài khoản của thư mục đó', async () => {
  const t = setup({ color: false });
  await t.deps.bindings.set('/repo', WORK);
  expect(await runCli(['list', '--folder', '/repo'], t.deps)).toBe(0);
  expect(t.out.join('\n')).toMatch(/\* Work/);
});

test('usage --all --json: lấy quota mọi tài khoản đã đăng nhập, stdout chỉ có JSON', async () => {
  const t = setup({ spawn: async (_cli, _args, configDir) => (configDir === null ? 1 : 0) });
  expect(await runCli(['usage', '--all', '--json'], t.deps)).toBe(0);
  expect(t.out).toHaveLength(1);
  const got = JSON.parse(t.out[0]!) as { schemaVersion: number; accounts: { id: string; refreshed: boolean }[] };
  expect(got.schemaVersion).toBe(1);
  expect(got.accounts.map((a) => [a.id, a.refreshed])).toEqual([['default', false], [WORK, true], [SPARE, false]]);
});

test('usage <profile> --json: chỉ tài khoản đó', async () => {
  const t = setup();
  expect(await runCli(['usage', WORK, '--json'], t.deps)).toBe(0);
  expect(t.spawns).toEqual([{ args: ['-p', '/usage'], configDir: expect.stringContaining(WORK), stdio: 'ignore' }]);
  expect(JSON.parse(t.out[0]!)).toMatchObject({ accounts: [{ id: WORK, refreshed: true }] });
});

test('usage --json không có folder thì theo tài khoản của --folder', async () => {
  const t = setup();
  await t.deps.bindings.set('/repo', WORK);
  await runCli(['usage', '--json', '--folder', '/repo'], t.deps);
  expect(JSON.parse(t.out[0]!)).toMatchObject({ active: { id: WORK }, accounts: [{ id: WORK }] });
});

test('--json: không có claude trên máy thì vẫn trả JSON, refreshed: false', async () => {
  const t = setup({ findCli: () => undefined });
  expect(await runCli(['usage', '--all', '--json'], t.deps)).toBe(0);
  expect(JSON.parse(t.out[0]!)).toMatchObject({ accounts: [{ refreshed: false }, { refreshed: false }, { refreshed: false }] });
});

test('--json: file trạng thái hỏng thì mã 1, stdout trống', async () => {
  const t = setup({ checkState: () => { throw new Error('state.json is not valid JSON'); } });
  expect(await runCli(['list', '--json'], t.deps)).toBe(1);
  expect(t.out).toEqual([]);
  expect(t.err.join()).toMatch(/not valid JSON/);
});
