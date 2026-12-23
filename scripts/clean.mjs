import { rmSync } from 'node:fs';

// 删除旧的构建产物，确保 dist/ 只包含本次构建的结果。
rmSync(new URL('../dist', import.meta.url), { recursive: true, force: true });
