# ACU 自有目录与 /acu-init 自包含初始化

Status: ready-for-agent

## Problem Statement

在真实的 Agent 平台里（例如在 DSH 聊天框中直接输入 `/acu-init`），用户往往早已把 ACU 技能装在用户级目录，然后在一个新仓库里用 `/acu-init` 开始项目。项目级的 `acu init` 通常没有跑过：结果只有 `acu/config.yaml` 与 `acu/constitution.md`，既没有 `acu/specs/`、`acu/changes/`、`acu/archive/` 骨架，仓库根目录也没有任何入口能让不熟悉 ACU 的 Agent 找到 ACU 的约定。

同时，如果为了对齐 `/setup-matt-pocock-skills` 而把约定写进 `docs/agents/`、把领域文档继续留在根目录的 `GLOSSARY.md` 与 `docs/adr/`，ACU 就会和 Matt Skills 抢同一批文件：`/grill-with-docs` 会改写这些领域文档，`/acu-discuss` 等 ACU 技能又会读它们，两个工作流会互相改写对方的上下文。ACU 0.1 也不对接外部 issue tracker、没有 triage 阶段，`issue-tracker.md` 与 `triage-labels.md` 这套词汇对 ACU 并不成立。

因此需要一个真正自包含的 ACU 目录，以及一个不依赖项目级 CLI 预装的 `/acu-init` 初始化过程。

## Solution

把 ACU 的全部状态与约定收进 `acu/`：项目配置与原则、领域文档（`acu/GLOSSARY.md`、`acu/adr/`）、约定层（`acu/agents/work-items.md`、`acu/agents/domain.md`）、主规格、变更与归档都在里面。

`/acu-init` 成为自包含的项目初始化入口：生成或更新配置、原则与约定文档，确保 `acu/specs/`、`acu/changes/`、`acu/archive/` 骨架存在，并把带起止标记的 ACU 受管区块写入 `AGENTS.md`（已有 `CLAUDE.md` 时也写入同一区块）。用户只装了技能、还没跑过项目级 `acu init`，也可以只用 `/acu-init` 开始。

所有 ACU 技能只引用 `acu/` 内的领域文档与约定；仓库根目录的 `GLOSSARY.md`、`docs/adr/`、`docs/agents/` 以及 `## Agent skills` 区块属于其它工作流，ACU 不读也不写。`acu init` / `acu update` 仍然可用，并写入同一个受管区块与同一份骨架。

## User Stories

