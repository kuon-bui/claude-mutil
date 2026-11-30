import { spawn } from 'node:child_process';
import path from 'node:path';

/** Biến môi trường không phân biệt hoa thường trên Windows (`Path` hay `PATH`). */
function envValue(env: NodeJS.ProcessEnv, name: string, platform: NodeJS.Platform): string | undefined {
  if (platform !== 'win32') return env[name];
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

/**
 * Tìm `claude` trên PATH. Trả đường dẫn đầy đủ nếu chạy thẳng được (POSIX, `.exe`/`.com` trên Windows); trả `'claude'`
 * nếu chỉ có `.cmd`/`.bat` (bản cài bằng npm trên Windows), loại Node chỉ chạy được qua shell.
 */
export function findClaude(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, exists: (p: string) => boolean): string | undefined {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const dirs = (envValue(env, 'PATH', platform) ?? '').split(p.delimiter).filter(Boolean);
  const exts = platform === 'win32'
    ? (envValue(env, 'PATHEXT', platform) ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = p.join(dir, `claude${ext.toLowerCase()}`);
      if (!exists(file)) continue;
      if (platform !== 'win32' || ['.exe', '.com'].includes(ext.toLowerCase())) return file;
      if (['.cmd', '.bat'].includes(ext.toLowerCase())) return 'claude';
    }
  }
  return undefined;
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

/** Trích dẫn một tham số cho dòng lệnh `cmd.exe` (khi phải chạy `claude.cmd` qua shell). */
export function quoteForCmd(arg: string): string {
  if (/^[\w\-.,:/=@+\\]+$/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '""')}"`;
}

/**
 * Chạy `claude` với `CLAUDE_CONFIG_DIR = configDir` (`null`: gỡ biến), trả mã thoát (lỗi khởi chạy: 127).
 * `inherit`: claude dùng chính terminal này; Ctrl+C đi tới claude, tiến trình cha bỏ qua cho tới khi claude thoát.
 * `cli` không phải đường dẫn tuyệt đối (chỉ có `claude.cmd`) thì chạy qua shell, tham số được trích dẫn.
 */
export function spawnClaude(
  cli: string, args: string[], configDir: string | null, stdio: 'inherit' | 'ignore',
  baseEnv: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const env = { ...baseEnv };
  for (const key of Object.keys(env)) if (key.toUpperCase() === 'CLAUDE_CONFIG_DIR') delete env[key];
  if (configDir !== null) env.CLAUDE_CONFIG_DIR = configDir;
  const shell = !path.isAbsolute(cli);
  const ignoreSigint = () => {};
  if (stdio === 'inherit') process.on('SIGINT', ignoreSigint);
  return new Promise<number>((resolve) => {
    const child = shell
      ? spawn([cli, ...args.map(quoteForCmd)].join(' '), { env, stdio, shell: true, windowsHide: stdio === 'ignore' })
      : spawn(cli, args, { env, stdio, windowsHide: stdio === 'ignore' });
    child.on('error', () => resolve(127));
    child.on('close', (code, signal) => resolve(code ?? (signal ? 128 : 1)));
  }).finally(() => {
    if (stdio === 'inherit') process.off('SIGINT', ignoreSigint);
  });
}
