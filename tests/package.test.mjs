import assert from 'node:assert/strict';
import { accessSync, constants, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { BUILT_CLI, REPOSITORY_ROOT } from './support/temp-project.mjs';

const manifest = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8'));

/** 收集 dist/ 下所有构建后的 JavaScript 文件。 */
function builtJavaScriptFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...builtJavaScriptFiles(absolutePath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(absolutePath);
    }
  }
  return files;
}

describe('npm 包与构建产物契约', () => {
  it('包名为 ai-coding-universe，提供 acu 可执行文件，要求 Node.js 20+，无第三方运行时依赖', () => {
    assert.equal(manifest.name, 'ai-coding-universe');
    assert.equal(manifest.type, 'module');
    assert.equal(manifest.bin?.acu, './dist/cli.js');
    assert.equal(manifest.engines?.node, '>=20');
    assert.deepEqual(manifest.dependencies ?? {}, {});
  });

  it('发布文件包含 dist 构建产物', () => {
    assert.ok(Array.isArray(manifest.files), 'package.json 应声明 files');
    assert.ok(manifest.files.includes('dist'), 'files 应包含 dist');
  });

  it('发布文件包含 skills，使包内 acu-* 技能随 npm 包发布', () => {
    assert.ok(Array.isArray(manifest.files), 'package.json 应声明 files');
    assert.ok(manifest.files.includes('skills'), 'files 应包含 skills');
    const skillEntries = readdirSync(join(REPOSITORY_ROOT, 'skills'), { withFileTypes: true }).filter(
      (entry) => entry.isDirectory() && entry.name.startsWith('acu-'),
    );
    assert.ok(
      skillEntries.some((entry) => entry.name === 'acu-init'),
      'skills/ 应包含 acu-init',
    );
    for (const entry of skillEntries) {
      assert.ok(
        readFileSync(join(REPOSITORY_ROOT, 'skills', entry.name, 'SKILL.md'), 'utf8').length > 0,
        `${entry.name}/SKILL.md 应存在且非空`,
      );
    }
  });

  it('构建后的 dist/cli.js 以 #!/usr/bin/env node 开头，可直接作为 acu 执行', () => {
    accessSync(BUILT_CLI, constants.R_OK);
    const contents = readFileSync(BUILT_CLI, 'utf8');
    assert.ok(contents.startsWith('#!/usr/bin/env node\n'), 'dist/cli.js 应保留 shebang');
    if (process.platform !== 'win32') {
      assert.notEqual(
        statSync(BUILT_CLI).mode & 0o111,
        0,
        'POSIX 上 dist/cli.js 应具有可执行位',
      );
    }
  });

  it('构建产物只导入 Node.js 内置模块或相对路径模块', () => {
    const files = builtJavaScriptFiles(join(REPOSITORY_ROOT, 'dist'));
    assert.ok(files.length > 0, 'dist/ 应包含构建产物');
    let importCount = 0;
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
        importCount += 1;
        const specifier = match[1];
        assert.match(
          specifier,
          /^(?:node:|\.{1,2}\/)/,
          `${file} 不应导入第三方运行时模块：${specifier}`,
        );
      }
    }
    assert.ok(importCount > 0, '应至少检查到一条 import');
  });
});