1. 作为一名在 DSH 等平台直接输入 `/acu-init` 的开发者，我想要它不依赖项目级 `acu init` 就能完成项目上下文初始化，以便我只用一步就开始项目。
2. 作为一名新用户，我想要 `/acu-init` 生成 `acu/config.yaml` 与 `acu/constitution.md`，以便后续技能有项目配置、检查命令与项目原则。
3. 作为一名新用户，我想要 `/acu-init` 生成 `acu/agents/work-items.md` 与 `acu/agents/domain.md`，以便后续 Agent 能找到工作项约定与领域文档读取规则。
4. 作为一名新用户，我想要 `/acu-init` 确保 `acu/specs/`、`acu/changes/`、`acu/archive/` 存在，并在空目录写入 `.gitkeep`，以便后续技能可以直接使用这些目录。
5. 作为一名用 `AGENTS.md` 的开发者，我想要 `/acu-init` 把 ACU 受管区块写入 `AGENTS.md`，以便任何 Agent 都能从根目录找到 ACU 的入口。
6. 作为一名 Claude Code 用户，我想要仓库已有 `CLAUDE.md` 时 `/acu-init` 也写入同一区块，以便 Claude Code 也能读到。
7. 作为一名两种入口文件都没有的新用户，我想要 `/acu-init` 直接创建 `AGENTS.md`，不必回答“建哪个文件”，以便初始化一步完成。
8. 作为一名会重复运行 `/acu-init` 的用户，我想要它已有同一对受管标记时只原位刷新标记之间的内容，不重复追加，以便多次运行结果一致。
9. 作为一名在 `AGENTS.md` 里有自己说明的开发者，我想要 `/acu-init` 不动标记外的正文，以便我的说明不被覆盖。
10. 作为一名用户，我想要受管标记缺失一半、重复或顺序颠倒时 `/acu-init` 停下请我手工修复而不是猜测改写，以便文件不被弄坏。
11. 作为一名已有 `acu/config.yaml`、`acu/constitution.md` 或 `acu/agents/` 的用户，我想要 `/acu-init` 进入更新模式，只改我确认的字段或章节，以便保留未确认的内容。
12. 作为一名谨慎的用户，我想要 `/acu-init` 在写入前展示全部候选内容或差异与将写入的路径并等我确认，以便我掌握每次改动。
13. 作为一名用户，我想要 `/acu-init` 只创建或更新 ACU 自己的文件与目录（以及 `AGENTS.md` / `CLAUDE.md` 的 ACU 受管区块），不生成业务源码、依赖、构建脚本或业务脚手架，以便初始化不越界。
14. 作为一名在非 Git 目录里初始化的用户，我想要 `/acu-init` 先问我是否运行 `git init`，以便它不擅自改动仓库。
15. 作为一名用户，我想要 `/acu-init` 写完后运行 `acu validate`（不可用时回退 `npx --yes ai-coding-universe validate`）并如实报告，以便知道写入是否有效。
16. 作为一名同时使用 Matt Skills 的开发者，我想要 ACU 不读写仓库根目录的 `GLOSSARY.md`、`docs/adr/`、`docs/agents/`，以便两套工作流的领域文档互不影响。
17. 作为一名 Matt Skills 用户，我想要 ACU 不写 `## Agent skills` 区块，以便我的 `### Issue tracker`、`### Triage labels`、`### Domain docs` 约定保持原样。
18. 作为一名 ACU 用户，我想要 ACU 的领域术语表位于 `acu/GLOSSARY.md`、架构决定位于 `acu/adr/`，以便它们和 ACU 的状态一起迁移。
19. 作为一名 ACU 用户，我想要 `acu/GLOSSARY.md` 与 `acu/adr/` 按需产生，`/acu-init` 不创建也不修改它们，以便初始化不制造空文档。
20. 作为一名 ACU 技能使用者，我想要所有 ACU 技能只读 `acu/GLOSSARY.md` 与 `acu/adr/` 中的相关 ADR，不回退去读根目录的文档，以便依赖清楚、不再耦合。
21. 作为一名需要迁移仓库的开发者，我想要复制 `acu/` 目录并安装技能就能带走全部 ACU 状态、约定与领域文档，卸载时删掉 `acu/` 即可，以便迁移容易。
22. 作为一名 ACU 用户，我想要 ACU 没有 triage 阶段，也不生成 `triage-labels.md` 或 `### Triage labels` 这类标签映射，以便不引入无用的状态词汇。
23. 作为一名同时使用多个工作流的开发者，我想要 ACU 的入口只放在带起止标记的 ACU 受管区块内，以便它和其它工作流的区块共存、互不覆盖。
24. 作为一名后续 Agent，我想要工作项约定清楚“工作项就是变更”，位于 `acu/changes/<change-id>/`，以便不再用 issue、ticket 这套概念理解 ACU 的工作。
25. 作为一名后续 Agent，我想要工作项约定列出 `proposal.md`、规范增量、`design.md`、`tasks.md`、`review.md`、可选 `prototype/`、主规格与归档的位置，以便找得到工作项的重要产物。
26. 作为一名后续 Agent，我想要工作项约定说明状态怎么读：阶段由 `acu status` 从产物推断、任务看复选框、审核看 `结论：通过 / 阻塞`、归档看目录位置，以便不需要人工贴状态标签。
27. 作为一名后续 Agent，我想要工作项约定告诉我用 `acu status`、`acu validate` 查看与校验，并按 `/acu-discuss` → `/acu-spec` → `/acu-tasks` → `/acu-implement` → `/acu-review` → `/acu-commit` 推进，以便知道怎么干活。
28. 作为一名后续 Agent，我想要工作项约定说明 ACU 0.1 不对接外部 issue tracker、不使用 `.scratch/`，以便不把工作项写到错误的地方。
29. 作为一名后续 Agent，我想要领域文档约定要求探索前读 `acu/GLOSSARY.md` 与 `acu/adr/` 中相关的 ADR，以便使用一致的术语并遵守已有架构决定。
30. 作为一名后续 Agent，我想要领域文档约定在文件不存在时静默继续、按需创建，以便不因空文档卡住，也不在初始化时硬造文件。
31. 作为一名后续 Agent，我想要领域文档约定提醒“用术语表里的词、与 ADR 矛盾时明确指出而不是悄悄覆盖”，以便术语与架构决定保持一致。
32. 作为一名使用 CLI 安装的用户，我想要 `acu init` 仍然安装技能、创建目录骨架并写入同一份 ACU 受管区块（内容更新到 `acu/` 路径并指向 `acu/agents/`），以便它与 `/acu-init` 写出的入口一致。
33. 作为一名升级过 ACU 的用户，我想要 `acu update` 原地刷新同一个受管区块并保持幂等，以便旧安装也会得到新路径与新的 Agent 约定指引。
34. 作为一名只做用户级安装（`--global`）的用户，我想要 CLI 仍然不写项目文件，但之后在仓库里运行 `/acu-init` 可以补齐骨架与受管区块，以便两种安装方式都不缺东西。
35. 作为一名用户，我想要 CLI 的 `init` / `update` 不创建需要对话确认的 `acu/config.yaml`、`acu/constitution.md`、`acu/agents/`，以便职责仍然清楚：安装归 CLI，项目上下文归 `/acu-init`。
36. 作为一名新用户，我想要 README 与文档站说明新的 `acu/` 目录布局、`/acu-init` 的产物与“ACU 只写自己目录”的原则，以便文档与行为一致。
37. 作为一名维护者，我想要技能契约测试覆盖新模板、新路径与被删除的旧模板，CLI 测试覆盖受管区块内容，文档契约测试覆盖新布局，以便回归被早发现。
38. 作为一名维护者，我想要 `GLOSSARY.md` 增加“工作项约定”词条，并在 `docs/adr/` 留下记录这次目录取舍的 ADR，以便后来者明白为什么不用 `docs/agents/`。
39. 作为一名 ACU 技能使用者，我想要 discuss、spec、prototype、tasks、implement、review、init 等技能及其参考模板都改为引用 `acu/GLOSSARY.md` 与 `acu/adr/`，以便整个技能包只认一套新路径。

