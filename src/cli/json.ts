import type { AccountInfo, AccountUsage } from '../accountInfo';
import type { Reason } from '../activeProfile';
import type { Profile } from '../profileStore';
import { configDirEnv } from '../usageRefresh';

/**
 * Phiên bản của đầu ra `--json`. Chương trình khác đọc nó: thêm trường thì giữ số này, đổi nghĩa hoặc bỏ
 * trường thì tăng. Mẫu chung nằm ở `test/fixtures/list-v1.json`.
 */
export const JSON_SCHEMA_VERSION = 1;

export interface AccountJson {
  id: string;
  name: string;
  color: string;
  isDefault: boolean;
  /** Giá trị `CLAUDE_CONFIG_DIR` để chạy bằng tài khoản này; `null`: phải gỡ biến. */
  configDir: string | null;
  /** Thư mục hồ sơ còn trên đĩa. */
  available: boolean;
  signedIn: boolean;
  email?: string;
  plan?: string;
  organization?: string;
  /** Bản quota Claude Code lưu lần gần nhất. */
  usage?: AccountUsage;
  /** Chỉ có ở `cca usage`: lần gọi này có lấy được quota mới không. */
  refreshed?: boolean;
}

export interface AccountsJson {
  schemaVersion: typeof JSON_SCHEMA_VERSION;
  active: { id: string; reason: Reason; folder: string };
  accounts: AccountJson[];
}

/** `info` là `undefined` khi thư mục hồ sơ không còn. Không trường nào lấy từ `.credentials.json`. */
export function accountJson(profile: Profile, info: AccountInfo | undefined, refreshed?: boolean): AccountJson {
  const signedIn = info?.email !== undefined;
  return {
    id: profile.id,
    name: profile.name,
    color: profile.color,
    isDefault: profile.isDefault,
    configDir: configDirEnv(profile),
    available: info !== undefined,
    signedIn,
    ...(signedIn && {
      email: info.email,
      plan: info.kind.label,
      ...(info.kind.organization !== undefined && { organization: info.kind.organization }),
      ...(info.usage !== undefined && { usage: info.usage }),
    }),
    ...(refreshed !== undefined && { refreshed }),
  };
}
