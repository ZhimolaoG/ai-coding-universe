# 把 ACU 的约定与领域文档收进 acu/ 自有目录

ACU 把项目配置、原则、领域文档（`acu/GLOSSARY.md`、`acu/adr/`）、约定层（`acu/agents/work-items.md`、`acu/agents/domain.md`）与工作流产物都放在 `acu/` 里；入口只通过 `AGENTS.md`（已有 `CLAUDE.md` 时也包括它）里带起止标记的 ACU 受管区块指向它，由 `/acu-init` 与 `acu init` 共同维护。我们不再沿用 `docs/agents/`、根 `GLOSSARY.md` 与 `docs/adr/` 这些 Matt Skills 的约定位置：它们由 `/setup-matt-pocock-skills` 与 `/grill-with-docs` 写入，共用会让两个技能互相改写对方的上下文。备选方案是继续镜像 `docs/agents/` 布局，或只用 `acu/agents/` 存放约定而仍共享根目录的领域文档。代价是同一仓库里两套工作流各有自己的术语表与 ADR，等 ACU 成熟、整个仓库改用 ACU 维护时再考虑迁移。
