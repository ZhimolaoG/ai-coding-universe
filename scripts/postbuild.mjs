import { chmodSync, readFileSync } from 'node:fs';

const cliUrl = new URL('../dist/cli.js', import.meta.url);
const firstLine = readFileSync(cliUrl, 'utf8').split('\n', 1)[0];

if (firstLine !== '#!/usr/bin/env node') {
  throw new Error('dist/cli.js 缺少 #!/usr/bin/env node 起始行，无法作为 acu 可执行文件发布。');
}

// npm 安装时会设置 bin 的可执行位；本地直接从构建产物运行时也保持一致。
chmodSync(cliUrl, 0o755);
