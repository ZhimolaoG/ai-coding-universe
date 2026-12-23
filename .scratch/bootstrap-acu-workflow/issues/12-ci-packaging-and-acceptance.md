# 12: CI、npm 打包与跨平台验收

**What to build:** 把 ACU 0.1.0 收尾成可发布状态：GitHub Actions 在 Ubuntu 与 Windows 上跑完技能校验、类型检查、测试、构建与文档站构建；npm 打包只含必要产物；文档站可部署到 GitHub Pages；全部验收场景与十条入口技能完成端到端验收。

**Blocked by:** 11 — 中文文档站与完整示例

**Status:** resolved
**Resolved in:** integration/acu-bootstrap @ a2ca2df（含 code review 修复）

- [x] GitHub Actions CI 在 push 与 pull request 时运行，覆盖 Ubuntu 与 Windows、Node.js 20 及以上，包含技能格式校验、类型检查、全部测试、CLI 构建与文档站构建；任一失败阻断发布。
- [x] npm 包 `ai-coding-universe` 的打包产物包含十个 `acu-*` 技能的 `SKILL.md` 与所需参考文件、CLI 构建产物、README 与 LICENSE，不包含测试临时文件或仓库自身的 `.scratch` 变更产物。
- [x] 打包后的 npm tarball 可在干净临时项目中安装并运行 `npx ai-coding-universe init`；包无第三方运行时依赖。
- [x] GitHub Pages 部署工作流可构建并发布文档站；README 中的文档站链接只在真实部署成功后指向有效 URL。
- [x] 十个入口技能的契约测试全部通过，README 与文档站列出全部入口。
- [x] 对已确认规范中的关键路径做端到端验收：安装 → `/acu-init` → `/acu-discuss` → `/acu-spec` → `/acu-tasks` → `/acu-implement` → `/acu-review` → `/acu-commit` → `/acu-push`，以及 `/acu-prototype` 与 `/acu-help`。
- [x] 用小型验证项目走通至少一个中等变更的完整流程，检查退出码、中文输出、归档合并、本地提交、推送与回滚路径；遗留阻塞问题清零后才可宣告 v1 可发布。
