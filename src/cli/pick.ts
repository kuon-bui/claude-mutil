import readline from 'node:readline';

interface PickInput extends NodeJS.ReadableStream { setRawMode(on: boolean): unknown }
interface Key { name?: string; ctrl?: boolean }

/**
 * Menu chọn một hàng bằng phím mũi tên (hoặc j/k) và Enter; Esc, q, Ctrl+C hoặc đầu vào đóng thì trả `undefined`.
 * Vẽ xong thì xoá menu và trả terminal về như cũ. Tắt tự xuống dòng trong lúc vẽ: hàng dài hơn màn hình bị cắt thay vì
 * chiếm hai dòng, nên số dòng cần xoá luôn đúng.
 */
export function pick(
  input: PickInput, output: NodeJS.WritableStream, title: string, rows: string[], initial = 0,
): Promise<number | undefined> {
  return new Promise((resolve) => {
    let index = Math.max(0, initial);
    const height = rows.length + 2;
    const erase = `\x1b[${height}A\r\x1b[J`;
    const draw = () => {
      output.write([title, ...rows.map((r, i) => `${i === index ? '❯' : ' '} ${r}`), '↑/↓ move · Enter choose · Esc cancel', ''].join('\n'));
    };
    const finish = (result: number | undefined) => {
      input.off('keypress', onKey);
      input.off('end', onEnd);
      input.setRawMode(false);
      input.pause();
      output.write(`${erase}\x1b[?7h\x1b[?25h`);
      resolve(result);
    };
    const move = (step: number) => {
      index = (index + step + rows.length) % rows.length;
      output.write(erase);
      draw();
    };
    const onEnd = () => finish(undefined);
    const onKey = (_text: string | undefined, key: Key) => {
      if (key.ctrl) {
        if (key.name === 'c' || key.name === 'd') finish(undefined);
        return;
      }
      switch (key.name) {
        case 'up': case 'k': return move(-1);
        case 'down': case 'j': return move(1);
        case 'return': case 'enter': return finish(index);
        case 'escape': case 'q': return finish(undefined);
      }
    };
    readline.emitKeypressEvents(input);
    input.on('keypress', onKey);
    input.on('end', onEnd);
    input.setRawMode(true);
    input.resume();
    output.write('\x1b[?25l\x1b[?7l');
    draw();
  });
}
