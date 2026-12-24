# 02: CLI 受管区块更新到 acu/ 布局

**What to build:** 项目级 `acu init` 与 `acu update` 写出的 ACU 受管区块（`<!-- acu-workflow:start -->` … `<!-- acu-workflow:end -->`）使用新的 `acu/` 路径，并多一行指向 `acu/agents/work-items.md` 与 `acu/agents/domain.md`；其余写入语义不变。

**Blocked by:** None (can start immediately)

**Status:** resolved
**Resolved in:** integration/acu-owned-workflow-directory @ fdfeb61

- [x] `acu init` 写出的受管区块提到 `acu/GLOSSARY.md`、`acu/adr/`，并指向 `acu/agents/work-items.md` 与 `acu/agents/domain.md`。
- [x] `acu update` 原位刷新同一个受管区块，幂等；标记外正文不变；不产生第二个区块。
- [x] 项目级安装的目录骨架、选择 `claude-code` 或已有 `CLAUDE.md` 时也写 `CLAUDE.md`、`--global` 不写项目文件等原有行为不变。
- [x] CLI 测试通过。