## Implementation Decisions

- **目录归属**：ACU 的项目配置、项目原则、领域文档（`acu/GLOSSARY.md`、`acu/adr/`）、约定层（`acu/agents/work-items.md`、`acu/agents/domain.md`）、主规格、变更与归档全部在 `acu/` 内。仓库根目录的 `GLOSSARY.md`、`docs/adr/`、`docs/agents/` 与 `## Agent skills` 区块属于其它工作流，ACU 不读也不写；本仓库自己的 `GLOSSARY.md` 与 `docs/adr/` 仍由 Matt 的 domain-modeling 使用，不是 ACU 的领域文档。
- **概念更名**：用“工作项约定（Work-item conventions）”取代 Matt Skills 的“issue tracker”作为这份约定的名字；ACU 里的工作项就是**变更**。ACU 0.1 不对接外部 issue tracker，不使用 `.scratch/`；没有 triage 阶段，也没有 `triage-labels.md` 或 `### Triage labels`。
- **`/acu-init` 的产物**：写入或更新 `acu/config.yaml`、`acu/constitution.md`、`acu/agents/work-items.md`、`acu/agents/domain.md`；确保 `acu/specs/`、`acu/changes/`、`acu/archive/` 存在（空目录写 `.gitkeep`）；把 ACU 受管区块写入 `AGENTS.md`（已有 `CLAUDE.md` 时也写入 `CLAUDE.md`）。不创建 `acu/GLOSSARY.md` 与 `acu/adr/`。
- **入口文件规则**：`/acu-init` **总写** `AGENTS.md`，两个文件都不存在时创建 `AGENTS.md`；已有 `CLAUDE.md` 时也写 `CLAUDE.md`。不再照 setup 的“CLAUDE.md 存在就只改它”二选一规则。
- **ACU 受管区块**：起止标记为 `<!-- acu-workflow:start -->` 与 `<!-- acu-workflow:end -->`，与 CLI `acu init` / `acu update` 写的是同一区块。区块内容包括 `## ACU 工作流` 标题、`acu/config.yaml` 与 `acu/constitution.md`、主规格/活跃变更/归档的路径、`acu/GLOSSARY.md` 与 `acu/adr/`、指向 `acu/agents/work-items.md` 与 `acu/agents/domain.md` 的「Agent 约定」一行、十个 `/acu-*` 入口技能清单、阶段闸门提醒，以及 `acu validate` / `acu status` 的使用提示。
- **区块写入语义**：已有同一对标记时只替换标记之间的内容；没有标记时追加到文件末尾并与上文空一行；标记外的正文逐字节保持不变；区块只保留一份；标记缺失一半、重复或顺序颠倒时停下并请用户手工修复，不猜测。入口里已有 CLI 写的区块但还没有 `acu/config.yaml` 等产物时仍算首次初始化，照常展示候选区块并在确认后刷新。
- **更新模式**：`acu/config.yaml`、`acu/constitution.md` 或 `acu/agents/` 已存在时进入更新模式——先完整展示现状与建议差异，只改用户确认的字段和章节；未确认的配置、原则、约定层、规范、变更、归档保持原样。写入前始终展示全部候选或差异与路径，等用户明确确认。
- **领域文档**：`acu/GLOSSARY.md` 与 `acu/adr/` 按需产生，`/acu-init` 不创建、不修改；缺失时静默继续。ACU 的领域文档为单上下文；不引入 `GLOSSARY-MAP.md` 或多上下文布局。所有 ACU 技能与模板把原来的 `GLOSSARY.md`、`docs/adr/` 引用改为 `acu/GLOSSARY.md`、`acu/adr/`，且不回退读根目录文档。
- **领域文档约定**（`acu/agents/domain.md`）：探索前先读 `acu/GLOSSARY.md` 与 `acu/adr/` 中与改动区域相关的 ADR；文件不存在时静默继续、不要主动建议立刻创建；输出命名领域概念时使用术语表词汇；与已有 ADR 矛盾时明确指出而不是悄悄覆盖。
- **工作项约定**（`acu/agents/work-items.md`）：说明工作项就是 `acu/changes/<change-id>/` 的变更及其 `proposal.md`、规范增量、`design.md`、`tasks.md`、`review.md`、`prototype/`、主规格与归档；说明状态怎么读（`acu status` 推断的阶段、`tasks.md` 复选框、`review.md` 的审核结论、`acu/changes/` 与 `acu/archive/` 的区别）；说明查看、校验与推进用的命令和入口技能；并声明不使用 GitHub / GitLab Issues 与 `.scratch/`。约定层不参与 `acu validate`。
- **CLI 同源**：`acu init`（项目级）与 `acu update` 保留原来的技能安装、目录骨架与受管区块行为，区块模板更新为 `acu/` 路径并增加指向 `acu/agents/` 的约定行；`--global` 仍不写项目文件。CLI 不生成 `acu/agents/`、`acu/config.yaml` 或 `acu/constitution.md`（这些由 `/acu-init` 确认后写入）。
- **模板与支持文件**：`acu-init` 的参考模板提供 `config`、`constitution`、`work-items`、`domain` 与 `entry-block` 五份；旧的 `issue-tracker` 与 `agent-skills-block` 模板移除。技能只引用自己目录内的支持文件。
- **文档同步**：README、快速开始、工作流总览、产物格式、安装指南、`/acu-init` 参考页与命令总览更新为新布局与新边界的描述；保留“ACU 只写自己的目录、入口只在受管区块”的说明。
- **决策记录**：`GLOSSARY.md` 增加“工作项约定（Work-item conventions）”词条；新增一份 ADR 记录“把 ACU 的约定与领域文档收进 `acu/` 自有目录、不镜像 `docs/agents/`”的取舍。
- **本仓库的维护方式**：`E:\ai-coding-universe` 仍由 Matt Skills 维护（`.scratch/` issue tracker、`docs/agents/`、根 `GLOSSARY.md` 与 `docs/adr/`），不在这一个变更里改为 ACU 维护、不运行 `/acu-init`、不创建 `acu/config.yaml` 等 ACU 工作流产物；改动只落在 ACU 产品本身（技能、模板、CLI 区块、文档、测试）。

