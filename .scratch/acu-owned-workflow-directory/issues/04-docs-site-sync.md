# 04: README 与文档站同步 acu/ 新布局

**What to build:** README、快速开始、工作流总览、产物格式、安装指南、`/acu-init` 参考页与命令总览都说明新的 `acu/` 自有目录、`/acu-init` 的全部产物与边界：ACU 自带领域文档与约定，入口只在 ACU 受管区块，不写其它工作流的 `docs/agents/`、根 `GLOSSARY.md`、`docs/adr/` 或 `## Agent skills` 区块，也没有 triage 标签表。

**Blocked by:** 01、02、03

**Status:** resolved
**Resolved in:** integration/acu-owned-workflow-directory @ fdfeb61

- [x] README 与文档站页面把 `acu/agents/work-items.md`、`acu/agents/domain.md`、`acu/GLOSSARY.md`、`acu/adr/`、`/acu-init` 的目录骨架与 ACU 受管区块说清楚。
- [x] 文档不再把 `docs/agents/`、`triage-labels.md`、`## Agent skills` 当作 ACU 的产物（只作为其它工作流的边界提及）。
- [x] 安装指南说明只做用户级安装（`--global`）时，项目骨架与受管区块会由 `/acu-init` 补齐。
- [x] `docs:build`、`check:docs-links` 与文档契约测试通过。
