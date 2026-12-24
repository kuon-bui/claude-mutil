import path from 'node:path';
import type { Profile } from './profileStore';

/** Bọc `vscode.workspace.getConfiguration('claudeCode')`. */
export interface ConfigAccess {
  get<T>(key: string): T | undefined;
  updateGlobal(key: string, value: unknown): Thenable<void>;
}
/** Phần cần của `ExtensionContext.environmentVariableCollection`: biến môi trường cho terminal của cửa sổ này. */
export interface TerminalEnv {
  replace(variable: string, value: string): void;
  delete(variable: string): void;
}
export interface ApplierDeps {
  env: NodeJS.ProcessEnv;
  config: ConfigAccess;
  extensionPath: string;
  platform: NodeJS.Platform;
  terminalEnv?: TerminalEnv;
  /**
   * Cửa sổ được mở từ một terminal mang `CLAUDE_CONFIG_DIR` của hồ sơ khác (`code <project>`): terminal ở đây thừa
   * hưởng giá trị đó. Extension không gỡ được biến khỏi terminal, nên hồ sơ Mặc định che nó bằng giá trị rỗng; Claude
   * Code coi rỗng như không đặt (đã thử với 2.1.357).
   */
  leakedConfigDir?: boolean;
}
export interface ProfileApplier {
  apply(profile: Profile): Promise<void>;
  readonly perWindow: boolean;
}

const VAR = 'CLAUDE_CONFIG_DIR';

/**
 * Cách `processEnv` (bản thử Task 1): đặt `CLAUDE_CONFIG_DIR` trong `process.env` của extension host cửa sổ này.
 * Claude Code chép `process.env` mỗi lần khởi tiến trình, nên mỗi cửa sổ có thể dùng một hồ sơ.
 * Gán biến chạy đồng bộ ngay khi gọi `apply`, trước mọi `await`, để kịp trước khi Claude Code khởi tiến trình.
 * Terminal không thừa hưởng `process.env` của extension host nên nhận cùng giá trị qua `terminalEnv`: gõ `claude` trong
 * terminal mới của cửa sổ cũng ra đúng tài khoản. Terminal đang mở giữ giá trị cũ cho tới khi được mở lại.
 */
export function createApplier(deps: ApplierDeps): ProfileApplier {
  return {
    perWindow: true,
    apply(profile: Profile): Promise<void> {
      const value = profile.isDefault ? profile.envDir : profile.configDir;
      if (value === undefined) delete deps.env[VAR];
      else deps.env[VAR] = value;
      const terminalValue = value ?? (deps.leakedConfigDir ? '' : undefined);
      if (terminalValue === undefined) deps.terminalEnv?.delete(VAR);
      else deps.terminalEnv?.replace(VAR, terminalValue);
      return Promise.resolve();
    },
  };
}

function isAbsoluteFor(value: string, platform: NodeJS.Platform): boolean {
  if (platform !== 'win32') return path.posix.isAbsolute(value);
  return /^([A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/]+[^\\/])/.test(value);
}

/**
 * Giá trị `CLAUDE_CONFIG_DIR` trong thiết lập `claudeCode.environmentVariables`, nếu có. Claude Code để giá trị này
 * thắng `process.env`, nên khi nó có mặt thì extension không đổi được tài khoản. Theo đúng cách Claude Code 2.1.323
 * đọc thiết lập: mảng `{name, value}` hoặc đối tượng `{TÊN: giá trị}`; tên không phân biệt hoa thường trên Windows;
 * chỉ tính giá trị là đường dẫn tuyệt đối; nhiều mục thì mục cuối thắng.
 */
export function configDirOverride(config: ConfigAccess, platform: NodeJS.Platform): string | undefined {
  const raw = config.get<unknown>('environmentVariables');
  let entries: { name: string; value: string }[] = [];
  if (Array.isArray(raw)) {
    entries = raw
      .filter((e): e is { name: string; value?: unknown } => e != null && typeof e === 'object' && typeof e.name === 'string')
      .map((e) => ({ name: e.name, value: e.value == null ? '' : String(e.value) }));
  } else if (raw != null && typeof raw === 'object') {
    entries = Object.entries(raw).map(([name, value]) => ({ name, value: value == null ? '' : String(value) }));
  }
  let found: string | undefined;
  for (const { name, value } of entries) {
    const matches = platform === 'win32' ? name.toUpperCase() === VAR : name === VAR;
    if (matches && isAbsoluteFor(value, platform)) found = value;
  }
  return found;
}
