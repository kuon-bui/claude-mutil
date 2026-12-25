import fs from 'node:fs';
import os from 'node:os';
import readline from 'node:readline/promises';
import { readAccountInfo } from '../accountInfo';
import { BindingStore } from '../bindingStore';
import { FileStore } from '../fileStore';
import { externalDefaultDir, stateFile } from '../paths';
import { DEFAULT_PROFILE_ID, ProfileStore } from '../profileStore';
import { prepareProfileDir, removeProfileDir } from '../sharedLinks';
import { fallbackClaude, findClaude, findOnPath, spawnClaude } from './claude';
import { pick } from './pick';
import { runCli, type CliDeps } from './commands';

/** Phiên bản lấy từ `package.json` lúc build (esbuild `define`). */
declare const __CLI_VERSION__: string;

async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await rl.question(question)).trim());
  } finally {
    rl.close();
  }
}

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function readdir(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

async function main(): Promise<number> {
  const home = os.homedir();
  const { env, platform } = process;
  const store = new FileStore(stateFile(home));
  const profiles = new ProfileStore(store, home, externalDefaultDir(env, home, platform));
  const deps: CliDeps = {
    home, cwd: process.cwd(), platform, env, profiles,
    bindings: new BindingStore(store, platform),
    out: (s) => process.stdout.write(`${s}\n`),
    err: (s) => process.stderr.write(`${s}\n`),
    color: Boolean(process.stdout.isTTY) && env.NO_COLOR === undefined && env.TERM !== 'dumb',
    tty: Boolean(process.stderr.isTTY),
    findCli: () => findClaude(env, platform, isFile) ?? fallbackClaude(home, platform, readdir, isFile),
    findTool: (name) => findOnPath(name, env, platform, isFile, true),
    spawn: (cli, args, configDir, stdio, cwd) => spawnClaude(cli, args, configDir, stdio, env, cwd),
    prepare: (p) => prepareProfileDir(p, profiles.get(DEFAULT_PROFILE_ID)!.configDir, platform),
    removeDir: removeProfileDir,
    dirExists: fs.existsSync,
    confirm,
    pick: process.stdin.isTTY && process.stderr.isTTY
      ? (title, rows, initial) => pick(process.stdin, process.stderr, title, rows, initial)
      : undefined,
    readInfo: (p) => readAccountInfo(p, home),
    now: Date.now,
    version: __CLI_VERSION__,
    checkState: () => store.check(),
  };
  return runCli(process.argv.slice(2), deps);
}

main().then(
  (code) => { process.exitCode = code; },
  (err: unknown) => {
    process.stderr.write(`cca: ${(err as Error).message ?? String(err)}\n`);
    process.exitCode = 1;
  },
);
