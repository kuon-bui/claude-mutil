import { PassThrough } from 'node:stream';
import { expect, test } from 'vitest';
import { pick } from '../../src/cli/pick';

const UP = '\x1b[A';
const DOWN = '\x1b[B';

function open(initial = 0) {
  const raw: boolean[] = [];
  const input = Object.assign(new PassThrough(), { setRawMode: (on: boolean) => { raw.push(on); } });
  const output = new PassThrough();
  let text = '';
  output.on('data', (d) => { text += String(d); });
  const result = pick(input, output, 'Choose', ['one', 'two', 'three'], initial);
  return { input, raw, result, text: () => text };
}

test('mũi tên và Enter chọn hàng; trả terminal về chế độ thường', async () => {
  const m = open();
  m.input.write(DOWN);
  m.input.write(DOWN);
  m.input.write(UP);
  m.input.write('\r');
  expect(await m.result).toBe(1);
  expect(m.raw).toEqual([true, false]);
  expect(m.text()).toContain('Choose');
  expect(m.text()).toContain('❯ two');
});

test('Enter ngay thì lấy hàng ban đầu; đi quá đầu/cuối thì vòng lại', async () => {
  const a = open(2);
  a.input.write('\r');
  expect(await a.result).toBe(2);
  const b = open(0);
  b.input.write(UP);
  b.input.write('\r');
  expect(await b.result).toBe(2);
  const c = open(2);
  c.input.write(DOWN);
  c.input.write('\r');
  expect(await c.result).toBe(0);
});

test.each([['Ctrl+C', '\x03'], ['q', 'q'], ['Esc', '\x1b']])('%s thoát, không chọn gì', async (_name, key) => {
  const m = open();
  m.input.write(key);
  expect(await m.result).toBeUndefined();
  expect(m.raw).toEqual([true, false]);
});

test('đầu vào đóng giữa chừng thì coi như thoát', async () => {
  const m = open();
  m.input.end();
  expect(await m.result).toBeUndefined();
});
