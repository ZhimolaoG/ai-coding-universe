import { runArchive } from './commands/archive.js';
import { runInit } from './commands/init.js';
import { runReviewArchive } from './commands/review-archive.js';
import { runReopen } from './commands/reopen.js';
import { runStatus } from './commands/status.js';
import { runUpdate } from './commands/update.js';
import { runValidate } from './commands/validate.js';
import { runVerification } from './commands/verification.js';
import { runVerify } from './commands/verify.js';
import { runObserve } from './commands/observe.js';
import { runCheckDecision } from './commands/check-decision.js';
import { commandNames, isKnownCommand } from './commands.js';
import { renderHelp } from './help.js';
import type { CliIo } from './io.js';
import { createRuntime, type CliRuntime } from './runtime.js';
import { usageError } from './usage.js';
import { readVersion } from './version.js';

export type { CliIo } from './io.js';

const HELP_WORDS = new Set(['--help', 'help']);
const VERSION_WORDS = new Set(['--version']);

/**
 * CLI 的程序入口：接收去掉 node 与脚本路径后的参数，返回进程退出码。
 * 这里不读取 process.argv、不直接写控制台，便于后续按最高接缝测试各子命令。
 *
 * 退出码约定：0 成功；1 校验失败或操作被拒绝；2 用法错误。
 */
export async function runCli(
  argv: readonly string[],
  io: CliIo,
  runtime: CliRuntime = createRuntime(),
): Promise<number> {
  const [command, ...rest] = argv;

  if (command === undefined) {
    return usageError(
      io,
      '缺少子命令。',
      `可用命令：${commandNames()}。运行 acu --help 查看用法。`,
    );
  }

  if (HELP_WORDS.has(command)) {
    if (rest.length > 0) {
      return extraArgumentsError(io, command, rest);
    }
    io.out(renderHelp(readVersion()));
    return 0;
  }

  if (VERSION_WORDS.has(command)) {
    if (rest.length > 0) {
      return extraArgumentsError(io, command, rest);
    }
    io.out(`${readVersion()}\n`);
    return 0;
  }

  if (command === 'init') {
    return runInit(rest, io, runtime);
  }

  if (command === 'update') {
    return runUpdate(rest, io, runtime);
  }

  if (command === 'validate') {
    return runValidate(rest, io, runtime);
  }

  if (command === 'status') {
    return runStatus(rest, io, runtime);
  }

  if (command === 'verification') {
    return runVerification(rest, io, runtime);
  }

  if (command === 'verify') {
    return runVerify(rest, io, runtime);
  }

  if (command === 'observe') {
    return runObserve(rest, io, runtime);
  }

  if (command === 'check-decision') {
    return runCheckDecision(rest, io, runtime);
  }

  if (command === 'review-archive') {
    return runReviewArchive(rest, io, runtime);
  }

  if (command === 'reopen') {
    return runReopen(rest, io, runtime);
  }

  if (command === 'archive') {
    return runArchive(rest, io, runtime);
  }

  if (isKnownCommand(command)) {
    // 尚未实现的子命令明确失败，避免用户误以为命令已经执行成功。
    io.err(`子命令 ${command} 尚未实现；该命令的具体行为将在后续版本提供。\n`);
    return 1;
  }

  if (command.startsWith('-')) {
    return usageError(
      io,
      `未知选项：${command}。`,
      `可用命令：${commandNames()}。运行 acu --help 查看用法。`,
    );
  }

  return usageError(
    io,
    `未知命令：${command}。`,
    `可用命令：${commandNames()}。运行 acu --help 查看用法。`,
  );
}

function extraArgumentsError(io: CliIo, command: string, rest: readonly string[]): number {
  const kind = command.startsWith('-') ? '选项' : '命令';
  return usageError(
    io,
    `${kind} ${command} 不接受额外参数：${rest.join(' ')}。`,
    '运行 acu --help 查看用法。',
  );
}
