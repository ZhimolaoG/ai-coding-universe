#!/usr/bin/env node
import { runCli } from './run.js';

try {
  process.exitCode = await runCli(process.argv.slice(2), {
    out: (text) => {
      process.stdout.write(text);
    },
    err: (text) => {
      process.stderr.write(text);
    },
  });
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  process.stderr.write(`acu 运行失败：${reason}\n`);
  process.exitCode = 1;
}
