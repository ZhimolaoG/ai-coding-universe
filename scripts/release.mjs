#!/usr/bin/env node
// 本仓库的一键发布执行器。只依赖 Node.js 与 git；GitHub 令牌从 GH_TOKEN 或 git credential fill 读取。
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const owner = 'ZhimolaoG';
const repo = 'ai-coding-universe';
const npmPackage = 'ai-coding-universe';
const apiBase = `https://api.github.com/repos/${owner}/${repo}`;
const registryUrl = `https://registry.npmjs.org/${npmPackage}`;
const versionFiles = [
  'README.md',
  'docs/releasing.md',
  'site/index.md',
  'site/guide/cli.md',
  'tests/check-pack.test.mjs',
  'tests/release-config.test.mjs',
];
const npmCli = [
  process.env.npm_execpath,
  join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
].find((candidate) => candidate?.endsWith('.js') && existsSync(candidate));
let phase = '初始化';

function log(message) {
  process.stdout.write(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${message}\n`);
}

function git(args, options = {}) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: options.binary ? 'buffer' : 'utf8',
    input: options.input,
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextPatch(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/u.exec(version);
  if (!match) throw new Error(`无法从 ${version} 推导下一个 patch 版本`);
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

function token() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  const raw = git(['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n' });
  const password = raw.split(/\r?\n/u).find((line) => line.startsWith('password='));
  if (!password) throw new Error('GitHub 凭据不可用：设置 GH_TOKEN 或运行 git credential fill');
  return password.slice('password='.length);
}

let requestHeaders;

function headers() {
  requestHeaders ??= {
    Authorization: `Bearer ${token()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'acu-release-fast',
    'Content-Type': 'application/json',
  };
  return requestHeaders;
}

async function api(path, method = 'GET', body, allowNotFound = false) {
  let last;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const response = await fetch(`${apiBase}${path}`, {
        method,
        headers: headers(),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let data = text;
      try { data = JSON.parse(text); } catch { /* 保留原始响应 */ }
      if (response.ok) return data;
      if (allowNotFound && response.status === 404) return null;
      last = new Error(`GitHub API ${method} ${path} 失败（${response.status}）：${String(text).slice(0, 300)}`);
      if (response.status !== 429 && response.status < 500) throw last;
    } catch (error) {
      if (error === last && last) throw error;
      last = error;
    }
    await sleep(1200 * (attempt + 1));
  }
  throw last;
}

async function registry() {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(`${registryUrl}?cache=${Date.now()}`, {
        headers: { 'cache-control': 'no-cache' },
      });
      if (!response.ok) throw new Error(`registry ${response.status}`);
      return await response.json();
    } catch (error) {
      if (attempt === 3) throw error;
      await sleep(1000);
    }
  }
  throw new Error('无法读取 npm registry');
}

function updateVersionReferences(oldVersion, newVersion) {
  const changed = [];
  for (const relative of versionFiles) {
    const file = join(root, relative);
    let before;
    try { before = readFileSync(file, 'utf8'); } catch { continue; }
    const after = before.replaceAll(oldVersion, newVersion);
    if (after !== before) {
      writeFileSync(file, after, 'utf8');
      changed.push(relative);
    }
  }
  return changed;
}

async function run(label, command, args, env = process.env) {
  return await new Promise((resolve, reject) => {
    log(`${label}：${command} ${args.join(' ')}`);
    const started = Date.now();
    const child = spawn(command, args, {
      cwd: root,
      env,
      stdio: 'inherit',
      windowsHide: true,
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) {
        log(`${label}通过（${((Date.now() - started) / 1000).toFixed(1)}s）`);
        resolve();
      } else {
        reject(new Error(`${label}失败（exit=${String(code)}, signal=${String(signal)}）`));
      }
    });
  });
}

async function findRemoteBase(head) {
  for (const sha of git(['rev-list', head]).trim().split(/\r?\n/u)) {
    if (await api(`/git/commits/${sha}`, 'GET', undefined, true)) return sha;
  }
  throw new Error('找不到任何已在 GitHub 上的本地提交；无法计算远端基准');
}

