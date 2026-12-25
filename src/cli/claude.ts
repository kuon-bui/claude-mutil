import { spawn } from 'node:child_process';
import path from 'node:path';

/** Biến môi trường không phân biệt hoa thường trên Windows (`Path` hay `PATH`). */
function envValue(env: NodeJS.ProcessEnv, name: string, platform: NodeJS.Platform): string | undefined {
  if (platform !== 'win32') return env[name];
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

/**
 * Tìm lệnh `name` trên PATH, trả đường dẫn đầy đủ. `.cmd`/`.bat` (bản cài bằng npm trên Windows) cũng trả đường dẫn đầy
 * đủ: tên trần thì `cmd.exe` tìm trong thư mục hiện tại trước, nên một `claude.bat` trong repo lạ sẽ được chạy.
 * `absoluteOnly`: bỏ qua mục PATH tương đối (`node_modules/.bin`), cần khi lệnh sẽ chạy từ thư mục khác thư mục hiện tại.
 */
export function findOnPath(
  name: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform, exists: (p: string) => boolean, absoluteOnly = false,
): string | undefined {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const dirs = (envValue(env, 'PATH', platform) ?? '').split(p.delimiter).filter(Boolean);
  const exts = platform === 'win32'
    ? (envValue(env, 'PATHEXT', platform) ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];
  for (const dir of dirs) {
    if (absoluteOnly && !p.isAbsolute(dir)) continue;
    for (const ext of exts) {
      const file = p.join(dir, `${name}${ext.toLowerCase()}`);
      if (!exists(file)) continue;
      if (platform !== 'win32' || ['.exe', '.com', '.cmd', '.bat'].includes(ext.toLowerCase())) return file;
    }
  }
  return undefined;
}

/** `claude` trên PATH. */
export function findClaude(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, exists: (p: string) => boolean): string | undefined {
  return findOnPath('claude', env, platform, exists);
}

function versionOf(dirName: string): number[] {
  const m = /^anthropic\.claude-code-(\d+)\.(\d+)\.(\d+)/.exec(dirName);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [];
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
}

/**
 * Khi `claude` không có trên PATH: `~/.local/bin/claude` (bộ cài native, có khi chưa vào PATH), rồi bản đi kèm extension
 * Claude Code mới nhất trong VS Code / VS Code Insiders (máy chỉ dùng Claude trong VS Code vẫn chạy được `cca`).
 */
export function fallbackClaude(
  home: string, platform: NodeJS.Platform, readdir: (dir: string) => string[], exists: (p: string) => boolean,
): string | undefined {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const exe = platform === 'win32' ? 'claude.exe' : 'claude';
  const local = p.join(home, '.local', 'bin', exe);
  if (exists(local)) return local;
  const candidates: { file: string; version: number[] }[] = [];
  for (const root of ['.vscode', '.vscode-insiders']) {
    const extDir = p.join(home, root, 'extensions');
    for (const name of readdir(extDir)) {
      const version = versionOf(name);
      if (version.length === 0) continue;
      const file = p.join(extDir, name, 'resources', 'native-binary', exe);
      if (exists(file)) candidates.push({ file, version });
    }
  }
  candidates.sort((a, b) => compareVersions(b.version, a.version));
  return candidates[0]?.file;
}

/** `.cmd`/`.bat`: Node chỉ chạy được qua `cmd.exe`. */
export function needsShell(cli: string): boolean {
  return /\.(cmd|bat)$/i.test(cli);
}

/**
 * Trích dẫn một tham số cho dòng lệnh `cmd.exe` → `claude.cmd`. Dấu nháy viết thành `""` để `cmd.exe` vẫn thấy số dấu
 * nháy chẵn (ký tự như `&` nằm trong nháy, không chạy lệnh khác); dấu gạch ngược đứng trước dấu nháy hay ở cuối được
 * nhân đôi theo quy tắc tách tham số của Windows. `%VAR%` vẫn bị `cmd.exe` thay (không tránh được).
 */
export function quoteForCmd(arg: string): string {
  if (/^[\w\-.,:/=@+\\]+$/.test(arg)) return arg;
  let out = '"';
  let slashes = 0;
  for (const ch of arg) {
    if (ch === '\\') {
      slashes++;
      continue;
    }
    out += ch === '"' ? `${'\\'.repeat(slashes * 2)}""` : `${'\\'.repeat(slashes)}${ch}`;
    slashes = 0;
  }
  return `${out}${'\\'.repeat(slashes * 2)}"`;
}

/** Dòng lệnh cho `claude.cmd`: đường dẫn trong nháy, tham số đã trích dẫn. Xuống dòng sẽ cắt dòng lệnh nên bị từ chối. */
export function cmdLine(cli: string, args: string[]): string {
  if (args.some((a) => /[\r\n]/.test(a))) {
    throw new Error('Arguments with line breaks cannot be passed to claude.cmd. Install the native claude (claude.exe) or put the text in a file.');
  }
  return [`"${cli}"`, ...args.map(quoteForCmd)].join(' ');
}

/**
 * Chạy `claude` với `CLAUDE_CONFIG_DIR = configDir` (`null`: gỡ biến), trả mã thoát (lỗi khởi chạy: 127).
 * `inherit`: claude dùng chính terminal này; Ctrl+C đi tới claude, tiến trình cha bỏ qua cho tới khi claude thoát.
 * `.cmd`/`.bat` chạy qua `cmd.exe` với dòng lệnh từ `cmdLine` (ném lỗi ngay nếu tham số không truyền được).
 * `cwd`: thư mục chạy, mặc định là thư mục hiện tại.
 */
export function spawnClaude(
  cli: string, args: string[], configDir: string | null, stdio: 'inherit' | 'ignore',
  baseEnv: NodeJS.ProcessEnv = process.env, cwd?: string,
): Promise<number> {
  const env = { ...baseEnv };
  for (const key of Object.keys(env)) if (key.toUpperCase() === 'CLAUDE_CONFIG_DIR') delete env[key];
  if (configDir !== null) env.CLAUDE_CONFIG_DIR = configDir;
  const line = needsShell(cli) ? cmdLine(cli, args) : undefined;
  const ignoreSigint = () => {};
  if (stdio === 'inherit') process.on('SIGINT', ignoreSigint);
  return new Promise<number>((resolve) => {
    const child = line !== undefined
      ? spawn(line, { cwd, env, stdio, shell: true, windowsHide: stdio === 'ignore' })
      : spawn(cli, args, { cwd, env, stdio, windowsHide: stdio === 'ignore' });
    child.on('error', () => resolve(127));
    child.on('close', (code, signal) => resolve(code ?? (signal ? 128 : 1)));
  }).finally(() => {
    if (stdio === 'inherit') process.off('SIGINT', ignoreSigint);
  });
}
