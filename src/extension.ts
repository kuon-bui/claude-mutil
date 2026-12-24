import os from 'node:os';
import * as vscode from 'vscode';
import { findCli, runAddAccount } from './addAccount';
import { moveAccounts, refreshAccounts, registerAccountsView, reportRefresh, showAccounts } from './accountsPanel';
import { App } from './app';
import { configDirOverride, createApplier, type ConfigAccess } from './applier';
import { BindingStore } from './bindingStore';
import { FileStore, migrateKeys, STATE_KEYS } from './fileStore';
import { externalDefaultDir, stateFile } from './paths';
import type { KeyValueStore } from './store';
import { ProfileStore } from './profileStore';
import { REFRESH_QUOTA_COMMAND } from './statusBar';
import { runManage, runSwitch } from './switchCommand';
import { createUsageRefresher, runCli } from './usageRefresh';
import { isSupported } from './versionCheck';

/** Bản Claude Code đã thử trong bản thử Task 1 (docs/spike-results.md). */
export const MIN_CLAUDE_CODE_VERSION = '2.1.323';

function claudeCodeConfig(): ConfigAccess {
  return {
    get: <T>(key: string) => vscode.workspace.getConfiguration('claudeCode').get<T>(key),
    updateGlobal: (key, value) => vscode.workspace.getConfiguration('claudeCode').update(key, value, vscode.ConfigurationTarget.Global),
  };
}

/** Thiết lập claudeCode.environmentVariables có CLAUDE_CONFIG_DIR sẽ thắng process.env (bản thử Task 1). */
function warnOverride(config: ConfigAccess): void {
  const override = configDirOverride(config, process.platform);
  if (override === undefined) return;
  const open = 'Open Settings';
  void vscode.window.showWarningMessage(
    `The claudeCode.environmentVariables setting sets CLAUDE_CONFIG_DIR (${override}), so Claude Accounts cannot switch accounts. Remove CLAUDE_CONFIG_DIR from that setting.`,
    open,
  ).then((choice) => {
    if (choice === open) void vscode.commands.executeCommand('workbench.action.openSettings', 'claudeCode.environmentVariables');
  });
}

/**
 * Kho hồ sơ dùng chung với CLI `cca`: `~/.claude-profiles/state.json`. Lần đầu thì chép danh sách cũ từ `globalState`
 * (không xoá ở đó, để quay về bản cũ vẫn chạy). Đồng bộ, vì hồ sơ phải được áp trước mọi `await`. Không chuyển được
 * (ví dụ file hỏng) thì cảnh báo và dùng `globalState` như trước.
 */
function sharedState(globalState: KeyValueStore, home: string): KeyValueStore {
  const file = new FileStore(stateFile(home));
  try {
    migrateKeys(globalState, file, STATE_KEYS);
    return file;
  } catch (err) {
    void vscode.window.showWarningMessage(
      `Claude Accounts could not use ${file.file} (${(err as Error).message}). Profiles are kept in VS Code only, so the cca command will not see them.`);
    return globalState;
  }
}

