import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 发布包根目录。构建后的入口位于 dist/cli.js，源码直接经 tsc 编译时
 * 本模块也位于 dist/paths.js，两者到包根的相对距离一致。
 */
export const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** 随 npm 包发布的技能目录；安装器动态扫描其中的 acu-* 技能。 */
export const SKILLS_ROOT = join(PACKAGE_ROOT, 'skills');
