import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { FileStore, migrateKeys, STATE_KEYS } from '../src/fileStore';
import { stateFile } from '../src/paths';
import { memoryStore } from './helpers/memoryStore';

let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'filestore-'));
  file = path.join(dir, 'nested', 'state.json');
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

test('stateFile nằm trong ~/.claude-profiles', () => {
  expect(stateFile(path.join('h'))).toBe(path.join('h', '.claude-profiles', 'state.json'));
});

test('file chưa có thì get trả undefined', () => {
  expect(new FileStore(file).get('a')).toBeUndefined();
});

test('update tạo thư mục và file, get đọc lại', async () => {
  const s = new FileStore(file);
  await s.update('a', { x: 1 });
  expect(s.get('a')).toEqual({ x: 1 });
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ a: { x: 1 } });
});

test('hai FileStore cùng file thấy thay đổi của nhau', async () => {
  const a = new FileStore(file);
  const b = new FileStore(file);
  await a.update('k', 1);
  await b.update('j', 2);
  expect(a.get('j')).toBe(2);
  expect(b.get('k')).toBe(1);
});

test('update với undefined xoá khoá', async () => {
  const s = new FileStore(file);
  await s.update('a', 1);
  await s.update('a', undefined);
  expect(s.get('a')).toBeUndefined();
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({});
});

test('file hỏng: get trả undefined, update từ chối và giữ nguyên file', async () => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'not json');
  const s = new FileStore(file);
  expect(s.get('a')).toBeUndefined();
  await expect(s.update('a', 1)).rejects.toThrow(/state\.json/);
  expect(fs.readFileSync(file, 'utf8')).toBe('not json');
});

test('migrateKeys chép khoá chỉ có ở nguồn, không ghi đè đích', async () => {
  const from = memoryStore();
  await from.update('claudeAccounts.profiles', { profiles: [{ id: 'a' }] });
  await from.update('claudeAccounts.bindings', { '/x': 'a' });
  const to = new FileStore(file);
  await to.update('claudeAccounts.bindings', { '/y': 'b' });
  expect(migrateKeys(from, to, STATE_KEYS)).toEqual(['claudeAccounts.profiles']);
  expect(to.get('claudeAccounts.profiles')).toEqual({ profiles: [{ id: 'a' }] });
  expect(to.get('claudeAccounts.bindings')).toEqual({ '/y': 'b' });
});

test('lỗi đọc khác (không phải file thiếu hay hỏng) thì get ném lỗi, không coi như rỗng', () => {
  fs.mkdirSync(file, { recursive: true }); // đường dẫn là thư mục: readFileSync lỗi EISDIR
  expect(() => new FileStore(file).get('a')).toThrow();
});

test('check ném lỗi khi file hỏng, im lặng khi file thiếu hoặc hợp lệ', async () => {
  const s = new FileStore(file);
  expect(() => s.check()).not.toThrow();
  await s.update('a', 1);
  expect(() => s.check()).not.toThrow();
  fs.writeFileSync(file, '{"a":');
  expect(() => s.check()).toThrow(/not valid JSON/);
});
