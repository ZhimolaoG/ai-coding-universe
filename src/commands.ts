/** 一个子命令在帮助概览中的名称与中文说明。 */
export interface CommandSummary {
  readonly name: string;
  readonly summary: string;
}

/** CLI 对外承诺的全部子命令（具体行为由后续票据实现）。 */
export const COMMANDS: readonly CommandSummary[] = [
  { name: 'init', summary: '安装 ACU 技能、创建数据目录并写入受管入口指引' },
  { name: 'update', summary: '更新已安装的 ACU 技能与受管入口指引' },
  { name: 'validate', summary: '校验 ACU 配置、变更提案、独立行为契约、任务与审核报告' },
  { name: 'status', summary: '查看活跃变更、任务进度与下一步建议' },
  { name: 'verification', summary: '只读输出任务完成、当前验证通过、证据与验证阻断的版本化状态' },
  { name: 'verify', summary: '真实执行验证项的命令并保存可过期的执行记录' },
  { name: 'observe', summary: '记录代理或用户实际观察的验证证据，区分用户确认的签收' },
  { name: 'check-decision', summary: '记录用户明确确认的检查登记或不适用决定' },
  { name: 'review-archive', summary: '开始新一轮审核前归档当前完整审核报告，保留不可变历史' },
  { name: 'reopen', summary: '依据最新审核重开不实任务及其已完成的下游任务，保留原因与旧证据' },
  { name: 'archive', summary: '原样归档审核通过的变更，不合并或改写任何 Spec 产物' },
];

/** 以中文顿号连接的命令名列表，用于错误提示里的“可用命令”。 */
export function commandNames(): string {
  return COMMANDS.map((command) => command.name).join('、');
}

/** 判断一个词是否是我们认识的子命令。 */
export function isKnownCommand(name: string): boolean {
  return COMMANDS.some((command) => command.name === name);
}
