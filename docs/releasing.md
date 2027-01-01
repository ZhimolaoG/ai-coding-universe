# 发布与部署

本文说明如何把 ACU 发布到 npm、把文档站部署到 GitHub Pages，以及发布前必须通过的检查。它写给仓库维护者，不随 npm 包发布。

> 当前状态：文档站已部署到 GitHub Pages（<https://zhimolaog.github.io/ai-coding-universe/>），CI 已在 GitHub Actions 通过，`ai-coding-universe@0.1.3` 已发布到 npm（<https://www.npmjs.com/package/ai-coding-universe>）。

## 发布前检查

在仓库根目录用 Node.js 20 或更新的版本运行：

```bash
npm ci
npm run ci
```

`npm run ci` 按 CI 的顺序串行执行，任一步失败都会以非零退出码中止：

1. `npm run check:skills`：技能 frontmatter、格式与契约测试；
2. `npm run typecheck`：TypeScript 类型检查；
3. `npm run lint`：ESLint；
4. `npm test`：全部测试（先构建 CLI）；
5. `npm run build`：构建 `dist/cli.js`；
6. `npm run docs:build`：构建 VitePress 文档站到 `site/.vitepress/dist`；
7. `npm run check:docs-links`：离线检查站内链接与导航；
8. `npm run check:pack`：运行 `npm pack --dry-run --json` 并校验 tarball 文件清单（见下）。

`.github/workflows/ci.yml` 在 push 与 pull request 时，用 Ubuntu 与 Windows、Node.js 20 与 24 的矩阵执行同样的检查。`pages.yml` 与 `publish-npm.yml` 都会先通过可复用工作流调用 `ci.yml`（`verify` job），CI 任一失败都不会进入部署或发布步骤。

## 本仓库的一键发布：`/acu-release`

本仓库维护者在 Agent 中显式输入 `/acu-release`，即可使用仓库专用的 `acu-release` 技能（`.agents/skills/acu-release/SKILL.md`，不随 npm 包发布）。默认执行器 `node scripts/release.mjs [--version X.Y.Z]` 会串起整条发布链：只跑一次 `npm run ci:parallel`（一次构建、独立检查并行）→ 升版本并同步当前版本文案 → 提交并用 GitHub Git Data API 并发上传本地提交 → 创建 PR → 等 CI 通过后 merge → 打 tag → 等 `Publish to npm` 成功 → 核对 npm `latest`。

CI 的普通 push 触发只覆盖 `main`，发布分支在创建 PR 后跑一轮矩阵，避免分支 push 与 PR 各跑一遍；标签由发布工作流调用可复用的 verify。执行器直接用 API 回放本地提交，不再等待可能失败的 git push。任何一步失败都会停下并报告阶段与原始错误；若 npm 采用 Staged Publishing，仍需维护者在 npmjs.com 完成 2FA 审批。手动兜底步骤与 GitHub API 细节见技能和其参考文件。

## npm 打包校验

```bash
npm pack --dry-run --json      # 只列出将进入 tarball 的文件
npm pack                       # 生成 ai-coding-universe-0.1.3.tgz
npm run check:pack             # 自动检查文件清单，失败时非零退出
```

`prepack` 会先运行 `npm run build`。发布包由 `package.json` 的 `files` 白名单决定，只包含：

- `dist/`（CLI 构建产物，入口 `dist/cli.js` 对应 `acu` 可执行文件）；
- 当前源码的十二个 `acu-*` 技能的 `SKILL.md` 与全部 `references/`；
- `README.md`、`LICENSE`（npm 始终会收录，`files` 中也显式声明）。

`tests/`、`.scratch/`、`site/`（含构建成品）、`scripts/`、`src/`、`docs/` 与仓库自己的 `acu/` 都不进入发布包。`dependencies` 必须保持为空；`devDependencies` 只在开发与 CI 中安装，不会成为使用者的运行时依赖。

干净临时项目的验收测试位于 `tests/pack-install-acceptance.test.mjs`，`npm test` 会自动运行：它在临时目录执行 `npm pack`，把 tarball 安装到一个全新的临时项目（离线、无运行时依赖），再用安装后的 `acu --version`、`acu --help` 与 `acu init --agent dsh --yes` 检查技能、受管区块与示例项目的 `validate` / `status`。

手动复现验收：

```bash
npm pack
mkdir acu-smoke && cd acu-smoke
npm init -y
npm install ../ai-coding-universe-0.1.3.tgz
npx acu --version
npx ai-coding-universe init --agent dsh --yes
npx acu validate
npx acu status
```

