import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  ENTRY_SKILLS,
  listSkillFiles,
  validatePack,
} from '../scripts/check-pack.mjs';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const manifest = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8'));

/** 构造一个当前仓库对应的“理想” npm pack 文件清单。 */
function validPackFiles() {
  return [
    'package.json',
    'README.md',
    'LICENSE',
    'dist/cli.js',
    ...listSkillFiles(REPOSITORY_ROOT),
  ];
}

function asPackFiles(paths) {
  return paths.map((path) => ({ path, size: 1 }));
}

function validate(paths, overrides = {}) {
  return validatePack({
    manifest: overrides.manifest ?? manifest,
    files: asPackFiles(paths),
    repoRoot: overrides.repoRoot ?? REPOSITORY_ROOT,
  });
}

describe('npm 发布包内容校验（scripts/check-pack.mjs）', () => {
  it('包含十一个入口技能的全部文件、CLI 产物、README 与 LICENSE 时通过', () => {
    const paths = validPackFiles();
    assert.deepEqual(validate(paths), []);

    // 仓库里十一个入口技能都有 SKILL.md，并且至少带一个 reference 文件。
    for (const skill of ENTRY_SKILLS) {
      assert.ok(
        paths.includes(`skills/${skill}/SKILL.md`),
        `发布包应包含 ${skill}/SKILL.md`,
      );
      assert.ok(
        paths.some((path) => path.startsWith(`skills/${skill}/references/`)),
        `发布包应包含 ${skill} 的 references`,
      );
    }
  });

  it('缺少任意一个技能文件（例如 references 模板）都会报出具体路径', () => {
    const missing = 'skills/acu-init/references/config-template.md';
    const errors = validate(validPackFiles().filter((path) => path !== missing));
    assert.ok(
      errors.some((error) => error.includes(missing)),
      `应报告缺失的 ${missing}；实际错误：${errors.join('；')}`,
    );
  });

  it('缺少某个入口技能的整个目录时会点出该技能', () => {
    const errors = validate(
      validPackFiles().filter((path) => !path.startsWith('skills/acu-help/')),
    );
    assert.ok(
      errors.some((error) => error.includes('acu-help')),
      `应报告缺少入口技能 acu-help；实际错误：${errors.join('；')}`,
    );
  });

  it('拒绝 tests、.scratch、site、src、scripts、docs、node_modules 与临时 tarball 等仓库内容', () => {
    const forbidden = [
      'tests/package.test.mjs',
      '.scratch/bootstrap-acu-workflow/spec.md',
      'site/index.md',
      'site/.vitepress/dist/index.html',
      'src/cli.ts',
      'scripts/check-pack.mjs',
      'docs/adr/0001-hybrid-spec-model.md',
      'node_modules/yaml/package.json',
      'acu/changes/bootstrap-acu-workflow/proposal.md',
      'ai-coding-universe-0.1.3.tgz',
      'coverage/lcov.info',
      '.github/workflows/ci.yml',
    ];
    const errors = validate([...validPackFiles(), ...forbidden]);
    for (const path of forbidden) {
      assert.ok(
        errors.some((error) => error.includes(path)),
        `应拒绝发布包中的 ${path}；实际错误：${errors.join('；')}`,
      );
    }
  });

  it('拒绝根目录下的未知文件，并拒绝缺少 README、LICENSE 或 dist/cli.js', () => {
    assert.ok(validate([...validPackFiles(), 'NOTES.md']).some((error) => error.includes('NOTES.md')));

    for (const required of ['README.md', 'LICENSE', 'dist/cli.js']) {
      const errors = validate(validPackFiles().filter((path) => path !== required));
      assert.ok(
        errors.some((error) => error.includes(required)),
        `缺少 ${required} 时应失败；实际错误：${errors.join('；')}`,
      );
    }
  });

  it('拒绝任何第三方运行时依赖声明，也拒绝缺少 README/LICENSE 的 files 配置', () => {
    const withDependency = {
      ...manifest,
      dependencies: { yaml: '^2.9.1' },
    };
    const errors = validate(validPackFiles(), { manifest: withDependency });
    assert.ok(
      errors.some((error) => /依赖/.test(error) && /yaml/.test(error)),
      `应报告运行时依赖 yaml；实际错误：${errors.join('；')}`,
    );

    const filesWithoutReadme = manifest.files.filter((entry) => entry !== 'README.md');
    const manifestErrors = validate(validPackFiles(), {
      manifest: { ...manifest, files: filesWithoutReadme },
    });
    assert.ok(
      manifestErrors.some((error) => error.includes('README.md')),
      'files 未声明 README.md 时应失败',
    );
  });

  it('发布包清单为空或只有 package.json 时失败，不会误判为通过', () => {
    assert.ok(validate([]).length > 0);
    assert.ok(validate(['package.json']).length > 0);
  });
});
