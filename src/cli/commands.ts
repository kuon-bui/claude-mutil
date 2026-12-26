import path from 'node:path';
import type { AccountInfo } from '../accountInfo';
import type { Reason } from '../activeProfile';
import type { BindingStore } from '../bindingStore';
import { createProfile } from '../createProfile';
import { deleteProfile } from '../deleteProfile';
import { LOGIN_ARGS } from '../login';
import { profilesRoot } from '../paths';
import type { Profile, ProfileStore } from '../profileStore';
import { configDirEnv, createUsageRefresher } from '../usageRefresh';
import { ACP_PACKAGE, acpCommand } from './acp';
import { bold, columns, dim, paint, quotaLines, quotaSummary } from './format';
import { JSON_SCHEMA_VERSION, accountJson, type AccountJson, type AccountsJson } from './json';
import { nearestBinding, resolveForCwd, type CwdResolution } from './resolve';

/** Mọi thứ CLI cần từ bên ngoài; `main.ts` dựng bản thật, test truyền bản giả. */
export interface CliDeps {
  home: string;
  cwd: string;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  profiles: ProfileStore;
  bindings: BindingStore;
  out(s: string): void;
  err(s: string): void;
  /** Có tô màu không (stdout là TTY và không có `NO_COLOR`). */
  color: boolean;
  /** stderr là terminal: in dòng cho biết đang chạy claude bằng tài khoản nào. */
  tty: boolean;
  findCli(): string | undefined;
  /** Tìm một lệnh khác trên PATH (`npx`, `claude-agent-acp`), trả đường dẫn đầy đủ. */
  findTool(name: string): string | undefined;
  /** `cwd`: thư mục chạy, mặc định là thư mục hiện tại. */
  spawn(cli: string, args: string[], configDir: string | null, stdio: 'inherit' | 'ignore', cwd?: string): Promise<number>;
  /** Chuẩn bị thư mục hồ sơ (`prepareProfileDir`); trả các thư mục dùng chung không nối được. */
  prepare(profile: Profile): Promise<string[]>;
  removeDir(dir: string, root: string): Promise<void>;
  dirExists(p: string): boolean;
  /** Hỏi có/không; không hỏi được (không phải terminal) thì `false`. */
  confirm(question: string): Promise<boolean>;
  /** Menu chọn một hàng, trả vị trí hoặc `undefined` khi thoát; không có khi không phải terminal. */
  pick?(title: string, rows: string[], initial: number): Promise<number | undefined>;
  readInfo(profile: Profile): Promise<AccountInfo>;
  now(): number;
  version: string;
  /** Ném lỗi nếu file trạng thái không đọc được (hỏng): khi đó không lệnh nào được chạy bằng danh sách rỗng. */
  checkState(): void;
}

class UsageError extends Error {}
class CliError extends Error {}

const HELP = `Usage: cca [command] [options]

Run Claude Code with the account chosen for this folder, and manage accounts.
Profiles and folder choices are shared with the Claude Account Profiles VS Code extension.

Commands:
  cca [run] [--as <profile>] [claude args...]   Start claude with this folder's account (or --as)
  cca list [--json] [--folder <dir>]            Show accounts, sign-in, plan and quota
  cca status                                    Show which account this folder uses and why
  cca use [<profile>] [--folder <dir>]          Use <profile> for this folder (and its subfolders);
                                                without a name, choose from a menu
  cca forget [--folder <dir>]                   Stop choosing an account for this folder
  cca add <name>                                Create an account and sign in here
  cca login <profile>                           Sign in to <profile> again
  cca rename <profile> <new name>               Rename an account
  cca remove <profile> [--yes]                  Delete an account (history stays shared)
  cca usage [<profile> | --all] [--json]        Fetch the latest quota and show it
  cca env [<profile>] [--shell sh|fish|powershell|cmd]
                                                Print a command that sets CLAUDE_CONFIG_DIR in this shell
  cca acp [--as <profile>]                      Run the Claude agent for Zed with this folder's account
                                                (started by Zed; see the README)
  cca help | --version

--json prints one JSON object for other programs to read. <profile> is a profile name (any case) or id. Arguments that start with "-" go straight to claude: "cca -c".`;

