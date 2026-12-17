# Terminal CLI (`claude-accounts` / `cca`) — Design

## Intent

Người dùng `claude` trong terminal (ngoài VS Code) cũng có được những gì extension đang cho: nhiều tài khoản cùng
đăng nhập, mỗi project nhớ tài khoản của nó, đổi tài khoản nhanh, xem quota. CLI và extension dùng **chung một
danh sách hồ sơ và bảng project → tài khoản**, nên chọn ở bên nào thì bên kia cũng thấy.

Người dùng đã giao phần "làm thế nào" cho Claude; mọi lựa chọn dưới đây là quyết định của Claude.

## Goals

- Một lệnh `cca` (tên dài `claude-accounts`) chạy `claude` bằng tài khoản của thư mục hiện tại.
- Quản lý hồ sơ từ terminal: liệt kê, thêm + đăng nhập, đăng nhập lại, đổi tên, xoá, gắn/bỏ gắn thư mục, xem quota.
- Extension và CLI đọc/ghi cùng một file trạng thái trên đĩa; người đang dùng extension được chuyển dữ liệu tự động.
- Không phụ thuộc VS Code: chạy được trên máy chỉ có Node ≥ 20 và `claude`.

## Non-goals

- Hook shell tự đổi tài khoản khi `cd` (có `cca env` để làm tay; hook để sau).
- Phát hành lên npm (việc ra ngoài; để người dùng quyết). Bản này cài bằng `npm install -g .` từ repo, hoặc chạy
  `node dist/cli.js`.
- Extension tự nhận thay đổi từ CLI ngay lập tức (extension đã kiểm lại khi cửa sổ được focus; gắn thư mục mới có
  hiệu lực sau khi tải lại cửa sổ, như hiện nay).

## Anti-goals

- CLI đọc, chép hay gửi token. Giống extension: chỉ đặt `CLAUDE_CONFIG_DIR` và đọc `.claude.json`.
- Làm mất danh sách hồ sơ của người dùng extension khi nâng cấp (file hỏng hay chuyển dữ liệu lỗi không được ghi đè).

## Approaches considered

1. **Wrapper + file trạng thái chung (chọn).** `cca` tìm hồ sơ cho thư mục, đặt `CLAUDE_CONFIG_DIR`, rồi chạy
   `claude` với stdio kế thừa. Không đụng shell của người dùng, chạy giống nhau trên mọi shell/OS.
2. **Chỉ hook shell** (`eval "$(cca hook zsh)"`, đổi biến mỗi lần `cd`). Liền mạch hơn nhưng phải viết và giữ hook
   cho bash/zsh/fish/PowerShell, và biến lọt sang mọi lệnh khác trong shell. Để sau; `cca env` là bước đệm.
3. **CLI chỉ đọc file riêng, không chung với extension.** Đơn giản nhất nhưng hai danh sách hồ sơ lệch nhau — trái
   với mục đích.

## Decisions

- **File trạng thái:** `~/.claude-profiles/state.json`, dạng `{ "<khoá>": <giá trị> }` với đúng các khoá
  `globalState` hiện dùng (`claudeAccounts.profiles`, `claudeAccounts.bindings`). `FileStore` cài `KeyValueStore`
  nên `ProfileStore`/`BindingStore` không đổi. Đọc lại file mỗi lần `get` (đồng bộ, file nhỏ); ghi bằng file tạm +
  rename. File không phải JSON hợp lệ: `get` trả `undefined`, `update` ném lỗi (không ghi đè).
- **Chuyển dữ liệu:** khi extension kích hoạt, mỗi khoá chưa có trong file mà có trong `globalState` thì chép sang.
  Không xoá `globalState` (quay lại bản cũ vẫn chạy).
- **Chọn hồ sơ theo thư mục:** đi từ thư mục hiện tại lên gốc, thư mục cha gần nhất có gắn thì thắng (gõ `cca` trong
  `src/` của project vẫn đúng tài khoản). Không có thì như extension: Mặc định, lý do `unbound`/`default-only`.
- **`CLAUDE_CONFIG_DIR` ngoài:** như extension, coi là thư mục của Mặc định — trừ khi nó trỏ vào trong
  `~/.claude-profiles` (do `cca env` đặt), khi đó bỏ qua.
- **Tìm `claude`:** tìm trên `PATH` (có `PATHEXT` trên Windows). File chạy trực tiếp được (`.exe`, POSIX) dùng
  đường dẫn đầy đủ; `.cmd`/`.bat` thì chạy qua shell với tham số được trích dẫn.
- **Hiển thị:** màu hồ sơ (id `ThemeColor`) đổi sang màu ANSI; tắt màu khi không phải TTY hoặc có `NO_COLOR`.
  Chuỗi hiện cho người dùng bằng tiếng Anh như extension.
- **Đóng gói:** esbuild build `src/cli/main.ts` → `dist/cli.js` (có shebang), `bin` trong `package.json` cho
  `claude-accounts` và `cca`. Không thêm dependency (dùng `node:util` `parseArgs` không được vì cần truyền nguyên
  tham số cho `claude`; tự tách tham số).

## Commands

```
cca [run] [--as <profile>] [claude args…]   chạy claude bằng tài khoản của thư mục (hoặc --as)
cca list                                    hồ sơ, email, loại gói, quota; đánh dấu hồ sơ của thư mục này
cca status                                  thư mục này dùng tài khoản nào và vì sao
cca use <profile> [--folder <dir>]          gắn thư mục (mặc định: thư mục hiện tại)
cca forget [--folder <dir>]                 bỏ gắn thư mục
cca add <name>                              tạo hồ sơ rồi chạy `claude auth login` trong terminal này
cca login <profile>                         đăng nhập lại
cca rename <profile> <new name>
cca remove <profile> [--yes]
cca usage [<profile> | --all]               lấy lại quota (`claude -p /usage`) rồi in
cca env [<profile>] [--shell sh|fish|powershell|cmd]   in lệnh đặt CLAUDE_CONFIG_DIR cho shell
cca help | --help | -h,  cca --version
```

`<profile>` khớp theo tên (không phân biệt hoa thường) hoặc id. `cca` không tham số, hoặc tham số đầu là cờ (bắt đầu
bằng `-`, trừ `-h`/`--help`/`--version`), nghĩa là `run` (vd `cca -c`). Tham số đầu là chữ mà không phải tên lệnh thì
báo lỗi và gợi ý `cca run …` — để gõ sai tên lệnh (`cca lsit`) không mở claude với câu lệnh lạ làm prompt.

## Left to the builder

Cách trình bày bảng `list`/`usage`, câu chữ thông báo lỗi, cấu trúc file trong `src/cli/`.
