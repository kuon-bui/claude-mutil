# `cca acp`: Agent Panel của Zed dùng tài khoản theo project — Design

## Intent

Người dùng Zed cũng có được phần chính của extension: mỗi project tự dùng đúng tài khoản Claude trong Agent Panel, chung
danh sách hồ sơ và bảng thư mục → tài khoản với VS Code và `cca`. Người dùng đã duyệt hướng này trong chat (2026-12-24).

## Goals

- Một mục `agent_servers` trong settings của Zed dùng cho mọi project; `cca acp` tự chọn tài khoản theo thư mục.
- Nút đăng nhập của Zed đăng nhập vào đúng tài khoản của project (project nhiều thư mục: xem giới hạn bên dưới).
- README hướng dẫn cài cho Zed, kèm mẫu `tasks.json` cho `cca use` và `cca usage`.

## Non-goals

- Extension Zed, status bar, trang Accounts (Zed không cho extension thêm giao diện).
- Đổi tài khoản khi agent đang chạy: phải khởi động lại agent.
- Tự sửa settings của Zed.

## Anti-goals

- Âm thầm chạy bằng tài khoản khác với tài khoản đã chọn.
- In bất cứ gì ra stdout: đó là kênh giao thức ACP.
- Đọc, chép hay gửi token.

## Điều đã kiểm trong mã nguồn (Zed 1.33.0, claude-agent-acp 0.119.2)

- `agent_servers` chỉ đọc từ settings người dùng, không đọc `.zed/settings.json` của project.
- Zed chạy agent với thư mục hiện tại là thư mục đầu tiên của project (không có project: thư mục home).
- Adapter đọc `CLAUDE_CONFIG_DIR`, không thì `~/.claude`; nhận thư mục project qua từng phiên ACP; tự thoát khi stdin đóng.
- Đăng nhập: Zed chạy lại đúng lệnh agent, thêm `--cli auth login …`, trong thư mục của file đang mở (không phải thư mục đầu
  tiên), nên project nhiều thư mục có thể ra tài khoản khác; `cca` không biết được, chỉ ghi trong README. Bước này không qua shell,
  nên trên Windows `cca` (`cca.cmd`) không chạy được; `node` thì được (Zed thay bằng đường dẫn node đầy đủ).
- Agent thoát lúc khởi động: Zed hiện phần stderr cuối. Mọi dòng stderr cũng được ghi vào `Zed.log`.
- Với agent `custom`, Zed không xoá `ANTHROPIC_API_KEY` như với agent từ registry; key đó thắng tài khoản đã chọn.

## Approaches considered

1. **`cca acp` bọc adapter (chọn).** Mỏng, dùng lại cách chọn hồ sơ của `cca run`, không phải hiểu ACP.
2. **Mỗi tài khoản một mục `agent_servers`** với `env.CLAUDE_CONFIG_DIR`. Không cần code nhưng phải tự chọn đúng mỗi lần.
3. **Viết extension Zed.** Không có chỗ đặt giao diện, và extension cung cấp agent đã bị Zed bỏ.

## Decisions

- **Cú pháp:** `cca acp [--as <profile>] [tham số adapter…]`. `--as` chỉ nhận ở đầu; phần còn lại chuyển nguyên.
- **Adapter:** `claude-agent-acp` trên `PATH` nếu có (người dùng tự ghim phiên bản, khởi động nhanh, chạy offline), không thì
  `npx -y @agentclientprotocol/claude-agent-acp@latest`. Không có cả hai: mã 1 kèm cách cài.
- **Thư mục chạy adapter:** `~/.claude-profiles` (chưa có thì home), không phải project, để `npx` và `cmd.exe` không đọc
  `.npmrc` hay chạy file của repo lạ. Không dùng thẳng home, vì khi đó `~/.claude/settings.json` thành thiết lập project.
  Mục PATH tương đối bị bỏ qua khi tìm adapter.
- **API key trong môi trường:** mẫu settings đặt `ANTHROPIC_API_KEY` rỗng; `cca` không tự xoá, để ai cố ý dùng key vẫn được.
- **Hồ sơ đã gắn bị mất** (cặp gắn còn nhưng hồ sơ hoặc thư mục không còn): dừng với mã 1. Xoá bằng `cca remove` hay trang
  Accounts thì cặp gắn bị xoá theo, nên thư mục về tài khoản của thư mục cha hoặc Mặc định như trước nay. Khác `cca run` (cảnh báo rồi dùng Mặc định), vì trong Zed cảnh báo đó không ai thấy.
- **Chưa gắn:** dùng Mặc định như `cca run`.
- **Thông báo:** một dòng stderr cho biết đang dùng tài khoản nào, chỉ kèm email khi là terminal (xem được bằng `dev: open acp logs`).
