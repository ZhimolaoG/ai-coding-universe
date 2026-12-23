import { commandNames, isKnownCommand } from './commands.js';
import { renderHelp } from './help.js';
import { readVersion } from './version.js';

/** CLI 的输出端口；测试或嵌入方可以替换，产品入口写入标准输出与标准错误。 */
export interface CliIo {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

const HELP_WORDS = new Set(['--help', 'help']);
const VERSION_WORDS = new Set(['--version']);

/**
 * CLI 的程序入口：接收去掉 node 与脚本路径后的参数，返回进程退出码。
 * 这里不读取 process.argv、不直接写控制台，便于后续按最高接缝测试各子命令。
 *
 * 退出码约定：0 成功；1 校验失败或操作被拒绝；2 用法错误。
 */
export function runCli(argv: readonly string[], io: CliIo): number {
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

  if (isKnownCommand(command)) {
    // 票据 01 只建立 CLI 底座：具体子命令的行为由后续票据实现，
    // 在此之前明确失败，避免用户误以为命令已经执行成功。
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

/** 用法错误统一写标准错误并返回退出码 2；不执行任何命令逻辑或写文件。 */
function usageError(io: CliIo, message: string, hint: string): number {
  io.err(`${message}\n${hint}\n`);
  return 2;
}
