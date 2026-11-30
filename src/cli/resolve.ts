import path from 'node:path';
import { resolveActiveProfile, type Resolution } from '../activeProfile';
import type { BindingStore } from '../bindingStore';
import type { ProfileStore } from '../profileStore';

const pathFor = (platform: NodeJS.Platform) => (platform === 'win32' ? path.win32 : path.posix);

/**
 * Thư mục gần nhất (chính `cwd` hoặc thư mục cha) có gắn hồ sơ, theo cách viết của `cwd`. Gõ `cca` trong thư mục con
 * của project vẫn ra tài khoản của project.
 */
export function nearestBinding(cwd: string, bindings: BindingStore, platform: NodeJS.Platform): string | undefined {
  const p = pathFor(platform);
  let dir = p.resolve(cwd);
  for (;;) {
    if (bindings.get(dir) !== undefined) return dir;
    const parent = p.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

export type CwdResolution = Resolution & { folder?: string };

/** Hồ sơ cho thư mục hiện tại của terminal: như extension, nhưng lấy thư mục gắn gần nhất thay vì đúng `cwd`. */
export function resolveForCwd(
  cwd: string, profiles: ProfileStore, bindings: BindingStore, dirExists: (dir: string) => boolean,
  platform: NodeJS.Platform,
): CwdResolution {
  const folder = nearestBinding(cwd, bindings, platform);
  const res = resolveActiveProfile([folder ?? cwd], profiles, bindings, dirExists);
  return folder === undefined ? res : { ...res, folder };
}