export async function activate(ctx: vscode.ExtensionContext): Promise<void> {
  // 1. Kho hồ sơ và cặp thư mục–hồ sơ. CLAUDE_CONFIG_DIR có sẵn lúc này đến từ ngoài VS Code (mỗi lần tải lại cửa sổ,
  //    extension host nhận lại môi trường gốc): coi đó là thư mục của hồ sơ Mặc định thay vì xoá nó.
  const home = os.homedir();
  //    Giá trị trỏ vào trong ~/.claude-profiles (do `cca env` đặt rồi mở VS Code từ shell đó) là hồ sơ khác, không phải Mặc định.
  const externalConfigDir = externalDefaultDir(process.env, home, process.platform);
  const state = sharedState(ctx.globalState, home);
  const profiles = new ProfileStore(state, home, externalConfigDir);
  const bindings = new BindingStore(state, process.platform);
  const config = claudeCodeConfig();
  ctx.environmentVariableCollection.description = 'Runs `claude` with the account this window uses';
  const applier = createApplier({
    env: process.env, config, extensionPath: ctx.extensionPath, platform: process.platform,
    terminalEnv: ctx.environmentVariableCollection,
    leakedConfigDir: externalConfigDir === undefined && Boolean(process.env.CLAUDE_CONFIG_DIR),
  });

  // 2–3. Xác định hồ sơ và áp dụng NGAY, trước mọi await, để biến môi trường có trước khi Claude Code khởi tiến trình.
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  const usage = createUsageRefresher({ findCli, run: runCli(home) });
  const app = new App(home, profiles, bindings, applier, item, config, usage);
  app.onDidRender = () => refreshAccounts(app);
  void applier.apply(app.resolution.profile);

  // 4. Thanh trạng thái.
  item.command = 'claudeAccounts.switch';
  item.name = 'Claude Accounts';
  registerAccountsView(app, ctx);
  ctx.subscriptions.push(
    item,
    vscode.commands.registerCommand('claudeAccounts.switch', () => runSwitch(app, ctx)),
    vscode.commands.registerCommand('claudeAccounts.add', async () => {
      showAccounts(app, ctx);
      await runAddAccount(app);
      await app.render();
    }),
    vscode.commands.registerCommand('claudeAccounts.manage', () => runManage(app, ctx)),
    vscode.commands.registerCommand('claudeAccounts.moveToSidebar', () => moveAccounts(app, ctx, 'sidebar')),
    vscode.commands.registerCommand('claudeAccounts.moveToEditor', () => moveAccounts(app, ctx, 'editor')),
    vscode.commands.registerCommand(REFRESH_QUOTA_COMMAND, async () => {
      reportRefresh(await app.refreshUsage([app.resolution.profile]));
    }),
    // Hồ sơ có thể bị đổi tên/xoá ở cửa sổ khác, thư mục bị xoá bên ngoài, email đổi: kiểm lại mỗi khi cửa sổ được focus.
    // Quota cũ thì lấy lại luôn, để tooltip mới khi rê chuột tới.
    vscode.window.onDidChangeWindowState((s) => {
      if (!s.focused) return;
      void app.refresh().then(() => app.refreshActiveUsageIfStale());
    }),
    // Thiết lập đè có thể được thêm hoặc gỡ khi cửa sổ đang mở: vẽ lại và cảnh báo nếu vừa xuất hiện.
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('claudeCode.environmentVariables')) return;
      void app.render();
      warnOverride(config);
    }),
  );
  // Quota trong tooltip là bản Claude Code lưu vào `.claude.json` và thời gian tương đối ("resets in…"): vẽ lại mỗi phút
  // để tooltip theo kịp bản lưu mới và không chỉ giờ cũ. Cửa sổ đang được focus thì lấy lại quota khi bản lưu đã cũ.
  const timer = setInterval(() => {
    void app.render();
    if (vscode.window.state.focused) void app.refreshActiveUsageIfStale();
  }, 60_000);
  ctx.subscriptions.push({ dispose: () => clearInterval(timer) });
  await app.render();
  void app.refreshActiveUsageIfStale();
  // Nối lại phần dùng chung nếu hồ sơ đang dùng bị mất liên kết (ví dụ lần xoá trước thất bại giữa chừng).
  if (app.resolution.reason === 'bound') void app.prepare(app.resolution.profile);
  warnOverride(config);

  // 5. Cảnh báo phiên bản Claude Code, một lần cho mỗi bản đang cài.
  const installed = vscode.extensions.getExtension('anthropic.claude-code')?.packageJSON?.version as string | undefined;
  const warnedKey = 'claudeAccounts.versionWarned';
  if (!isSupported(installed, MIN_CLAUDE_CODE_VERSION) && ctx.globalState.get(warnedKey) !== (installed ?? 'none')) {
    await ctx.globalState.update(warnedKey, installed ?? 'none');
    void vscode.window.showWarningMessage(`Claude Accounts requires Claude Code ${MIN_CLAUDE_CODE_VERSION} or later.`);
  }

  // 6. Dự án chưa gắn hồ sơ: hỏi đúng một lần.
  const askedKey = 'claudeAccounts.asked';
  if (app.resolution.reason === 'unbound' && !ctx.workspaceState.get(askedKey)) {
    await ctx.workspaceState.update(askedKey, true);
    void vscode.commands.executeCommand('claudeAccounts.switch');
  }
}

export function deactivate(): void {}
