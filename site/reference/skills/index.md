# 命令参考：十二个入口技能

ACU 的入口技能以 `/acu-<名称>` 的形式由你在 Agent 对话中**显式调用**。它们都是 `skills/acu-<名称>/SKILL.md` 中的开放 Agent Skills 技能，不是 CLI 子命令：CLI 只提供 `acu init`、`acu update`、`acu validate`、`acu status`、`acu verification`、`acu verify`、`acu observe`、`acu check-decision`、`acu archive` 这些确定性命令（见 [CLI 参考](../../guide/cli.md)）。

所有入口技能在运行 `acu` 子命令前都先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口或 `node_modules/.bin/acu`）；只有本地入口不存在时才回退 `npx --yes ai-coding-universe ...`。不要只检查 `acu` 是否在 PATH 中。

十二个入口都设置了 `disable-model-invocation: true`，并在正文中声明“仅由用户显式调用”；支持该字段的平台会强制执行，不支持该字段的平台依靠技能正文的最佳努力约束。每个阶段结束时技能会展示摘要并等待你确认，**不会自动调用下一个技能**。

| 入口 | 中文名 | 用途 | 主要产物 | 确认后的下一步 |
|---|---|---|---|---|
| [`/acu-init`](./acu-init.md) | 初始化 | 从仓库事实确认技术栈、检查命令与项目约定 | `acu/config.yaml`、`acu/constitution.md`、`acu/agents/`、`acu/` 目录骨架、ACU 受管区块 | `/acu-discuss` |
| [`/acu-discuss`](./acu-discuss.md) | 需求讨论 | 设计树逐轮提问，确认规模与本次需求提案 | `proposal.md` | `/acu-spec`（可选先 `/acu-prototype`） |
| [`/acu-spec`](./acu-spec.md) | 规范设计 | 为本次变更写一份独立行为契约，按需写可选设计 | `spec.md`、可选 `design.md` | `/acu-tasks` |
| [`/acu-prototype`](./acu-prototype.md) | 验证原型 | 可选的、可丢弃的最便宜原型验证不确定需求 | `prototype/`、`prototype/NOTES.md`，结论回写 | `/acu-spec`、`/acu-tasks` 或 `/acu-discuss` |
| [`/acu-tasks`](./acu-tasks.md) | 任务清单 | 拆成带编号、对应需求、依赖、验证标准与覆盖率/变异测试要求的任务，并声明验证项 | `tasks.md`（任务与验证项） | `/acu-implement` |
| [`/acu-implement`](./acu-implement.md) | 实现 | 测试先行地按任务顺序实现并更新复选框 | 代码、测试、更新后的 `tasks.md` | `/acu-review` |
| [`/acu-implement-with-test`](./acu-implement-with-test.md) | 逐任务测试闭环实现 | 一次只实现一个任务：测试通过才推进，失败就修复重测；`--max-rounds <N>` 限制每任务轮次 | 代码、任务测试、逐轮测试摘要、更新后的 `tasks.md` | `/acu-review` |
| [`/acu-bugfix`](./acu-bugfix.md) | 缺陷定位与修复 | 从异常日志或现象出发，建立反馈回路、定位根因、最小修复并保留回归保护 | 缺陷修复变更的 `proposal.md`、`spec.md`、`tasks.md`、`diagnosis.md`、代码与回归测试 | 修复完成后 `/acu-review` |
| [`/acu-review`](./acu-review.md) | 审核 | 规范轴 + 质量轴审查，逐项核对验证证据、外部环境前提与观察证据，运行已配置检查并区分补充验证 | `review.md` | 所有必需验证项当前通过且无验证阻断才 `/acu-commit`；阻塞则修复并复审 |
| [`/acu-commit`](./acu-commit.md) | 归档与提交 | 原样归档整个变更目录，不合并 Spec；确认后创建本地提交 | `acu/archive/`、本地 Git 提交 | `/acu-push`（可选，另行显式调用） |
| [`/acu-push`](./acu-push.md) | 推送 | 普通推送已提交的分支，首次推送设置 upstream | 远程分支更新（不创建 PR/MR） | 无 |
| [`/acu-help`](./acu-help.md) | 帮助 | 只读判断活跃变更的阶段并给出下一步建议 | 无文件产物 | 无（由用户决定） |

## 使用节奏

1. 安装技能后先运行 `/acu-init` 建立项目配置、原则、约定层与 `acu/` 目录骨架。
2. 用 `/acu-discuss` 把想法收敛成提案，并确认规模与流程。
3. 有异常日志、报错或现象描述时，可显式调用 `/acu-bugfix`；它不要求根因已知，但同样新建本次独立的 `spec.md` 与 `tasks.md` 并保留 `diagnosis.md`，修复后仍需审核与提交。
4. 按你确认的流程**由你显式调用**后续技能；每个阶段的摘要与待确认事项都读完再决定是否继续。
5. 提交与推送分离：`/acu-commit` 只创建本地提交，`/acu-push` 只负责推送。
6. 不确定下一步时运行 `/acu-help`。

想快速了解整体流程，见[工作流总览](../../guide/workflow.md)；想看一个完整例子，见[完整示例走查](../../guide/example.md)。各产物的格式与校验规则见[工作流产物格式](../artifacts.md)。
