import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL_DIRECTORY = join(REPOSITORY_ROOT, '.agents', 'skills', 'acu-release');
const SKILL_FILE = join(SKILL_DIRECTORY, 'SKILL.md');
const API_REFERENCE = join(SKILL_DIRECTORY, 'references', 'github-api.md');

describe('仓库专用 acu-release 技能契约', () => {
  it('有合法的入口文件，且是仅用户显式调用的项目技能', () => {
    assert.ok(existsSync(SKILL_FILE), '应存在 .agents/skills/acu-release/SKILL.md');
    assert.ok(existsSync(API_REFERENCE), '应存在 references/github-api.md');

    const source = readFileSync(SKILL_FILE, 'utf8');
    const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
    assert.ok(match, 'SKILL.md 必须以 YAML frontmatter 开头');
    const frontmatter = parse(match[1]);

    assert.equal(frontmatter.name, 'acu-release');
    assert.equal(typeof frontmatter.description, 'string');
    assert.ok(frontmatter.description.includes('/acu-release'), 'description 应写明 /acu-release');
    assert.match(frontmatter.description, /[\u4e00-\u9fff]/u, 'description 应为中文');
    assert.equal(frontmatter['disable-model-invocation'], true);
  });

  it('覆盖一键发布的完整链路：检查、升版本、推送、PR 合并、tag、npm 核对', () => {
    const source = readFileSync(SKILL_FILE, 'utf8');
    for (const phrase of [
      'npm run ci',
      'npm version patch --no-git-tag-version',
      'git switch -c release/<新版本>',
      'git credential fill',
      'POST /pulls',
      'PUT /pulls/{n}/merge',
      'merge_commit_sha',
      'vX.Y.Z',
      'Publish to npm',
      'dist-tags.latest',
      'Staged Publishing',
      'references/github-api.md',
    ]) {
      assert.ok(source.includes(phrase), `acu-release 技能应覆盖「${phrase}」`);
    }
    assert.match(source, /不要 force push/i, '应写明不 force push');
    assert.match(source, /不要泄露 token/i, '应写明不泄露 token');
  });

  it('GitHub API 兜底参考包含凭据、推送分支、PR、合并与轮询的要点', () => {
    const source = readFileSync(API_REFERENCE, 'utf8');
    for (const phrase of [
      'api.github.com',
      'git credential fill',
      'Authorization: Bearer',
      'POST /git/refs',
      'POST /pulls',
      'PUT /pulls/{n}/merge',
      'POST /git/commits',
      'dist-tags.latest',
    ]) {
      assert.ok(source.includes(phrase), `github-api 参考应包含「${phrase}」`);
    }
  });

  it('docs/releasing.md 指向 /acu-release 这个仓库专用技能', () => {
    const releasing = readFileSync(join(REPOSITORY_ROOT, 'docs', 'releasing.md'), 'utf8');
    for (const phrase of ['/acu-release', '.agents/skills/acu-release/SKILL.md', '不随 npm 包发布']) {
      assert.ok(releasing.includes(phrase), `发布说明应说明「${phrase}」`);
    }
  });

  it('.agents 下的项目技能不会进入 npm 发布包', () => {
    const manifest = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8'));
    assert.deepEqual(manifest.files, ['dist', 'skills', 'README.md', 'LICENSE']);
  });
});
