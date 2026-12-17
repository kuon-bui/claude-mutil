# Terminal CLI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thêm CLI `cca` / `claude-accounts` chạy `claude` bằng tài khoản của thư mục và quản lý hồ sơ, dùng chung trạng thái với extension.

**Architecture:** Trạng thái hồ sơ chuyển từ `globalState` sang `~/.claude-profiles/state.json` qua `FileStore` (cài `KeyValueStore`). CLI trong `src/cli/` dùng lại các module thuần (`profileStore`, `bindingStore`, `activeProfile`, `sharedLinks`, `accountInfo`, `usageRefresh`, `statusBar`), các lệnh nhận phụ thuộc qua tham số để test được.

**Tech Stack:** TypeScript, Node ≥ 20, esbuild, vitest. Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-11-30-terminal-cli-design.md`

## Global Constraints

- Không đọc/chép/gửi token; chỉ đặt `CLAUDE_CONFIG_DIR` và đọc `.claude.json`.
- File trạng thái: `~/.claude-profiles/state.json`; khoá `claudeAccounts.profiles`, `claudeAccounts.bindings`.
- Chuỗi hiện cho người dùng bằng tiếng Anh; comment và tên test bằng tiếng Việt (theo code hiện có).
- Không thêm dependency vào `package.json`.
- Chạy test: `npm test`; kiểu: `npm run typecheck`; build: `npm run build`.

## Review Focus

1. `state.json` hỏng (không phải JSON) → không được ghi đè mất dữ liệu; `update` ném lỗi rõ ràng. (Task 1)
2. `cca` chạy trong thư mục con của project đã gắn → dùng tài khoản của project. (Task 3)
3. Shell đã `eval` `cca env work` rồi chạy `cca` trong thư mục gắn Mặc định → vẫn chạy bằng `~/.claude`, không bằng Work. (Task 3)
4. `claude` chỉ có dạng `claude.cmd` (cài bằng npm trên Windows) và tham số có khoảng trắng/dấu nháy → claude nhận đúng tham số. (Task 4)
5. Gõ sai tên lệnh (`cca lsit`) → báo lỗi, không mở claude. (Task 5)

---

### Task 1: `FileStore` và chuyển dữ liệu từ `globalState`

**Files:**
- Create: `src/fileStore.ts`
- Modify: `src/extension.ts` (dùng `FileStore` cho `ProfileStore`/`BindingStore`, gọi `migrateKeys` trước), `src/store.ts` (comment), `src/paths.ts` (`stateFile`)
- Test: `test/fileStore.test.ts`

**Interfaces:**
- Produces: `stateFile(home: string): string` (`<home>/.claude-profiles/state.json`);
  `class FileStore implements KeyValueStore { constructor(file: string) }`;
  `STATE_KEYS = ['claudeAccounts.profiles', 'claudeAccounts.bindings'] as const`;
  `migrateKeys(from: KeyValueStore, to: KeyValueStore, keys: readonly string[]): Promise<string[]>` (trả các khoá đã chép).

- [ ] Test: file chưa có → `get` trả `undefined`; `update` tạo thư mục và file, `get` đọc lại; hai `FileStore` cùng file thấy thay đổi của nhau; `update(key, undefined)` xoá khoá; file chứa `not json` → `get` trả `undefined` và `update` reject, nội dung file giữ nguyên; `migrateKeys` chép khoá chỉ có ở nguồn, không ghi đè khoá đã có ở đích.
- [ ] Chạy `npm test -- fileStore` → FAIL.
- [ ] Cài: đọc `readFileSync` mỗi lần; ghi `writeFileSync(tmp)` + `renameSync`, thử lại tối đa 5 lần khi `EPERM`/`EBUSY`.
- [ ] Nối vào `extension.ts`: `const state = new FileStore(stateFile(home)); await migrateKeys(ctx.globalState, state, STATE_KEYS)` trước khi tạo store; lỗi chuyển → cảnh báo và dùng `globalState` như cũ.
- [ ] `npm test` và `npm run typecheck` → PASS. Commit `feat: store profiles in a shared state file`.

### Task 2: `BindingStore.remove` và khớp hồ sơ theo tên

**Files:** Modify `src/bindingStore.ts`, `src/profileStore.ts`; Test `test/bindingStore.test.ts`, `test/profileStore.test.ts`

**Interfaces:**
- Produces: `BindingStore.remove(folder: string): Promise<boolean>` (true nếu có gắn); `BindingStore.entries(): [string, string][]` (khoá đã chuẩn hoá → id);
  `ProfileStore.find(query: string): Profile | undefined` (id đúng, hoặc tên không phân biệt hoa thường/NFC, bỏ khoảng trắng).
- [ ] Test, FAIL, cài, PASS, commit `feat: look up profiles by name and unbind folders`.

### Task 3: Chọn hồ sơ cho thư mục trong terminal

**Files:** Create `src/cli/resolve.ts`; Test `test/cli/resolve.test.ts`

**Interfaces:**
- Produces: `nearestBinding(cwd: string, bindings: BindingStore, platform): string | undefined` (thư mục gắn gần nhất, đi lên tới gốc);
  `resolveForCwd(cwd, profiles, bindings, dirExists, platform): Resolution & { folder?: string }` (dùng `resolveActiveProfile([folder ?? cwd], …)`);
  `externalDefaultDir(env: NodeJS.ProcessEnv, home: string, platform): string | undefined` (bỏ giá trị nằm trong `profilesRoot(home)`).
- [ ] Test: thư mục con của thư mục gắn → `bound` và `folder` là thư mục cha; không gắn → `unbound`; chỉ có Mặc định → `default-only`; hồ sơ gắn mất thư mục → `missing-profile`; `externalDefaultDir` với `~/.claude-profiles/ab12` → `undefined`, với `/opt/claude` → `/opt/claude`, rỗng → `undefined`.
- [ ] FAIL, cài, PASS, commit `feat(cli): resolve the account for the current folder`.

### Task 4: Tìm và chạy `claude`

**Files:** Create `src/cli/claude.ts`; Test `test/cli/claude.test.ts`

**Interfaces:**
- Produces: `findClaude(env: NodeJS.ProcessEnv, platform, exists: (p: string) => boolean): string | undefined` — đường dẫn đầy đủ nếu chạy trực tiếp được (POSIX, hoặc `.exe`/`.com` trên Windows), `'claude'` nếu chỉ có `.cmd`/`.bat`, không có → `undefined`;
  `quoteForCmd(arg: string): string`;
  `spawnClaude(cli: string, args: string[], configDir: string | null, opts: { stdio: 'inherit' | 'ignore' }): Promise<number>` (mã thoát; khi `inherit` thì bỏ qua SIGINT ở tiến trình cha trong lúc con chạy; `cli` không tuyệt đối → `shell: true` với tham số qua `quoteForCmd`).
- [ ] Test: `findClaude` với PATH có `claude.exe` → đường dẫn đó; chỉ `claude.cmd` → `'claude'`; Linux có `/usr/bin/claude` → đường dẫn; không có → `undefined`. `quoteForCmd('-c')` → `-c`; `quoteForCmd('fix "a" b')` → `"fix ""a"" b"`.
- [ ] FAIL, cài, PASS, commit `feat(cli): find and launch claude`.

### Task 5: Các lệnh và điểm vào

**Files:** Create `src/cli/main.ts` (điểm vào, dựng phụ thuộc thật), `src/cli/commands.ts` (lệnh, phụ thuộc truyền vào), `src/cli/format.ts` (màu ANSI, dòng hồ sơ, bảng quota); Test `test/cli/commands.test.ts`, `test/cli/format.test.ts`

**Interfaces:**
- Consumes: Task 1–4; `createProfile`, `deleteProfile`, `prepareProfileDir`, `removeProfileDir`, `readAccountInfo`, `createUsageRefresher`, `configDirEnv`, `duration`, `quotaBar`.
- Produces: `interface CliDeps { home; cwd; platform; env; profiles: ProfileStore; bindings: BindingStore; out(s: string): void; err(s: string): void; color: boolean; findCli(): string | undefined; spawn(cli, args, configDir, stdio): Promise<number>; prepare(p: Profile): Promise<string[]>; removeDir(dir, root): Promise<void>; dirExists(p): boolean; confirm(q: string): Promise<boolean> }`;
  `runCli(argv: string[], deps: CliDeps): Promise<number>` (mã thoát).
- [ ] Test (`commands.test.ts`, `spawn`/`findCli` giả): `[]` và `['-c']` → spawn `claude` với `configDir` của hồ sơ gắn và args `[]`/`['-c']`; `['run', '--as', 'work', 'hi']` → hồ sơ Work, args `['hi']`; `['lsit']` → mã 2, không spawn, lỗi có `cca run`; `['use', 'Work']` → gắn `cwd`; `['forget']`; `['add', 'Work']` → tạo hồ sơ, spawn `['auth','login']` với `stdio: 'inherit'`; `['remove','Work','--yes']` → xoá; `['env','work','--shell','powershell']` → `$env:CLAUDE_CONFIG_DIR = '…'`; `['env','default','--shell','sh']` (không có thư mục ngoài) → `unset CLAUDE_CONFIG_DIR`; hồ sơ không tồn tại → mã 1, lỗi `No profile named`; không tìm thấy claude → mã 1, gợi ý cài.
- [ ] Test (`format.test.ts`): `color: false` không có mã `\x1b`; màu `charts.green` → `\x1b[32m`.
- [ ] FAIL, cài, PASS.
- [ ] `esbuild.mjs`: thêm build `src/cli/main.ts` → `dist/cli.js`, `banner: { js: '#!/usr/bin/env node' }`. `package.json`: `"bin": { "claude-accounts": "dist/cli.js", "cca": "dist/cli.js" }`.
- [ ] `npm run build` rồi `node dist/cli.js list` và `node dist/cli.js status` chạy thật trên máy → in đúng hồ sơ. Commit `feat(cli): add the cca command`.

### Task 6: Tài liệu

**Files:** Modify `README.md` (mục "Terminal (CLI)": cài, lệnh, chung dữ liệu với extension, giới hạn `.cmd`)
- [ ] Viết, commit `docs: document the terminal CLI`.