const COMMANDS = new Set(['run', 'list', 'ls', 'status', 'use', 'forget', 'add', 'login', 'rename', 'remove', 'rm', 'usage', 'env', 'acp', 'help']);

/** Chạy một lệnh `cca`; trả mã thoát (0 xong, 1 lỗi, 2 dùng sai lệnh, còn lại: mã thoát của claude). */
export async function runCli(argv: string[], deps: CliDeps): Promise<number> {
  const [first, ...rest] = argv;
  try {
    if (first === '--version' || first === '-v' || first === '-V') {
      deps.out(deps.version);
      return 0;
    }
    if (first === '--help' || first === '-h' || first === 'help') {
      deps.out(HELP);
      return 0;
    }
    deps.checkState();
    if (first === undefined) return await run([], deps);
    if (first.startsWith('-')) return await run(argv, deps);
    if (!COMMANDS.has(first)) {
      throw new UsageError(`Unknown command "${first}". Run "cca help" for commands, or "cca run ${first}" to start claude with that prompt.`);
    }
    switch (first) {
      case 'run': return await run(rest, deps);
      case 'list': case 'ls': return await list(rest, deps);
      case 'status': return await status(deps);
      case 'use': return await use(rest, deps);
      case 'forget': return await forget(rest, deps);
      case 'add': return await add(rest, deps);
      case 'login': return await login(rest, deps);
      case 'rename': return await rename(rest, deps);
      case 'remove': case 'rm': return await remove(rest, deps);
      case 'usage': return await usage(rest, deps);
      case 'env': return env(rest, deps);
      case 'acp': return await acp(rest, deps);
    }
    return 2;
  } catch (e) {
    deps.err(`cca: ${(e as Error).message}`);
    return e instanceof UsageError ? 2 : 1;
  }
}

/** Tách `--name value` / `--name=value` khỏi tham số; trả giá trị (nếu có) và phần còn lại. */
function takeOption(args: string[], name: string): { value?: string; rest: string[] } {
  const rest: string[] = [];
  let value: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === name) {
      value = args[++i];
      if (value === undefined) throw new UsageError(`${name} needs a value.`);
    } else if (a.startsWith(`${name}=`)) {
      value = a.slice(name.length + 1);
    } else {
      rest.push(a);
    }
  }
  return { value, rest };
}

function takeFlag(args: string[], name: string): { set: boolean; rest: string[] } {
  return { set: args.includes(name), rest: args.filter((a) => a !== name) };
}

function noExtra(rest: string[]): void {
  if (rest.length > 0) throw new UsageError(`Unexpected argument "${rest[0]}".`);
}

function findProfile(deps: CliDeps, query: string | undefined): Profile {
  if (query === undefined || !query.trim()) throw new UsageError('Name a profile. Run "cca list" to see them.');
  const p = deps.profiles.find(query);
  if (!p) throw new CliError(`No profile named "${query}". Run "cca list" to see them.`);
  return p;
}

function requireCli(deps: CliDeps): string {
  const cli = deps.findCli();
  if (cli === undefined) {
    throw new CliError('Could not find the claude command on PATH. Install Claude Code and try again.');
  }
  return cli;
}

function current(deps: CliDeps): CwdResolution {
  return resolutionFor(deps, deps.cwd);
}

function resolutionFor(deps: CliDeps, folder: string): CwdResolution {
  return resolveForCwd(folder, deps.profiles, deps.bindings, deps.dirExists, deps.platform);
}

function folderArg(deps: CliDeps, value: string | undefined): string {
  return (deps.platform === 'win32' ? path.win32 : path.posix).resolve(deps.cwd, value ?? '.');
}