async function uploadBlobs(changes) {
  const needed = new Map();
  for (const change of changes) {
    if (change.blobId) needed.set(change.blobId, change);
  }
  const queue = [...needed.values()];
  const results = new Map();
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      const change = queue[index];
      if (!change) return;
      const content = git(['show', `${change.commit}:${change.path}`], { binary: true });
      const blob = await api('/git/blobs', 'POST', { content: content.toString('base64'), encoding: 'base64' });
      results.set(change.blobId, blob.sha);
      if (results.size % 25 === 0 || results.size === queue.length) {
        log(`已上传输入对象 ${results.size}/${queue.length}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, queue.length) }, () => worker()));
  return results;
}

function readCommit(sha) {
  const raw = git(['cat-file', 'commit', sha]);
  const splitAt = raw.indexOf('\n\n');
  if (splitAt < 0) throw new Error(`无法解析提交 ${sha}`);
  const fields = git(['log', '-1', '--format=%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI', sha])
    .replace(/\r?\n$/u, '').split('\0');
  return {
    message: raw.slice(splitAt + 2),
    author: { name: fields[0], email: fields[1], date: fields[2] },
    committer: { name: fields[3], email: fields[4], date: fields[5] },
  };
}

async function pushViaApi(base, head, expectedMain) {
  const remoteMain = (await api('/git/ref/heads/main')).object.sha;
  if (remoteMain !== expectedMain) {
    throw new Error('远端 main 在发布准备期间出现了新内容；停止并先同步 main');
  }
  const baseCommit = await api(`/git/commits/${base}`);
  const commits = git(['rev-list', '--reverse', '--topo-order', `${base}..${head}`])
    .trim().split(/\r?\n/u).filter(Boolean);
  const changes = [];
  for (const commit of commits) {
    const parents = git(['rev-list', '--parents', '-n', '1', commit]).trim().split(/\s+/u).slice(1);
    const firstParent = parents[0];
    if (!firstParent) throw new Error(`意外遇到根提交 ${commit}`);
    for (const path of git(['diff', '--name-only', '-z', '--no-renames', firstParent, commit]).split('\0').filter(Boolean)) {
      const listing = git(['ls-tree', '-z', commit, '--', path]).split('\0')[0];
      if (!listing) {
        const parentListing = git(['ls-tree', '-z', firstParent, '--', path]).split('\0')[0];
        const mode = parentListing ? parentListing.split(/\s+/u)[0] : '100644';
        changes.push({ commit, path, mode, blobId: null });
      } else {
        const [mode, type] = listing.slice(0, listing.indexOf('\t')).split(/\s+/u);
        if (type !== 'blob') throw new Error(`不支持树条目类型 ${type}：${path}`);
        changes.push({ commit, path, mode, blobId: git(['rev-parse', `${commit}:${path}`]).trim() });
      }
    }
  }
  log(`将 ${commits.length} 个本地提交写入远端（${changes.length} 个文件变更）`);
  const blobs = await uploadBlobs(changes);
  const baseTree = baseCommit.tree.sha;
  let parentTree = baseTree;
  const created = new Map();
  for (const commit of commits) {
    const parents = git(['rev-list', '--parents', '-n', '1', commit]).trim().split(/\s+/u).slice(1);
    const firstParent = parents[0];
    const parentInfo = firstParent === base ? { tree: baseTree } : created.get(firstParent);
    if (!parentInfo) throw new Error(`缺少父提交映射：${firstParent}`);
    parentTree = parentInfo.tree;
    const entries = changes.filter((change) => change.commit === commit).map((change) => ({
      path: change.path,
      mode: change.mode,
      type: 'blob',
      sha: change.blobId === null ? null : blobs.get(change.blobId),
    }));
    const treeSha = entries.length === 0 ? parentTree : (await api('/git/trees', 'POST', { base_tree: parentTree, tree: entries })).sha;
    const meta = readCommit(commit);
    const remoteParents = parents.map((parent) => {
      if (parent === base) return base;
      const remote = created.get(parent)?.remote;
      if (!remote) throw new Error(`缺少父提交远端映射：${parent}`);
      return remote;
    });
    const result = await api('/git/commits', 'POST', { ...meta, tree: treeSha, parents: remoteParents });
    if (result.sha !== commit) throw new Error(`GitHub 重放提交后 SHA 不一致：${commit} != ${result.sha}`);
    created.set(commit, { remote: result.sha, tree: result.tree.sha });
    log(`已写入提交 ${commit.slice(0, 7)}（${commits.indexOf(commit) + 1}/${commits.length}）`);
  }
  const finalSha = created.get(head)?.remote;
  if (!finalSha) throw new Error('未创建最终提交');
  const branch = `release/${target}`;
  await api('/git/refs', 'POST', { ref: `refs/heads/${branch}`, sha: finalSha });
  const remoteRef = await api(`/git/ref/heads/${branch}`);
  if (remoteRef.object.sha !== head) throw new Error(`远端分支 ${remoteRef.object.sha} 与本地 HEAD ${head} 不一致`);
  return branch;
}

function preparePrBody(oldVersion, target, commits) {
  return [
    '## Summary',
    '',
    `发布 v${target}（上一版本 v${oldVersion}）。`,
    '',
    ...commits.map((line) => `- ${line}`),
    '',
    '## Evidence',
    '',
    `Before: npm latest 为 ${oldVersion}。`,
    '',
    'After: 本地并行预检（构建、技能契约、类型检查、lint、完整测试、文档构建、链接与打包检查）全部通过；远端 CI 将在本 PR 上执行完整矩阵。',
    '',
    '## Merge Danger',
    '',
    '- **Door:** 使用 merge commit 合并；不要 squash 或 rebase。',
    '- **Blast Radius:** 发布版本、当前版本文档与测试；功能变更以提交列表为准。',
    '',
  ].join('\n');
}

async function waitForChecks(head) {
  log('等待 PR CI 检查');
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const data = await api(`/commits/${head}/check-runs?per_page=100`);
    const runs = data.check_runs ?? [];
    const done = runs.filter((run) => run.status === 'completed');
    const bad = done.filter((run) => !['success', 'neutral', 'skipped'].includes(run.conclusion));
    if (bad.length > 0) {
      throw new Error(`PR 检查失败：${bad.map((run) => `${run.name} ${run.html_url}`).join('；')}`);
    }
    log(`PR 检查 ${done.length}/${runs.length}`);
    if (runs.length > 0 && done.length === runs.length) return;
    await sleep(15_000);
  }
  throw new Error('等待 PR 检查超时');
}

async function waitForPublish(tag) {
  log(`等待 ${tag} 触发的 Publish to npm`);
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const data = await api('/actions/runs?per_page=30');
    const run = (data.workflow_runs ?? []).find((item) => item.head_branch === tag && item.event === 'push');
    if (run?.status === 'completed') {
      if (run.conclusion !== 'success') throw new Error(`Publish to npm 失败：${run.html_url}`);
      log(`Publish to npm 成功：${run.html_url}`);
      return run;
    }
    await sleep(15_000);
  }
  throw new Error('等待 Publish to npm 超时');
}

async function waitForRegistry(target) {
  log('等待 npm registry 的 latest 更新');
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const data = await registry();
    if (data['dist-tags']?.latest === target) return;
    await sleep(15_000);
  }
  throw new Error(`Publish 工作流已成功但 npm latest 仍未到 ${target}；可能是 Staged Publishing，需要到 npmjs.com → Staged Packages 用 2FA Approve。`);
}

let target;
let oldVersion;
try {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stdout.write('用法：GH_TOKEN=<token> node scripts/release.mjs [--version X.Y.Z] [--title "标题"]\n');
    process.exit(0);
  }
  const versionArg = process.argv.indexOf('--version');
  target = versionArg >= 0 ? process.argv[versionArg + 1] : undefined;
  const titleArg = process.argv.indexOf('--title');
  const titleOverride = titleArg >= 0 ? process.argv[titleArg + 1] : undefined;

  phase = '检查本地状态';
  if (git(['status', '--porcelain']).trim()) throw new Error('工作区有未提交改动；先提交再发布');
  const head = git(['rev-parse', 'HEAD']).trim();
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  oldVersion = manifest.version;
  target = target || nextPatch(oldVersion);
  if (!/^\d+\.\d+\.\d+$/u.test(target)) throw new Error(`目标版本格式不合法：${target}`);
  const npmInfo = await registry();
  if (npmInfo.versions?.[target]) throw new Error(`npm 已存在版本 ${target}，不重复发布`);

  phase = '计算远端基准';
  const baseBefore = await findRemoteBase(head);
  if (baseBefore === head) throw new Error('当前 HEAD 已在 GitHub 上且没有新提交；没有可发布的内容');
  const remoteMain = (await api('/git/ref/heads/main')).object.sha;
  const baseInfo = await api(`/git/commits/${baseBefore}`);
  const mainInfo = await api(`/git/commits/${remoteMain}`);
  let includesMain = false;
  let hasMainObject = false;
  try {
    git(['cat-file', '-e', `${remoteMain}^{commit}`]);
    hasMainObject = true;
  } catch { /* 本地没有远端 merge 提交对象 */ }
  if (hasMainObject) {
    try {
      git(['merge-base', '--is-ancestor', remoteMain, head]);
      includesMain = true;
    } catch { /* 远端 main 不在当前分支历史中 */ }
  } else {
    // 本地还没有 merge 提交时，如果它与已知远端基准的树相同，内容上已经包含。
    includesMain = mainInfo.tree.sha === baseInfo.tree.sha;
  }
  if (!includesMain) {
    throw new Error('当前分支不包含远端 main 的最新内容；先同步 main 再发布');
  }
  log(`准备发布 v${target}（npm latest=${npmInfo['dist-tags']?.latest ?? '未知'}）`);

  phase = '创建发布分支与升版本';
  const branch = `release/${target}`;
  if (await api(`/git/ref/heads/${branch}`, 'GET', undefined, true)) throw new Error(`远端分支 ${branch} 已存在`);
  git(['switch', '-c', branch]);
  if (!npmCli) throw new Error('无法定位 npm CLI，不能升版本或运行预检');
  await run('版本号更新', process.execPath, [npmCli, 'version', target, '--no-git-tag-version']);
  const changed = updateVersionReferences(oldVersion, target);
  log(`已同步当前版本引用：${changed.join('、')}`);

  phase = '本地并行预检';
  await run('并行预检', process.execPath, [npmCli, 'run', 'ci:parallel']);
  phase = '提交版本改动';
  git(['add', 'package.json', 'package-lock.json', ...changed]);
  git(['commit', '-m', `chore: 将版本升到 ${target} 并同步文档与测试`]);
  const releaseHead = git(['rev-parse', 'HEAD']).trim();

  phase = '推送发布分支';
  const base = await findRemoteBase(releaseHead);
  const pushedBranch = await pushViaApi(base, releaseHead, remoteMain);
  if (pushedBranch !== branch) throw new Error('内部发布分支名不一致');

  phase = '创建 PR';
  const remoteCommits = git(['log', '--format=%s', `${base}..${releaseHead}`]).trim().split(/\r?\n/u);
  const prBody = preparePrBody(oldVersion, target, remoteCommits);
  const pr = await api('/pulls', 'POST', {
    title: titleOverride || `chore: 发布 v${target}`,
    head: branch,
    base: 'main',
    body: prBody,
  });
  log(`PR #${pr.number}：${pr.html_url}`);

  phase = '等待 CI 并合并';
  await waitForChecks(releaseHead);
  let mergeable = await api(`/pulls/${pr.number}`);
  for (let attempt = 0; attempt < 20 && mergeable.mergeable === null; attempt += 1) {
    await sleep(3000);
    mergeable = await api(`/pulls/${pr.number}`);
  }
  if (mergeable.mergeable !== true) throw new Error(`PR 无法合并：${pr.html_url}`);
  const merged = await api(`/pulls/${pr.number}/merge`, 'PUT', {
    merge_method: 'merge',
    commit_title: `Merge pull request #${pr.number} from ${owner}/${branch}`,
    commit_message: `release: v${target}`,
  });
  if (!merged.merged) throw new Error(`PR 合并未成功：${pr.html_url}`);
  const mergeSha = merged.sha;
  log(`PR 已合并：${mergeSha}`);

  phase = '创建 tag';
  const tag = `v${target}`;
  if (await api(`/git/ref/tags/${tag}`, 'GET', undefined, true)) throw new Error(`tag ${tag} 已存在`);
  await api('/git/refs', 'POST', { ref: `refs/tags/${tag}`, sha: mergeSha });

  phase = '等待 npm 发布';
  await waitForPublish(tag);
  phase = '核对 npm latest';
  await waitForRegistry(target);

  process.stdout.write([
    '\n发布完成。',
    `版本：${target}`,
    `PR：${pr.html_url}`,
    `main：${mergeSha}`,
    `tag：${tag}`,
    `npm latest：${target}`,
    '',
  ].join('\n'));
} catch (error) {
  process.stderr.write(`\n发布在“${phase}”失败：${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
