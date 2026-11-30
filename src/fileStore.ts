import fs from 'node:fs';
import path from 'node:path';
import type { KeyValueStore } from './store';

/** Các khoá extension và CLI dùng chung trong file trạng thái (trùng tên khoá `globalState` cũ). */
export const STATE_KEYS = ['claudeAccounts.profiles', 'claudeAccounts.bindings'] as const;

/** File trạng thái có nhưng không phải JSON object hợp lệ. */
export class CorruptStateError extends Error {}

const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

/**
 * `KeyValueStore` trên một file JSON, dùng chung giữa các cửa sổ VS Code và CLI `cca`.
 * Mỗi lần `get` đọc lại file (file nhỏ) để thấy thay đổi từ tiến trình khác. Ghi qua file tạm rồi rename để không
 * tiến trình nào đọc phải file ghi dở. File không phải JSON hợp lệ thì không ghi đè, để không làm mất danh sách hồ sơ.
 */
export class FileStore implements KeyValueStore {
  constructor(readonly file: string) {}

  /**
   * File hỏng: `undefined` (lần ghi sau sẽ từ chối). Lỗi đọc khác (EBUSY, EACCES…) thì ném, không coi như rỗng: nếu
   * không, lần ghi tiếp theo dựng giá trị mới từ danh sách rỗng và xoá mất hồ sơ.
   */
  get<T>(key: string): T | undefined {
    try {
      return this.read()[key] as T | undefined;
    } catch (err) {
      if (err instanceof CorruptStateError) return undefined;
      throw err;
    }
  }

  /** Ném lỗi nếu file có mà không đọc được hoặc không phải JSON hợp lệ (CLI kiểm trước mọi lệnh). */
  check(): void {
    this.read();
  }

  async update(key: string, value: unknown): Promise<void> {
    this.setSync(key, value);
  }

  /** Ghi đồng bộ (dùng lúc extension kích hoạt, khi chưa được `await`). */
  setSync(key: string, value: unknown): void {
    const data = this.read();
    if (value === undefined) delete data[key];
    else data[key] = value;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(tmp, this.file);
        return;
      } catch (err) {
        // Windows: rename đè lên file đang được tiến trình khác mở có thể lỗi tạm thời.
        if (attempt >= 5 || !RETRY_CODES.has((err as NodeJS.ErrnoException).code ?? '')) {
          fs.rmSync(tmp, { force: true });
          throw err;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (attempt + 1));
      }
    }
  }

  /** Nội dung file; chưa có file thì rỗng; file hỏng thì ném lỗi. */
  private read(): Record<string, unknown> {
    let raw: string;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw err;
    }
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new CorruptStateError(`${this.file} is not valid JSON; fix or delete it.`);
    }
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      throw new CorruptStateError(`${this.file} is not a JSON object; fix or delete it.`);
    }
    return data as Record<string, unknown>;
  }
}

/**
 * Chép sang `to` các khoá `to` chưa có mà `from` có. Không ghi đè, không xoá ở `from`. Trả về các khoá đã chép.
 * Đồng bộ: extension gọi trước khi áp hồ sơ, mà áp hồ sơ phải xong trước mọi `await`.
 */
export function migrateKeys(from: KeyValueStore, to: FileStore, keys: readonly string[]): string[] {
  const copied: string[] = [];
  for (const key of keys) {
    if (to.get(key) !== undefined) continue;
    const value = from.get(key);
    if (value === undefined) continue;
    to.setSync(key, value);
    copied.push(key);
  }
  return copied;
}