## 发布到 npm

发布需要维护者的 npm 账号对该包有发布权限，以及一个 Granular Access Token（Packages and scopes 选 Read and write，并启用 Bypass two-factor authentication）。**不要把 token 写进仓库或提交到 Git。**

在 GitHub 仓库的 Settings → Secrets and variables → Actions 中添加名为 `NPM_TOKEN` 的 repository secret。

1. 确认 `package.json` 的 `version`（当前 `0.1.3`）已经更新，并提交、推送对应改动。
2. 打与版本一致的标签，例如 `git tag v0.1.3 && git push origin v0.1.3`，触发 `.github/workflows/publish-npm.yml`；或在 GitHub Actions 页面选择 `Publish to npm` 并点击 Run workflow（`workflow_dispatch`）。
3. `verify` job 先运行与 CI 相同的全部检查；通过后 `publish` job 执行 `npm publish --access public`，并以 `NODE_AUTH_TOKEN` 读取 `NPM_TOKEN`。标签触发时还会校验标签 `v<version>` 与 `package.json` 版本一致。
4. 发布后可用 `npm view ai-coding-universe version` 与 `npx ai-coding-universe@0.1.3 --version` 核对。

> npm 采用暂存发布（Staged Publishing）时，`npm publish` 成功只表示版本已进入暂存区。维护者还要在 npmjs.com 的 **Staged Packages** 页面用 2FA 点击 **Approve**，版本才会成为 `latest`。`0.1.0` 已按此流程完成审批上线；后续发版后请再次用 `npm view ai-coding-universe version` 确认 `latest`。

也可以由维护者在本机手动发布：先登录 `npm login`，运行 `npm run ci`，再执行 `npm publish --access public`。不要在没有通过全部检查时发布。

npm 版本发布后不可覆盖：如需回滚，优先用 `npm deprecate` 标注问题版本并发布新的修订版本；不要尝试重新使用同一个版本号。

## 部署文档站到 GitHub Pages

1. 在 GitHub 仓库的 Settings → Pages → Build and deployment 中，把 Source 选为 **GitHub Actions**（本仓库已完成）。
2. `.github/workflows/pages.yml` 在推送到 `main` 或手动触发（`workflow_dispatch`）时运行：先通过 `ci.yml`，再用 `DOCS_BASE=/ai-coding-universe/` 执行 `npm run docs:build`，随后依次使用 `actions/configure-pages`、`actions/upload-pages-artifact`（上传 `site/.vitepress/dist`）与 `actions/deploy-pages`。
3. 部署成功后，`deploy` job 的 `github-pages` 环境会给出页面地址。本仓库的实际文档站地址是 <https://zhimolaog.github.io/ai-coding-universe/>。
4. 仓库改名时，同步修改 `site/.vitepress/config.mjs` 的默认 `base`、`pages.yml` 中的 `DOCS_BASE` 以及 README 的文档站链接。

README 的「文档站」一节已指向实际的 GitHub Pages URL。后续每次部署成功后，确认首页与十二个命令参考页可以打开；若仓库改名，按上一条同步更新链接。

## 上线清单

- [ ] `npm run ci` 在本地通过；
- [ ] `npm test` 中的打包安装验收与端到端验收通过；
- [ ] `.github/workflows/ci.yml` 在 Ubuntu 与 Windows 的 Node.js 20 / 24 上通过；
- [ ] 已按需更新版本号与 `CHANGELOG`（若引入）；
- [ ] GitHub Pages 的 Source 已设为 GitHub Actions，部署成功后再更新 README 链接；
- [ ] npm 的 `NPM_TOKEN` 仅保存在 GitHub Secrets 中，发布 workflow 全部检查通过后才执行发布；
- [ ] 发布后在真实的 npm 与 Pages 地址上复核 `npx ai-coding-universe init --agent dsh --yes` 与文档链接。

## 当前状态

- 文档站已通过 GitHub Actions 部署到 GitHub Pages：<https://zhimolaog.github.io/ai-coding-universe/>；
- GitHub Actions CI 已在 `main` 上成功运行（Ubuntu 与 Windows、Node.js 20 / 24）；
- `ai-coding-universe@0.1.3` 已发布到 npm：<https://www.npmjs.com/package/ai-coding-universe>；后续新版本仍需通过 `Publish to npm` 工作流并完成可能出现的 Staged Packages 2FA 审批。
