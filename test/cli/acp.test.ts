import { expect, test } from 'vitest';
import { acpCommand } from '../../src/cli/acp';

const tools = (map: Record<string, string>) => (name: string) => map[name];

test('có claude-agent-acp trên PATH thì dùng bản đó', () => {
  expect(acpCommand(tools({ 'claude-agent-acp': '/bin/claude-agent-acp', npx: '/bin/npx' })))
    .toEqual({ cli: '/bin/claude-agent-acp', args: [] });
});

test('không có thì chạy bản mới nhất qua npx, không hỏi cài', () => {
  expect(acpCommand(tools({ npx: '/bin/npx' })))
    .toEqual({ cli: '/bin/npx', args: ['-y', '@agentclientprotocol/claude-agent-acp@latest'] });
});

test('không có cả hai thì undefined', () => {
  expect(acpCommand(tools({}))).toBeUndefined();
});
