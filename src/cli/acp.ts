/** Adapter nối Claude Code với trình soạn thảo dùng Agent Client Protocol (Zed). Đọc `CLAUDE_CONFIG_DIR` như `claude`. */
export const ACP_PACKAGE = '@agentclientprotocol/claude-agent-acp';

/**
 * Cách chạy adapter: bản đã cài trên PATH trước (khởi động nhanh, người dùng tự giữ phiên bản, chạy được khi mất mạng),
 * không thì bản mới nhất qua `npx`. `undefined` khi không có cả hai.
 */
export function acpCommand(find: (name: string) => string | undefined): { cli: string; args: string[] } | undefined {
  const installed = find('claude-agent-acp');
  if (installed !== undefined) return { cli: installed, args: [] };
  const npx = find('npx');
  return npx === undefined ? undefined : { cli: npx, args: ['-y', `${ACP_PACKAGE}@latest`] };
}
