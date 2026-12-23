import { homedir } from 'node:os';
import { createInterface } from 'node:readline/promises';

/** 命令运行所需的环境事实；集中在一处便于未来在测试中替换。 */
export interface CliRuntime {
  readonly cwd: string;
  readonly homeDir: string;
  readonly interactive: boolean;
}

export function createRuntime(): CliRuntime {
  return {
    cwd: process.cwd(),
    homeDir: homedir(),
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  };
}

/** 在交互式终端询问一行文本。调用前必须确认 interactive 为真。 */
export async function ask(question: string): Promise<string> {
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await readline.question(question);
  } finally {
    readline.close();
  }
}

/** 仅把明确的肯定回答视为同意，默认是否定。 */
export function isAffirmative(answer: string): boolean {
  const normalized = answer.trim().toLowerCase();
  return normalized === 'y' || normalized === 'yes' || normalized === '是';
}
