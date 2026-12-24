# 03: /acu-init 自包含初始化

**What to build:** 在只装了 ACU 技能、还没运行过项目级 `acu init` 的仓库里，运行 `/acu-init` 就能得到完整的 ACU 项目上下文：`acu/config.yaml`、`acu/constitution.md`、`acu/agents/work-items.md`、`acu/agents/domain.md`、`acu/specs/`、`acu/changes/`、`acu/archive/` 骨架（`.gitkeep`），以及 `AGENTS.md`（已有 `CLAUDE.md` 时也包括它）里的 ACU 受管区块。不写 `docs/agents/`、`## Agent skills` 区块或 triage 标签表，不创建 `acu/GLOSSARY.md` 与 `acu/adr/`。

**Blocked by:** 01、02

**Status:** resolved
**Resolved in:** integration/acu-owned-workflow-directory @ fdfeb61

- [x] 首次初始化生成 `acu/config.yaml`、`acu/constitution.md`、`acu/agents/work-items.md`、`acu/agents/domain.md`，并确保 `acu/specs/`、`acu/changes/`、`acu/archive/` 存在；空目录写入 `.gitkeep`。
- [x] 写入 ACU 受管区块：`AGENTS.md` 总写，已有 `CLAUDE.md` 时也写；两者都不存在时创建 `AGENTS.md`。没有受管标记时追加，已有同一对标记时只原位刷新标记之间的内容，不重复追加；标记外正文逐字节不变；标记缺失一半、重复或顺序颠倒时停下请用户修复。
- [x] 不写 `docs/agents/`，不写 `## Agent skills` 区块，不生成 `triage-labels.md` 或任何 triage 标签表；不创建 `acu/GLOSSARY.md`、`acu/adr/`，不生成业务源码、依赖、构建脚本或业务脚手架。
- [x] 已有 `acu/config.yaml`、`acu/constitution.md` 或 `acu/agents/` 时进入更新模式：先展示现状、候选或差异，只改用户确认的字段与章节；写入前展示全部候选与路径并等待确认。
- [x] `acu-init` 的参考模板齐全（config、constitution、work-items、domain、entry-block），旧的 issue-tracker 与 agent-skills-block 模板已删除；技能契约测试通过。
- [x] 首次初始化完成后运行 `acu validate`（不可用时回退 `npx --yes ai-coding-universe validate`）并如实报告结果；未配置的检查不得伪造通过。
