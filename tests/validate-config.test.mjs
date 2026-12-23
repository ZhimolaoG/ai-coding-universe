import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createTempProject } from './support/temp-project.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证配置校验的示例项目。',
  'checks:',
  '  test: npm test',
  '  typecheck: npm run typecheck',
  '  lint: npm run lint',
  '  build: npm run build',
  'conventions:',
  '  - 所有文档使用中文',
  '  - 行为变更先写失败测试',
  '',
].join('\n');

const MINIMAL_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 只有必填字段也合法。',
  '',
].join('\n');

describe('acu validate：项目配置结构校验', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('缺少 acu/config.yaml：中文提示先运行 /acu-init，退出 1 且不写文件', () => {
    project.write('README.md', '# 保留\n');
    const before = project.snapshot();

    const result = project.run(['validate']);

    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    assert.match(result.stderr, /acu\/config\.yaml/);
    assert.match(result.stderr, /\/acu-init/);
    assert.deepEqual(project.snapshot(), before);
  });

  it('完整合法配置：中文通过提示、退出 0、标准错误为空且不修改文件', () => {
    project.write('acu/config.yaml', VALID_CONFIG);
    const before = project.snapshot();

    const result = project.run(['validate']);

    assert.equal(result.status, 0, `stderr：${result.stderr}`);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /[\u4e00-\u9fff]/u);
    assert.match(result.stdout, /校验通过/);
    assert.deepEqual(project.snapshot(), before);
  });

  it('checks 与 conventions 可省略的最简合法配置也通过', () => {
    project.write('acu/config.yaml', MINIMAL_CONFIG);

    const result = project.run(['validate']);

    assert.equal(result.status, 0, `stderr：${result.stderr}`);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /校验通过/);
  });

  it('非法 YAML：中文错误、标准错误含文件名与行号、退出 1，不输出英文异常原文', () => {
    project.write('acu/config.yaml', 'version: 1\nproject: [未闭合\n');
    const before = project.snapshot();

    const result = project.run(['validate']);

    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    assert.match(result.stderr, /acu\/config\.yaml/);
    assert.match(result.stderr, /YAML/);
    assert.match(result.stderr, /acu\/config\.yaml:\d+/, '应尽量给出行号');
    assert.doesNotMatch(result.stderr, /Flow sequence|unexpected end|Missing closing/u, '不应直接输出解析器英文异常');
    assert.deepEqual(project.snapshot(), before);
  });

  it('空文件或顶层不是映射：报告结构错误并退出 1', () => {
    for (const content of ['', '---\n', '- one\n- two\n', 'just a string\n']) {
      const temp = createTempProject();
      try {
        temp.write('acu/config.yaml', content);
        const result = temp.run(['validate']);
        assert.equal(result.status, 1, `内容 ${JSON.stringify(content)} 应失败`);
        assert.match(result.stderr, /[\u4e00-\u9fff]/u);
        assert.match(result.stderr, /acu\/config\.yaml/);
      } finally {
        temp.cleanup();
      }
    }
  });

  it('缺字段或值非法：逐项给出含字段路径的中文错误并退出 1', () => {
    const cases = [
      {
        name: '缺少 version',
        config: 'language: zh-CN\nproject:\n  name: demo\n  summary: 摘要\n',
        expects: [/version/, /缺少/],
      },
      {
        name: 'version 不是 1',
        config: VALID_CONFIG.replace('version: 1', 'version: 2'),
        expects: [/version/, /1/],
      },
      {
        name: 'version 是字符串',
        config: VALID_CONFIG.replace('version: 1', 'version: "1"'),
        expects: [/version/, /整数/],
      },
      {
        name: '缺少 language',
        config: VALID_CONFIG.replace('language: zh-CN\n', ''),
        expects: [/language/],
      },
      {
        name: 'language 为空白',
        config: VALID_CONFIG.replace('language: zh-CN', 'language: "   "'),
        expects: [/language/, /非空/],
      },
      {
        name: '缺少 project',
        config: 'version: 1\nlanguage: zh-CN\n',
        expects: [/project/],
      },
      {
        name: 'project 不是映射',
        config: 'version: 1\nlanguage: zh-CN\nproject: 文本\n',
        expects: [/project/],
      },
      {
        name: '缺少 project.name',
        config: 'version: 1\nlanguage: zh-CN\nproject:\n  summary: 摘要\n',
        expects: [/project\.name/],
      },
      {
        name: '缺少 project.summary',
        config: 'version: 1\nlanguage: zh-CN\nproject:\n  name: demo\n',
        expects: [/project\.summary/],
      },
      {
        name: 'project.summary 是空白字符串',
        config: 'version: 1\nlanguage: zh-CN\nproject:\n  name: demo\n  summary: "  "\n',
        expects: [/project\.summary/],
      },
      {
        name: 'checks 不是映射',
        config: 'version: 1\nlanguage: zh-CN\nproject:\n  name: demo\n  summary: 摘要\nchecks: npm test\n',
        expects: [/checks/],
      },
      {
        name: 'checks 是空值',
        config: 'version: 1\nlanguage: zh-CN\nproject:\n  name: demo\n  summary: 摘要\nchecks:\n',
        expects: [/checks/],
      },
      {
        name: 'checks.test 是空字符串',
        config: VALID_CONFIG.replace('  test: npm test', '  test: ""'),
        expects: [/checks\.test/, /非空/],
      },
      {
        name: 'checks.lint 不是字符串',
        config: VALID_CONFIG.replace('  lint: npm run lint', '  lint: 3'),
        expects: [/checks\.lint/],
      },
      {
        name: 'checks.build 是 null',
        config: VALID_CONFIG.replace('  build: npm run build', '  build: null'),
        expects: [/checks\.build/],
      },
      {
        name: 'conventions 不是数组',
        config: VALID_CONFIG.replace('conventions:\n  - 所有文档使用中文\n  - 行为变更先写失败测试', 'conventions: 中文'),
        expects: [/conventions/],
      },
      {
        name: 'conventions 是空值',
        config: VALID_CONFIG.replace('conventions:\n  - 所有文档使用中文\n  - 行为变更先写失败测试', 'conventions:\n'),
        expects: [/conventions/],
      },
      {
        name: 'conventions 的元素不是字符串',
        config: VALID_CONFIG.replace('  - 行为变更先写失败测试', '  - 42'),
        expects: [/conventions\[1\]/],
      },
    ];

    for (const testCase of cases) {
      const temp = createTempProject();
      try {
        temp.write('acu/config.yaml', testCase.config);
        const result = temp.run(['validate']);
        assert.equal(result.status, 1, `${testCase.name}：应退出 1，stdout：${result.stdout}`);
        assert.equal(result.stdout, '', `${testCase.name}：错误不写标准输出`);
        assert.match(result.stderr, /[\u4e00-\u9fff]/u, `${testCase.name}：错误应为中文`);
        assert.match(result.stderr, /acu\/config\.yaml/, `${testCase.name}：错误应指出文件`);
        for (const pattern of testCase.expects) {
          assert.match(result.stderr, pattern, `${testCase.name}：stderr 应匹配 ${pattern}`);
        }
      } finally {
        temp.cleanup();
      }
    }
  });

  it('一次报告全部问题（不因第一个错误而停止）并带字段与行号', () => {
    project.write(
      'acu/config.yaml',
      [
        'version: 2',
        'language: ""',
        'project:',
        '  name: ok',
        'checks:',
        '  test: ""',
        '  lint: 3',
        'conventions:',
        '  - 中文',
        '  - 3',
        '',
      ].join('\n'),
    );

    const result = project.run(['validate']);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /version/);
    assert.match(result.stderr, /acu\/config\.yaml:1/, 'version 的错误应带第 1 行行号');
    assert.match(result.stderr, /language/);
    assert.match(result.stderr, /project\.summary/);
    assert.match(result.stderr, /checks\.test/);
    assert.match(result.stderr, /checks\.lint/);
    assert.match(result.stderr, /conventions\[1\]/);
  });

  it('--json：stdout 只有一个合法 JSON 文档，结果字段含中文问题与稳定错误码', () => {
    project.write('acu/config.yaml', VALID_CONFIG);
    const ok = project.run(['validate', '--json']);
    assert.equal(ok.status, 0, `stderr：${ok.stderr}`);
    assert.equal(ok.stderr, '');
    const okJson = JSON.parse(ok.stdout);
    assert.equal(okJson.ok, true);
    assert.deepEqual(okJson.issues, []);

    project.write('acu/config.yaml', VALID_CONFIG.replace('version: 1', 'version: 2'));
    const bad = project.run(['validate', '--json']);
    assert.equal(bad.status, 1);
    assert.equal(bad.stderr, '', '--json 时错误只放在 JSON 中，不夹日志');
    const badJson = JSON.parse(bad.stdout);
    assert.equal(badJson.ok, false);
    assert.ok(Array.isArray(badJson.issues) && badJson.issues.length >= 1);
    const [issue] = badJson.issues;
    assert.equal(issue.file, 'acu/config.yaml');
    assert.equal(typeof issue.code, 'string');
    assert.equal(typeof issue.line, 'number');
    assert.match(issue.message, /[\u4e00-\u9fff]/u);
    assert.match(issue.message, /version/);
  });

  it('未知选项与多余位置参数属于用法错误：退出 2 且不写文件', () => {
    project.write('acu/config.yaml', VALID_CONFIG);
    const before = project.snapshot();

    for (const args of [['validate', '--frobnicate'], ['validate', 'extra']]) {
      const result = project.run(args);
      assert.equal(result.status, 2, `参数 ${args.join(' ')} 应为用法错误`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    }
    assert.deepEqual(project.snapshot(), before);
  });
});
