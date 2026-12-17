/** Kho khoá–giá trị tương thích `vscode.Memento`: `FileStore` (dùng chung với CLI) hoặc `globalState`. */
export interface KeyValueStore {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void>;
}