async function prepare(deps: CliDeps, profile: Profile): Promise<void> {
  const notShared = await deps.prepare(profile);
  if (notShared.length > 0) {
    deps.err(`cca: profile ${profile.name} could not share ${notShared.join(', ')} (already a real folder in ${profile.configDir}); its conversation history is kept separate.`);
  }
}

function label(profile: Profile, deps: CliDeps): string {
  return paint(profile.name, profile.color, deps.color);
}

const REASONS: Record<Reason, string> = {
  bound: 'chosen for this folder',
  'default-only': 'the only account',
  'no-folder': 'no folder',
  unbound: 'no account chosen for this folder; run "cca use <profile>"',
  'missing-profile': 'the account chosen for this folder no longer exists',
};

/** Tách `--as <profile>`, chỉ nhận ở đầu, để cờ của claude (kể cả cờ trùng tên) đi nguyên vẹn. */
function takeAs(args: string[], deps: CliDeps): { profile?: Profile; rest: string[] } {
  if (args[0] === '--as') return { profile: findProfile(deps, args[1]), rest: args.slice(2) };
  if (args[0]?.startsWith('--as=')) return { profile: findProfile(deps, args[0].slice('--as='.length)), rest: args.slice(1) };
  return { rest: args };
}

async function run(args: string[], deps: CliDeps): Promise<number> {
  const { profile: chosen, rest: claudeArgs } = takeAs(args, deps);
  let profile = chosen;
  if (profile === undefined) {
    const res = current(deps);
    if (res.reason === 'missing-profile') deps.err(`cca: ${REASONS[res.reason]}; using ${res.profile.name}.`);
    profile = res.profile;
  }
  const cli = requireCli(deps);
  await prepare(deps, profile);
  if (deps.tty) {
    const { email } = await deps.readInfo(profile);
    deps.err(dim(`● Claude as ${profile.name}${email ? ` (${email})` : ' (not signed in)'}`, deps.color));
  }
  return deps.spawn(cli, claudeArgs, configDirEnv(profile), 'inherit');
}

/**
 * Chạy adapter ACP cho Agent Panel của Zed bằng tài khoản của thư mục (Zed chạy lệnh này trong thư mục project). Zed nói
 * giao thức qua stdin/stdout nên ở đây chỉ được in ra stderr. Khi đăng nhập, Zed chạy lại lệnh này với `--cli auth login`
 * phía sau, nên tham số còn lại được chuyển nguyên.
 *
 * Hồ sơ đã gắn mà không còn thì dừng, khác `run`: trong Zed không ai thấy cảnh báo, còn lỗi lúc khởi động thì Zed hiện ra.
 * Adapter chạy ngoài thư mục project để `npx` và `cmd.exe` không đọc `.npmrc` hay chạy file của repo lạ; Zed gửi thư mục
 * project riêng cho từng cuộc trò chuyện. Dùng `~/.claude-profiles` thay vì home, vì ở home thì `~/.claude/settings.json` của
 * Mặc định bị đọc thành thiết lập project của tài khoản khác. Chưa có thư mục đó thì chỉ có Mặc định, nên home là được.
 *
 * Zed chép stderr vào file log trên đĩa, nên email chỉ in khi stderr là terminal.
 */
async function acp(args: string[], deps: CliDeps): Promise<number> {
  const { profile: chosen, rest } = takeAs(args, deps);
  const res = current(deps);
  if (chosen === undefined && res.reason === 'missing-profile') {
    throw new CliError(`${REASONS[res.reason]} (${res.folder ?? deps.cwd}). Run "cca use <profile>" there, then start the agent again.`);
  }
  const profile = chosen ?? res.profile;
  const command = acpCommand((name) => deps.findTool(name));
  if (command === undefined) {
    throw new CliError(`Could not find npx or claude-agent-acp on PATH. Install Node.js 22 or later, or run "npm install -g ${ACP_PACKAGE}".`);
  }
  await prepare(deps, profile);
  const { email } = await deps.readInfo(profile);
  const account = email === undefined ? ' (not signed in)' : deps.tty ? ` (${email})` : '';
  deps.err(`cca: Claude as ${profile.name}${account}`);
  const root = profilesRoot(deps.home);
  const cwd = deps.dirExists(root) ? root : deps.home;
  return deps.spawn(command.cli, [...command.args, ...rest], configDirEnv(profile), 'inherit', cwd);
}

