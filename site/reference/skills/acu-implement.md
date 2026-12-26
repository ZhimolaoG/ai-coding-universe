# /acu-implement 实现

> 入口技能 `acu-implement`，**仅由用户显式调用**。技能文件：`skills/acu-implement/SKILL.md`。

## 用途

在已确认范围内，按任务依赖顺序逐项编写代码与测试，行为变更默认测试先行，逐项运行检查并更新 `tasks.md` 复选框。没有任务清单的流程（小改动、缺陷修复、无规范增量变更）以提案「预期结果」、诊断记录与 `verification.md` 的变更级验证项为准：需要声明时在 `verification.md` 写 `## 验证项`（`关联任务：无`、`对应需求：无`、可核对的 `验收依据：`），用 `acu verify` / `acu observe` 取得当前证据；没有任务时不伪造 `tasks.md`，仅声明或失败记录都不算通过。它不改规范来迁就实现，不创建 Git 提交，不创建 `review.md`，不自动进入审核。

## 前置条件

- 流程含任务清单时：提案、规范增量、`design.md` 与 `tasks.md` 已由用户确认；小改动流程：已确认的提案（以 `预期结果` 为验收依据）。
- 不适用于 `缺陷修复 → 审核 → 提交` 流程，也不适用于只有异常日志或现象描述、根因未知的缺陷；这些情况应改用 `/acu-bugfix`。
- 在 Agent 中显式输入 `/acu-implement`；多个活跃变更时先确认目标 `<change-id>`。
- 已读过 `acu/config.yaml` 中配置的检查命令与项目原则；开始前用只读 Git 命令查看工作区，保留无关的用户改动。

## 典型输入

- 选定变更的提案、规范增量、`design.md`、`tasks.md`（编号、完成状态、依赖与验证标准）。
- `acu/config.yaml` 的 `checks.test`、`checks.typecheck`、`checks.lint`、`checks.build` 与 `acu/constitution.md`。
- 相关源码、测试、包清单与构建配置；已有的测试设施。

## 典型输出

- 实现代码与测试（只在确认范围内，不顺手做未要求的行为、重构或依赖升级）。
- 更新 `acu/changes/<change-id>/tasks.md` 中真正完成的复选框（`- [ ]` → `- [x]`），不重排、不重新编号；验证失败不得勾选。
- 阶段摘要中记录每项实际运行的检查命令与结果（含“未配置”项）、测试先行的红-绿证据与豁免理由。
- 对接受 `工具执行` 的验证项，用 `acu verify --change <change-id> --item <V#>` 真实运行其 `命令：` 并保存执行记录；失败记录与证据过期不得写成通过，默认不保存环境变量值与完整输出，附件只经显式 `--attach` 添加。
- 用户再次显式调用本阶段、且最新 `review.md` 的 `B#` 阻塞用「不实任务：T#；关联验证项：V#」证明某个已勾选任务不实时，用 `acu reopen --change <change-id> --task <T#> --reason "<原因>"` 重开它及依赖它且已完成的全部后续任务；原因、审核轮次/阻塞编号与受影响任务追加在 `acu/changes/<change-id>/reopens.json`，旧证据、旧审核与旧历史原样保留。
- 对外部与观察验收：先读 `acu verification --change <change-id> --json` 的 `prerequisites` / `prerequisiteStatus`；环境变量缺失时保持任务未完成并报告缺少的变量名（只报名称，不写值），不用测试桩、手写通过或风险接受替代。补齐环境后，工具驱动的外部验收用 `acu verify`，真实观察用 `acu observe --change <change-id> --item <V#> --observer <agent|user> --operation "<实际操作与可见结果>" --result <passed|failed> [--attach <path>]... [--confirm]`；代理观察与用户观察明确区分，`需要用户确认：是` 的签收只有用户明确确认后才带 `--confirm`。
- **迁移核对与补录重验**：开始前读取 `acu status --json` 与 `acu verification` 的 `migration`；`migration.required` 为 true 或 `acu validate` 报 `migration.required` 时，说明“需要迁移”的 `gaps`，按缺口回 `/acu-tasks` 补录验证项，或用 `acu verify` / `acu observe` / 真实外部验收补录当前证据；仅缺新审核时请用户回 `/acu-review` 先原样保留旧报告再写新审核。不得自动补录、猜命令或改写旧任务/旧报告；旧 `[x]`、旧文字通过、旧自动检查与旧报告不会升级为当前证据，不自动变成当前通过；之后继续按同一预检直到没有迁移需求与验证阻断。
- 校验时先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口或 `node_modules/.bin/acu`），运行 `acu validate --change <change-id>`；只有本地入口不存在时才回退 `npx --yes ai-coding-universe validate --change <change-id>`。
- 不创建 Git 提交或推送；不修改规范、设计、提案或其它变更；不创建 `review.md`。

## 流程要点

- **测试先行**：行为变更按红-绿-重构循环，先写会失败的测试并确认它因缺少目标行为而失败，再写最小实现；缺陷修复先写复现测试并保留为回归测试。
- **豁免**：纯文档、格式、样式等不适用测试的改动可以豁免，但必须在摘要中写明理由；不得以“没时间”或“只是小改动”为由豁免行为变更。
- **没有测试设施**：先建立与项目语言匹配的最小可运行测试环境（至少一个可运行测试命令与一个真实会失败的测试）。
- **遇到矛盾或冲突**：立即停止当前任务，说明冲突条目与位置，建议回到受影响的阶段（`/acu-spec`、`/acu-discuss` 或 `/acu-tasks`）；不自行修改规范或任务编号。
- **重开不实任务**：只有用户再次显式调用 `/acu-implement` 且最新审核明确写有「不实任务：T#」时才可重开；`acu reopen` 连带重开依赖它的已完成下游，未依赖它的任务保持完成。仅证据过期时必须重新运行验证（`acu verify`），不得重开、不得取消任务完成。不自动新增任务；新的修复或回归工作仍须经 `/acu-tasks` 由用户确认添加。
- 小改动路径没有 `tasks.md` 时，以提案的预期结果与范围逐项实现和验证，不补造任务、规范或设计。
- 缺陷修复变更不改用本技能；回到 `/acu-bugfix` 完成反馈回路、根因定位、最小修复与回归保护。

## 下一步

只有全部任务完成、相关检查与 `acu validate` 通过且没有未决冲突时，才建议你确认后自行显式调用 `/acu-review`。仍有失败或剩余任务时建议继续实现；存在规范矛盾时建议 `/acu-spec` 或 `/acu-discuss`；任务拆分有误时建议 `/acu-tasks`。
