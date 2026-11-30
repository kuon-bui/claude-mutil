import { expect, test } from 'vitest';
import { BindingStore } from '../../src/bindingStore';
import { nearestBinding, resolveForCwd } from '../../src/cli/resolve';
import { externalDefaultDir } from '../../src/paths';
import { ProfileStore } from '../../src/profileStore';
import { memoryStore } from '../helpers/memoryStore';

const exists = () => true;

async function setup() {
  const mem = memoryStore();
  const profiles = new ProfileStore(mem, '/home/u');
  const bindings = new BindingStore(mem, 'linux');
  const work = await profiles.add('Work');
  return { profiles, bindings, work };
}

test('nearestBinding đi lên tới thư mục cha gần nhất có gắn', async () => {
  const { bindings } = await setup();
  await bindings.set('/repo', 'a');
  await bindings.set('/repo/sub', 'b');
  expect(nearestBinding('/repo/sub/x/y', bindings, 'linux')).toBe('/repo/sub');
  expect(nearestBinding('/repo/other', bindings, 'linux')).toBe('/repo');
  expect(nearestBinding('/elsewhere', bindings, 'linux')).toBeUndefined();
});

test('nearestBinding trên Windows dừng ở gốc ổ đĩa', async () => {
  const b = new BindingStore(memoryStore(), 'win32');
  await b.set('C:\\Repo', 'a');
  expect(nearestBinding('c:\\repo\\src', b, 'win32')).toBe('c:\\repo');
  expect(nearestBinding('D:\\x', b, 'win32')).toBeUndefined();
});

test('thư mục con của thư mục gắn dùng hồ sơ của project', async () => {
  const { profiles, bindings, work } = await setup();
  await bindings.set('/repo', work.id);
  const r = resolveForCwd('/repo/src', profiles, bindings, exists, 'linux');
  expect(r).toMatchObject({ reason: 'bound', folder: '/repo' });
  expect(r.profile.id).toBe(work.id);
});

test('không gắn thì Mặc định với lý do unbound', async () => {
  const { profiles, bindings } = await setup();
  const r = resolveForCwd('/repo', profiles, bindings, exists, 'linux');
  expect(r.reason).toBe('unbound');
  expect(r.profile.isDefault).toBe(true);
  expect(r.folder).toBeUndefined();
});

test('chỉ có Mặc định thì default-only', () => {
  const mem = memoryStore();
  const r = resolveForCwd('/repo', new ProfileStore(mem, '/home/u'), new BindingStore(mem, 'linux'), exists, 'linux');
  expect(r.reason).toBe('default-only');
});

test('hồ sơ gắn mất thư mục thì missing-profile, dùng Mặc định', async () => {
  const { profiles, bindings, work } = await setup();
  await bindings.set('/repo', work.id);
  const r = resolveForCwd('/repo', profiles, bindings, () => false, 'linux');
  expect(r.reason).toBe('missing-profile');
  expect(r.profile.isDefault).toBe(true);
});

test('externalDefaultDir bỏ thư mục nằm trong ~/.claude-profiles (do cca env đặt)', () => {
  expect(externalDefaultDir({ CLAUDE_CONFIG_DIR: '/home/u/.claude-profiles/ab12' }, '/home/u', 'linux')).toBeUndefined();
  expect(externalDefaultDir({ CLAUDE_CONFIG_DIR: '/opt/claude' }, '/home/u', 'linux')).toBe('/opt/claude');
  expect(externalDefaultDir({ CLAUDE_CONFIG_DIR: '  ' }, '/home/u', 'linux')).toBeUndefined();
  expect(externalDefaultDir({}, '/home/u', 'linux')).toBeUndefined();
  expect(externalDefaultDir({ CLAUDE_CONFIG_DIR: 'C:\\Users\\u\\.Claude-Profiles\\ab12' }, 'C:\\Users\\u', 'win32')).toBeUndefined();
});