/** Mỗi hồ sơ một dòng căn cột: tên, email, loại gói, quota đã lưu; `mark` thêm chữ đứng trước tên. */
async function accountRows(deps: CliDeps, profiles: Profile[], mark: (p: Profile) => string): Promise<string[]> {
  const now = deps.now();
  const rows: string[][] = [];
  for (const p of profiles) {
    const missing = !p.isDefault && !deps.dirExists(p.configDir);
    const info = missing ? undefined : await deps.readInfo(p);
    rows.push([
      `${mark(p)}${label(p, deps)}`,
      missing ? 'folder missing' : info?.email ?? dim('not signed in', deps.color),
      info?.email ? info.kind.label : '',
      info?.usage ? quotaSummary(info.usage) + dim(` (${ago(now - info.usage.fetchedAt)})`, deps.color) : '',
    ]);
  }
  return columns(rows);
}

/** In đúng một JSON ra stdout; mọi thông báo khác của lệnh có `--json` phải ra stderr. */
function printJson(deps: CliDeps, folder: string, accounts: AccountJson[]): void {
  const res = resolutionFor(deps, folder);
  const body: AccountsJson = {
    schemaVersion: JSON_SCHEMA_VERSION,
    active: { id: res.profile.id, reason: res.reason, folder: res.folder ?? folder },
    accounts,
  };
  deps.out(JSON.stringify(body));
}

async function readJson(deps: CliDeps, profile: Profile, refreshed?: boolean): Promise<AccountJson> {
  const available = profile.isDefault || deps.dirExists(profile.configDir);
  return accountJson(profile, available ? await deps.readInfo(profile) : undefined, refreshed);
}

async function list(args: string[], deps: CliDeps): Promise<number> {
  const { set: json, rest: afterJson } = takeFlag(args, '--json');
  const { value, rest } = takeOption(afterJson, '--folder');
  noExtra(rest);
  const folder = folderArg(deps, value);
  if (json) {
    printJson(deps, folder, await Promise.all(deps.profiles.list().map((p) => readJson(deps, p))));
    return 0;
  }
  const active = resolutionFor(deps, folder).profile.id;
  for (const line of await accountRows(deps, deps.profiles.list(), (p) => (p.id === active ? '* ' : '  '))) deps.out(line);
  deps.out(dim('* = account for this folder', deps.color));
  return 0;
}

