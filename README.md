# Claude Account Profiles

A VS Code extension that keeps several Claude Code accounts signed in at once. Each project remembers its own account, and you switch accounts with one click on the status bar. The extension never reads, copies, or sends tokens.

> **Version 0.1.0 has only been checked by hand on Windows 11.** Checked: installing, adding an account, one account per window, asking once for a new project, shared history, and the warning when a profile is missing. Not yet checked by hand: deleting a profile through "Manage Profiles" and staying signed in after a reboot. Not yet tried on macOS or Linux. If you hit a bug, please report it with your OS and Claude Code version.

## Installation

1. You need the **Claude Code** extension (`anthropic.claude-code`), version 2.1.323 or later.
2. Install **Claude Account Profiles** (`kuon.claude-account-profiles`) from the VS Code Marketplace,
   or from a terminal: `code --install-extension kuon.claude-account-profiles`.
   A `.vsix` for each version is also attached to the [GitHub releases](https://github.com/kuon-bui/claude-mutil/releases) (**Extensions** → `…` → **Install from VSIX…**).
3. Reload the window. The status bar (bottom right) shows **Claude: Default**, which is the account you are already signed in with.

## Commands

| Command | What it does |
|---|---|
| **Claude Accounts: Switch Account** (or click the status bar) | Opens the Accounts tab: pick an account, see its type and quota. The choice is remembered per folder. |
| **Claude Accounts: Add Account** | Opens the Accounts tab, then asks for a name and signs in from the terminal (your browser opens the sign-in page). |
| **Claude Accounts: Manage Profiles** | Opens the same Accounts tab to rename, sign in again, or delete a profile. |
| **Claude Accounts: Move Accounts to Sidebar** (or the sidebar button in the Accounts tab's title bar) | Moves the Accounts page into its own view in the activity bar. **Open Accounts in Editor** (the button in the view's title bar) moves it back to a tab. The choice is remembered. |
| **Claude Accounts: Refresh Quota** (or **Refresh quota** in the status bar tooltip) | Fetches the latest quota for the account this window uses. The **Refresh quota** button on the Accounts tab does this for every signed-in account. |

The quota shown is the copy Claude Code saves in `.claude.json`. To refresh it, the extension runs `claude -p /usage` with that profile's `CLAUDE_CONFIG_DIR`. Claude Code then fetches the quota using its own sign-in, so the extension still never touches tokens, and no model request is made. While a window is focused, the account it uses is refreshed in the background whenever its saved quota is older than 5 minutes. VS Code has no hover event for status bar items, so the tooltip is already up to date when you hover over it instead of being fetched on hover.

After you switch accounts, the extension offers to **reload the window**. Claude Code only picks up the new account when it restarts.

When you open a project that has no account yet, the extension asks once (the Accounts tab shows “Which Claude account should this project use?”). If you skip it, the project uses **Default** and the status bar shows "(not chosen)".

## Terminal (CLI)

**Inside VS Code** you don't need to install anything: `claude` typed in a new VS Code terminal uses the account of that window. Terminals that were already open when you switched accounts keep the previous account until you relaunch them (VS Code marks them with a warning icon) or open a new one.

**In any other terminal**, the `cca` command (long name `claude-accounts`) gives `claude` in a terminal the same accounts and per-folder choices as the extension. Both read and write the same list.

**Install** (Node 20 or later): clone this repository, then run `npm install`, `npm run build` and `npm install -g .`. You can also run `node dist/cli.js` without installing.

| Command | What it does |
|---|---|
| `cca` or `cca run [--as <profile>] [claude args…]` | Starts `claude` with the account chosen for this folder, or for the nearest parent folder that has one. Arguments that start with `-` go straight to claude: `cca -c` continues the last conversation. |
| `cca list [--json] [--folder <dir>]` | Lists accounts with email, plan and the last saved quota. `*` marks the account for this folder. `--json`: see [JSON output](#json-output). |
| `cca status` | Shows which account this folder uses and why. |
| `cca use [<profile>] [--folder <dir>]` | Uses `<profile>` for this folder and its subfolders. Without a name, it shows a menu: arrow keys to move, Enter to choose, Esc to cancel. VS Code windows that are already open pick this up after a reload. |
| `cca forget [--folder <dir>]` | Removes the account choice for this folder. |
| `cca add <name>` / `cca login <profile>` | Creates an account and signs in, or signs in again, in this terminal (`claude auth login`). |
| `cca rename <profile> <new name>` / `cca remove <profile> [--yes]` | Renames or deletes an account, the same way the Accounts tab does. |
| `cca usage [<profile> \| --all] [--json]` | Fetches the latest quota (`claude -p /usage`) and shows it. |
| `cca acp [--as <profile>]` | Runs the Claude agent for Zed with this folder's account. Zed starts it for you; see [Zed](#zed). |
| `cca env [<profile>] [--shell sh\|fish\|powershell\|cmd]` | Prints a command that sets `CLAUDE_CONFIG_DIR` in the current shell, e.g. `eval "$(cca env work)"` or `cca env work \| Invoke-Expression`. |

`<profile>` is a profile name in any case, or its id.

`cca` looks for `claude` on `PATH`. If it isn't there, it tries `~/.local/bin`, then the binary that ships with the Claude Code VS Code extension (the newest installed version). On Windows, a `claude.cmd` installed by npm runs through `cmd.exe`, so arguments containing `%` may be changed.

### JSON output

`cca list --json` and `cca usage --json` print one JSON object on stdout, for other programs to read. Errors go to stderr with exit code 1 or 2, and then stdout is empty.

```json
{
  "schemaVersion": 1,
  "active": { "id": "1a2b3c4d", "reason": "bound", "folder": "/home/me/project" },
  "accounts": [
    {
      "id": "1a2b3c4d", "name": "Work", "color": "charts.green", "isDefault": false,
      "configDir": "/home/me/.claude-profiles/1a2b3c4d",
      "available": true, "signedIn": true, "email": "me@example.com", "plan": "Team",
      "usage": {
        "fetchedAt": 1798163944256,
        "limits": [{ "kind": "session", "label": "Session (5h)", "percent": 32, "resetsAt": 1798170000000 }]
      }
    }
  ]
}
```

- `active` is the account for `--folder` (default: the current folder), with the same `reason` as `cca status`: `bound`, `unbound`, `default-only` or `missing-profile`.
- `configDir` is the value of `CLAUDE_CONFIG_DIR` that runs Claude Code as the account. `null` means the variable must be unset.
- `kind` is `session`, `weekly`, `weekly_scoped` (one model only) or `other` (any other limit of the plan, such as a team's daily one). Times are milliseconds since 1970.
- `cca list` only reads saved files. `cca usage` fetches first and adds `refreshed` to each account it was asked for.
- The output contains email addresses, but never tokens. New fields may be added; `schemaVersion` changes when existing ones do.

## Zed

Zed extensions can't add a status bar item or a page like the Accounts tab, so in Zed you use `cca` instead. It shares accounts and folder choices with VS Code.

**Agent Panel.** Install `cca` as described above, then add one agent to your Zed settings (`zed: open settings file`). It works for every project on this computer: Zed starts it in the project folder, and `cca` picks that folder's account.

macOS and Linux:

```json
"agent_servers": {
  "claude-accounts": {
    "type": "custom",
    "command": "cca",
    "args": ["acp"],
    "env": { "ANTHROPIC_API_KEY": "" }
  }
}
```

Windows (use the path of your clone; with `cca` as the command, Zed's sign-in button can't start it, and the agent can't start either if PowerShell scripts are disabled):

```json
"agent_servers": {
  "claude-accounts": {
    "type": "custom",
    "command": "node",
    "args": ["C:/path/to/claude-mutil/dist/cli.js", "acp"],
    "env": { "ANTHROPIC_API_KEY": "" }
  }
}
```

The empty `ANTHROPIC_API_KEY` stops an API key in your environment from replacing the chosen account. Put this in your user settings: Zed ignores `agent_servers` in a project's `.zed/settings.json`.

Then start a new thread with **claude-accounts**. Options such as `default_config_options` from an existing `claude-acp` entry can be copied to this one.

- `cca acp` runs [`claude-agent-acp`](https://github.com/agentclientprotocol/claude-agent-acp), the adapter Zed uses for Claude. If it is on `PATH`, that copy is used; otherwise the latest version is downloaded with `npx`. It needs Node 22 or later. For a faster start, run `npm install -g @agentclientprotocol/claude-agent-acp`.
- After `cca use`, restart Zed: a running agent keeps the account it started with.
- If a project has several folders, the first one decides the account. Zed's sign-in button and the tasks below use the folder of the file you have open instead, so open a file from the first folder before using them, or run `cca login <profile>` and `cca use --folder <dir>` in a terminal.
- A Git worktree is a different folder, so choose an account for it, or for a parent folder that contains all of them.
- Deleting an account also clears its folder choices, so those folders go back to a parent folder's account or Default. If an account is still chosen but its folder is missing from disk, the agent stops with an error.
- In SSH and WSL projects the agent runs on the remote machine: install `cca` there, add accounts and choose folders there, and set `agent_servers` in that machine's Zed settings.
- `dev: open acp logs` shows which account the agent started with.

**Tasks.** To choose an account or see quota from inside Zed, add these to `zed: open tasks` and run them with `task: spawn`:

```json
[
  { "label": "Claude: choose account", "command": "cca use", "cwd": "$ZED_WORKTREE_ROOT" },
  { "label": "Claude: quota", "command": "cca usage --all", "cwd": "$ZED_WORKTREE_ROOT" }
]
```

On Windows, write `cca.cmd` instead of `cca` if PowerShell scripts are disabled.

## How it works

- The **Default** profile is your existing `~/.claude`. Every other profile is a folder `~/.claude-profiles/<id>`.
- Each VS Code window sets `CLAUDE_CONFIG_DIR` for its own Claude Code, so two windows can run two accounts at the same time.
- The list of profiles and the folder-to-account pairs are stored in `~/.claude-profiles/state.json`, shared by every VS Code window and by `cca`. Nothing is written to the project's `.vscode/settings.json`. The first time a version with the CLI starts, the extension copies the list it kept in VS Code's own storage into this file. The old copy is left in place, so going back to an earlier version still works.

### Shared vs. separate

| Part | Across profiles |
|---|---|
| Sign-in | **Separate** |
| Conversation history (`projects/`) | Shared: one account can resume another account's conversations |
| `skills/`, `plugins/`, `commands/` | Shared |
| `settings.json`, `CLAUDE.md` | **Copied** from `~/.claude` when the profile is created, then each profile keeps its own copy |

`settings.json` and `CLAUDE.md` can't be shared through links: Claude Code saves them by replacing the file, which breaks the link. So a change to settings (including the model and which plugins are enabled) or to `CLAUDE.md` only applies to the profile where you made it.

## Caveats

- **The `claudeCode.environmentVariables` setting:** if you set `CLAUDE_CONFIG_DIR` there, Claude Code gives it priority and the extension can't switch accounts. The extension warns you about this; remove `CLAUDE_CONFIG_DIR` from that setting.
- **Claude Console (API keys):** accounts that use an API key set through an environment variable (`ANTHROPIC_API_KEY`) can't be separated per folder. The extension only separates sign-ins stored in the config folder.
- **Deleting a profile** only removes the `~/.claude-profiles/<id>` folder (including that profile's sign-in). Conversation history and the shared folders are kept. On macOS, the sign-in entry in Keychain is not removed; sign out inside Claude first if you want it gone completely.
- **Remote / WSL:** the extension runs on the same machine as Claude Code, and profiles live in that machine's home folder.
- On Windows, the shared folders are junctions (no admin rights needed).
