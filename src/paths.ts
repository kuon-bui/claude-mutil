import path from 'node:path';

/** Thư mục cấu hình của hồ sơ "Mặc định": `<home>/.claude`. */
export function defaultConfigDir(home: string): string {
  return path.join(home, '.claude');
}

/** Thư mục chứa các hồ sơ khác: `<home>/.claude-profiles`. */
export function profilesRoot(home: string): string {
  return path.join(home, '.claude-profiles');
}

/** File trạng thái dùng chung giữa extension và CLI: `<home>/.claude-profiles/state.json`. */
export function stateFile(home: string): string {
  return path.join(profilesRoot(home), 'state.json');
}

/** Thư mục cấu hình của một hồ sơ: `<home>/.claude-profiles/<id>`. */
export function profileDir(home: string, id: string): string {
  return path.join(profilesRoot(home), id);
}

/**
 * Khoá dùng để gắn thư mục với hồ sơ. Hai đường dẫn chỉ thông một thư mục phải cho cùng khoá:
 * Unicode NFC (macOS trả tên tiếng Việt dạng NFD), bỏ dấu gạch cuối (trừ gốc),
 * và trên Windows thì coi `/` như `\` và không phân biệt hoa thường.
 */
export function normalizeFolderKey(fsPath: string, platform: NodeJS.Platform): string {
  const p = platform === 'win32' ? path.win32 : path.posix;
  let key = p.normalize(fsPath.normalize('NFC'));
  const root = p.parse(key).root;
  while (key.length > root.length && key.endsWith(p.sep)) key = key.slice(0, -1);
  return platform === 'win32' ? key.toLowerCase() : key;
}

/**
 * `CLAUDE_CONFIG_DIR` đặt sẵn từ bên ngoài (shell, hoặc môi trường VS Code được mở từ shell), coi là thư mục
 * của hồ sơ Mặc định. Bỏ qua giá trị nằm trong
 * `~/.claude-profiles`: đó là hồ sơ khác do `cca env` đặt, không phải Mặc định.
 */
export function externalDefaultDir(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform): string | undefined {
  const value = env.CLAUDE_CONFIG_DIR?.trim();
  if (!value) return undefined;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const fold = (s: string) => (platform === 'win32' ? s.toLowerCase() : s);
  const rel = p.relative(fold(p.join(home, '.claude-profiles')), fold(p.resolve(value)));
  const inside = rel === '' || (!rel.startsWith('..') && !p.isAbsolute(rel));
  return inside ? undefined : value;
}