## Testing Decisions

- **好测试的判据**：只测外部可观察行为——命令行退出码与输出、落盘文件的路径与内容、受管标记内外的文本、技能/文档的契约文本；不测提示词模型的“运行行为”，不依赖内部函数调用次数或私有实现结构。
- **最高接缝一：CLI 公共命令**。沿用仓库已有的临时项目夹具，通过构建后的 `acu init` / `acu update` / `acu validate` 进程入口断言：`AGENTS.md`/`CLAUDE.md` 里 ACU 受管区块包含新路径与 `acu/agents/` 指引；重复运行幂等；标记损坏被拒绝；`--global` 不写项目文件；骨架仍被正确创建。这是 CLI 部分的最高接缝，先例是现有的 `init-install`、`init-safety`、`update` 测试。
- **最高接缝二：技能契约文本**。沿用 `tests/skills-contract.test.mjs` 的 Node 测试运行器 + `fs` 断言：读取 `skills/acu-init/SKILL.md` 与它的 `references/` 模板，断言必备短语、新路径、受管区块语言、被删除的旧模板不存在；并检查 `src/core/entry-block.ts` 的区块模板包含新路径与 `acu/agents/` 指引。对提示词技能来说这是可行的契约接缝，不需要启动模型。
- **最高接缝三：文档契约**。沿用 `tests/docs-contract.test.mjs` 的文本断言与站内链接检查：README 与文档站页面必须提到 `acu/agents/work-items.md`、`acu/agents/domain.md`、`acu/GLOSSARY.md`、`acu/adr/` 与 ACU 受管区块；`docs:build` 与 `check:docs-links` 必须通过。
- **需覆盖的范围**：`acu/` 自有布局与新路径、`/acu-init` 的五个产物与不写的清单、受管区块的写入/刷新语义、入口文件规则（总有 `AGENTS.md`；有 `CLAUDE.md` 也写）、首次/更新模式、目录骨架、CLI 区块同步、领域文档不回退、triage 标签表不生成。
- **关键边界用例**：重复运行；标记缺失一半或重复；标记外有用户正文；`AGENTS.md` 与 `CLAUDE.md` 同时存在；只有 `CLAUDE.md`；两者都没有；只有 CLI 写的受管区块而还没有配置；已有 `acu/config.yaml` 的更新模式；非 Git 目录；`--global` 安装后第一次 `/acu-init`。
- **先例**：skills-contract 的短语/模板断言、docs-contract 的文档断言与示例校验、init-install / init-safety / update 的临时项目 CLI 测试、`scripts/check-pack` 的发布包清单校验；全部使用 Node 内置测试运行器与临时目录，不联网、不调用模型。

