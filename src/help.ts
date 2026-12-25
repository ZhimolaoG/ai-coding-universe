import { COMMANDS } from './commands.js';

/** 生成 `acu --help` 的中文命令概览；版本号来自 package.json。 */
export function renderHelp(version: string): string {
  const padding = Math.max(...COMMANDS.map((command) => command.name.length)) + 2;
  const commandLines = COMMANDS.map(
    (command) => `  ${command.name.padEnd(padding)}${command.summary}`,
  );
  const lines = [
    `AI Coding Universe（acu）${version}`,
    '',
    '中文优先、跨 Agent 平台的 AI 编程工作流命令行工具。',
    '',
    '用法：',
    '  acu <命令> [选项]',
    '  acu --help',
    '  acu --version',
    '',
    '可用命令：',
    ...commandLines,
    '',
    '获取帮助：',
    '  acu --help    显示本帮助',
    '  acu help      同上',
    '  acu --version 显示版本号',
    '',
    '常用用法：',
    '  acu init --agent <平台> [--global] [--link] [--copy] [--yes]',
    '  acu update [--agent <平台>] [--global]',
    '  acu validate [--json]',
    '  acu status [--change <change-id>] [--json]',
    '  acu verification --change <change-id> [--json]',
    '  acu verify --change <change-id> --item <V#> [--attach <path>]... [--json]',
    '  acu observe --change <change-id> --item <V#> --observer <agent|user> --operation <text> --result <passed|failed> [--confirm] [--json]',
    '  acu check-decision --change <change-id> --candidate <candidate-id> --decision <register|not-applicable> --confirm [--json]',
    '  acu review-archive --change <change-id> [--json]',
    '  acu reopen --change <change-id> --task <T#> --reason <text> [--json]',
    '  acu archive <change-id> [--json]',
    '',
    '平台标识：dsh、claude-code、codex、cursor、github-copilot、gemini-cli、opencode；',
    '可用 --agent all 选择全部平台，--agent 可以重复指定。',
    '',
    '退出码：',
    '  0  成功',
    '  1  校验失败或操作被拒绝',
    '  2  用法错误',
    '',
  ];
  return lines.join('\n');
}