function ago(ms: number): string {
  if (ms < 60_000) return 'just now';
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

async function status(deps: CliDeps): Promise<number> {
  const res = current(deps);
  const { profile } = res;
  const info = await deps.readInfo(profile);
  deps.out(`${bold(label(profile, deps), deps.color)}  ${info.email ?? 'not signed in'}${info.email ? `  ${info.kind.label}` : ''}`);
  deps.out(`Folder: ${res.folder ?? deps.cwd} (${REASONS[res.reason]})`);
  deps.out(`Config: ${profile.isDefault && profile.envDir === undefined ? `${profile.configDir} (default)` : profile.configDir}`);
  if (info.usage) for (const line of quotaLines(info.usage, deps.now())) deps.out(`  ${line}`);
  return 0;
}

async function use(args: string[], deps: CliDeps): Promise<number> {
  const { value, rest } = takeOption(args, '--folder');
  const [name, ...extra] = rest;
  noExtra(extra);
  const folder = folderArg(deps, value);
  const profile = name === undefined && deps.pick ? await pickProfile(deps, deps.pick, folder) : findProfile(deps, name);
  if (profile === undefined) {
    deps.err('cca: nothing changed.');
    return 1;
  }
  await prepare(deps, profile);
  await deps.bindings.set(folder, profile.id);
  deps.out(`${folder} now uses ${label(profile, deps)}. Open VS Code windows pick this up after a reload, Zed after a restart.`);
  return 0;
}

async function pickProfile(deps: CliDeps, pick: NonNullable<CliDeps['pick']>, folder: string): Promise<Profile | undefined> {
  const profiles = deps.profiles.list();
  const active = resolutionFor(deps, folder).profile.id;
  const rows = await accountRows(deps, profiles, () => '');
  const index = await pick(`Account for ${folder}`, rows, profiles.findIndex((p) => p.id === active));
  return index === undefined ? undefined : profiles[index];
}

async function forget(args: string[], deps: CliDeps): Promise<number> {
  const { value, rest } = takeOption(args, '--folder');
  noExtra(rest);
  const folder = value !== undefined ? folderArg(deps, value) : nearestBinding(deps.cwd, deps.bindings, deps.platform);
  if (folder === undefined || !(await deps.bindings.remove(folder))) {
    deps.out(`No account is chosen for ${folder ?? deps.cwd}.`);
    return 0;
  }
  deps.out(`${folder} no longer has an account; it uses ${deps.profiles.find('default')!.name} unless a parent folder has one.`);
  return 0;
}

async function signIn(deps: CliDeps, profile: Profile): Promise<number> {
  const cli = deps.findCli();
  if (cli === undefined) {
    deps.err(`cca: could not find the claude command on PATH; install Claude Code, then run "cca login ${profile.name}".`);
    return 1;
  }
  await prepare(deps, profile);
  deps.out(`Signing in to ${label(profile, deps)}; your browser opens the sign-in page.`);
  const code = await deps.spawn(cli, [...LOGIN_ARGS], configDirEnv(profile), 'inherit');
  const { email } = await deps.readInfo(profile);
  if (code === 0 && email) {
    deps.out(`Signed in to ${label(profile, deps)} as ${email}.`);
    return 0;
  }
  deps.err(`cca: sign-in did not finish. The profile was kept; run "cca login ${profile.name}" to try again.`);
  return 1;
}

async function add(args: string[], deps: CliDeps): Promise<number> {
  const name = args.join(' ');
  if (!name.trim()) throw new UsageError('Give the new account a name: cca add <name>');
  const profile = await createProfile(name, {
    profiles: deps.profiles, root: profilesRoot(deps.home),
    prepare: (p) => prepare(deps, p), removeDir: deps.removeDir,
  });
  const code = await signIn(deps, profile);
  if (code === 0) deps.out(`Run "cca use ${profile.name}" in a project folder to use it there.`);
  return code;
}

async function login(args: string[], deps: CliDeps): Promise<number> {
  return signIn(deps, findProfile(deps, args.join(' ')));
}

async function rename(args: string[], deps: CliDeps): Promise<number> {
  const [query, ...nameParts] = args;
  const profile = findProfile(deps, query);
  if (nameParts.length === 0) throw new UsageError('Give the new name: cca rename <profile> <new name>');
  await deps.profiles.rename(profile.id, nameParts.join(' '));
  deps.out(`Renamed ${profile.name} to ${deps.profiles.get(profile.id)!.name}.`);
  return 0;
}

async function remove(args: string[], deps: CliDeps): Promise<number> {
  const { set: yes, rest } = takeFlag(args, '--yes');
  const profile = findProfile(deps, rest.join(' '));
  if (profile.isDefault) throw new CliError('The Default profile cannot be deleted.');
  if (!yes && !(await deps.confirm(`Delete ${profile.name} and its sign-in (${profile.configDir})? Shared history is kept. [y/N] `))) {
    deps.err('cca: not deleted. Pass --yes to delete without asking.');
    return 1;
  }
  await deleteProfile(profile.id, {
    profiles: deps.profiles, bindings: deps.bindings, root: profilesRoot(deps.home), removeDir: deps.removeDir,
  });
  deps.out(`Deleted ${profile.name}.`);
  return 0;
}

function usageRefresher(deps: CliDeps, cli: string | undefined) {
  return createUsageRefresher({
    findCli: async () => cli,
    run: async (c, a, dir) => (await deps.spawn(c, a, dir, 'ignore')) === 0,
  });
}

async function usage(args: string[], deps: CliDeps): Promise<number> {
  const { set: json, rest: afterJson } = takeFlag(args, '--json');
  const { value, rest: afterFolder } = takeOption(afterJson, '--folder');
  const { set: all, rest } = takeFlag(afterFolder, '--all');
  const folder = folderArg(deps, value);
  let targets: Profile[];
  if (all) {
    noExtra(rest);
    targets = deps.profiles.list().filter((p) => json || p.isDefault || deps.dirExists(p.configDir));
  } else {
    targets = [rest.length > 0 ? findProfile(deps, rest.join(' ')) : resolutionFor(deps, folder).profile];
  }
  if (json) {
    const refresher = usageRefresher(deps, deps.findCli());
    printJson(deps, folder, await Promise.all(targets.map(async (p) => {
      const signedIn = (await readJson(deps, p)).signedIn;
      return readJson(deps, p, signedIn && (await refresher.refresh(p)) === 'ok');
    })));
    return 0;
  }
  const signedIn: Profile[] = [];
  for (const p of targets) if ((await deps.readInfo(p)).email) signedIn.push(p);
  if (signedIn.length === 0) {
    deps.err(`cca: ${targets.length === 1 ? `${targets[0].name} is not signed in` : 'no account is signed in'}.`);
    return 1;
  }
  const refresher = usageRefresher(deps, requireCli(deps));
  const results = await Promise.all(signedIn.map((p) => refresher.refresh(p)));
  let failed = false;
  for (const [i, p] of signedIn.entries()) {
    const info = await deps.readInfo(p);
    deps.out(`${bold(label(p, deps), deps.color)}  ${info.email ?? ''}`);
    if (results[i] !== 'ok') {
      failed = true;
      deps.out('  Could not fetch the latest quota; showing the last saved copy.');
    }
    if (info.usage) for (const line of quotaLines(info.usage, deps.now())) deps.out(`  ${line}`);
    else deps.out('  No quota saved yet.');
  }
  return failed ? 1 : 0;
}

type Shell = 'sh' | 'fish' | 'powershell' | 'cmd';

function env(args: string[], deps: CliDeps): number {
  const { value: shellArg, rest } = takeOption(args, '--shell');
  const shell = (shellArg ?? defaultShell(deps)) as Shell;
  if (!['sh', 'fish', 'powershell', 'cmd'].includes(shell)) throw new UsageError(`Unknown shell "${shell}"; use sh, fish, powershell or cmd.`);
  const profile = rest.length > 0 ? findProfile(deps, rest.join(' ')) : current(deps).profile;
  const dir = configDirEnv(profile);
  const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  const pq = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const lines: Record<Shell, [string, string]> = {
    sh: [`export CLAUDE_CONFIG_DIR=${sq(dir ?? '')}`, 'unset CLAUDE_CONFIG_DIR'],
    fish: [`set -gx CLAUDE_CONFIG_DIR ${sq(dir ?? '')}`, 'set -e CLAUDE_CONFIG_DIR'],
    powershell: [`$env:CLAUDE_CONFIG_DIR = ${pq(dir ?? '')}`, 'Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue'],
    cmd: [`set "CLAUDE_CONFIG_DIR=${dir ?? ''}"`, 'set CLAUDE_CONFIG_DIR='],
  };
  deps.out(dir === null ? lines[shell][1] : lines[shell][0]);
  return 0;
}

function defaultShell(deps: CliDeps): Shell {
  if (deps.env.SHELL?.endsWith('fish')) return 'fish';
  if (deps.platform === 'win32' && !deps.env.SHELL) return 'powershell';
  return 'sh';
}
