import type { CliIo } from './io.js';

/** 用法错误统一写标准错误并返回退出码 2；不执行任何命令逻辑或写文件。 */
export function usageError(
  io: CliIo,
  message: string,
  hint = '运行 acu --help 查看用法。',
): number {
  io.err(`${message}\n${hint}\n`);
  return 2;
}

/** 操作被拒绝或校验失败：中文说明写标准错误并返回退出码 1。 */
export function failure(io: CliIo, message: string): number {
  io.err(`${message}\n`);
  return 1;
}

/** 从任意抛出值中取出可读原因，供中文错误前缀使用。 */
export function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