## Out of Scope

- 把 `E:\ai-coding-universe` 本仓库改用 ACU 维护；它继续用 Matt Skills 的 issue tracker、domain docs 与 `docs/agents/` 布局。
- 修改 `E:\acu-workspace` 或任何已经存在的用户仓库（不做迁移，也不重跑 `/acu-init`）。
- 让 `/acu-init` 创建 `acu/GLOSSARY.md`、`acu/adr/` 或新的领域建模流程；这次只改路径引用，不新增生成术语表/ADR 的能力。
- 多上下文术语表（`GLOSSARY-MAP.md`）、多上下文 ADR 布局。
- triage 标签表、triage 阶段、外部 issue tracker（GitHub Issues / GitLab Issues / `.scratch/`）接入。
- 删除或修改其它工作流使用的 `docs/agents/`、根 `GLOSSARY.md`、`docs/adr/` 与 `## Agent skills` 区块。
- 改变 CLI 的平台映射、安装方式、退出码、发布包内容或版本号；本次只更新它写的受管区块内容与相应测试。
- 修改 `acu/changes/bootstrap-acu-workflow` 等历史 ACU 规格（它们保留作历史记录）。
- 提交、发布或发 npm 版本。

## Further Notes

- 本规格由 2026-12-24 的 `/grill-with-docs` 讨论与 `/to-spec` 综合得到；术语以仓库根目录的 `GLOSSARY.md` 为准（其中新增「工作项约定」），目录取舍见 `docs/adr/0003-acu-owned-workflow-directory.md`。
- 对应实现已经在当前工作区按同一共识落下（未提交）：`/acu-init` 技能与模板、CLI 受管区块、全量路径引用、README、文档站与测试。本规格留给后续拆票与验收使用。
- 仓库根目录的 `GLOSSARY.md` 与 `docs/adr/` 是这个 ACU 产品仓库自己的领域文档（由 Matt 的 domain-modeling 维护），不是 ACU 工作流在用户项目里创建的 `acu/GLOSSARY.md` 与 `acu/adr/`；两者不要混淆。
- 本次没有制作原型，因此没有来自原型的代码片段需要内联。
- 本文件使用本地 Markdown issue tracker：状态按约定记录为 `Status: ready-for-agent`，没有远端链接或评论。
