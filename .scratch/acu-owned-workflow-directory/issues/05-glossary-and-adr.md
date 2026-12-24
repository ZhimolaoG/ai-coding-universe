# 05: 记录工作项约定术语与目录取舍的 ADR

**What to build:** 仓库的 `GLOSSARY.md` 增加「工作项约定（Work-item conventions）」词条；`docs/adr/` 新增一份 ADR，记录“ACU 的约定与领域文档收进 `acu/` 自有目录、不镜像 `docs/agents/`、不沿用 issue-tracker 命名”的取舍，以及放弃与 Matt Skills 同构兼容的代价。

**Blocked by:** None (can start immediately)

**Status:** resolved
**Resolved in:** integration/acu-owned-workflow-directory @ fdfeb61

- [x] `GLOSSARY.md` 的「工作项约定」词条说明它是给 Agent 的工作项是什么、状态怎么读、怎么推进的约定，ACU 的工作项就是**变更**，并列出要避免的 issue tracker 说法。
- [x] `docs/adr/` 的 ADR 记录了决定、被放弃的备选方案（继续镜像 `docs/agents/`，或只把约定收进 `acu/` 而仍共享根目录领域文档），以及“两套工作流各有自己的术语表与 ADR”的代价。
- [x] 术语表保持纯术语，不含实现细节；ADR 简短并符合现有 ADR 格式。
