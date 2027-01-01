# 工作流总览

ACU 把每次变更组织成一条可暂停、可恢复、由用户掌控节奏的链路。状态保存在仓库文件中，但**代码与测试是唯一事实源**：Spec、设计与任务记录本次决策，不能压过代码的实际行为。

## 核心模型

- **每次变更独立**：新开自己的需求记录 `proposal.md`、行为契约 `spec.md` 与任务 `tasks.md`。任何后续行为变化都重新立项，不改写或合并旧 Spec。
- **每次变更可观察**：`acu/changes/<change-id>/spec.md` 是本次唯一的行为契约，写需求编号、外部可观察行为与验收场景。任务只引用本文件的需求；编号只在本文件内唯一。
- **不维护主规格**：不存在合并进 `acu/specs/` 的步骤。遗留主规格只作只读历史；归档只是将整个变更目录原样移入 `acu/archive/<change-id>/`。
- **设计可选**：实现选择需要说明时写 `design.md`；简单变更可以只有 Spec、任务与测试。
- **缺陷修复也有 Spec 与任务**：`/acu-bugfix` 同样新建 `proposal.md`、`spec.md` 与 `tasks.md`，并额外保留诊断记录 `diagnosis.md`，记录反馈回路、根因、最小修复与回归保护；坚持先红后改，根因未知不改变这一证据要求。
- **测试是可执行证据**：行为变更先写失败测试再写最小实现；任务必须写明覆盖率门槛（未指定默认 **100%**）与变异测试要求，并实际取得结果。测试全绿不能替代覆盖率与变异测试。

## 阶段与闸门

每个技能结束前都展示摘要并**停下等待用户确认**，不自动调用下一个技能。`/acu-prototype` 是可选的；`需求讨论`、`规范设计`（独立 Spec）与 `任务清单` 是每次变更的必经部分，不因规模、小改动或缺陷修复而跳过。

| 阶段 / 入口 | 主要输入 | 产物 / 动作 | 用户确认什么 | 确认后的建议下一步 |
|---|---|---|---|---|
| `/acu-init` | 仓库事实、用户回答 | `acu/config.yaml`、`acu/constitution.md`、`acu/agents/`、`acu/changes/` 与 `acu/archive/` 骨架、受管区块 | 项目名称、技术栈、检查命令与长期约定 | `/acu-discuss` |
| `/acu-discuss` | 用户想法、当前代码与测试 | `proposal.md`（需求、范围、预期结果、约束、基线） | 逐轮问题答案、规模、变更 ID、需求共识 | `/acu-spec`（可选先 `/acu-prototype`） |
| `/acu-spec` | 提案、当前代码、术语与 ADR | 唯一的 `spec.md`；可选 `design.md` | 未决问题答案、需求编号、验收场景与设计取舍 | `/acu-tasks` |
| `/acu-prototype` | 待验证问题 | `prototype/` 与 `NOTES.md`，结论回写本次 Spec/设计 | 问题、判断标准、观察与结论 | `/acu-spec`、`/acu-tasks` 或 `/acu-discuss` |
| `/acu-tasks` | 本次 Spec、可选设计 | `tasks.md`（任务引用本次需求，写依赖、验证标准、覆盖率与变异测试要求，并声明验证项） | 垂直切片、编号、依赖、测试要求与需求覆盖 | `/acu-implement` |
| `/acu-implement` | Spec、任务、可选设计 | 代码、测试、当前证据、更新后的 `tasks.md` | 已完成任务、覆盖率与变异测试结果、检查结果、豁免与冲突 | `/acu-review` |
| `/acu-implement-with-test` | Spec、任务、可选设计、可选 `--max-rounds <N>` | 代码、任务测试、逐轮测试摘要、当前证据、更新后的 `tasks.md` | 每个任务的测试结果、修复轮次、覆盖率与变异测试、检查结果与停止原因 | `/acu-review` |
| `/acu-bugfix` | 异常日志、报错或现象（根因可未知） | 本次 `proposal.md`、`spec.md`、`tasks.md`、`diagnosis.md`、最小修复与回归测试 | 反馈回路红/绿、根因、最小修复、回归保护与测试结果 | `已修复` 后 `/acu-review`；只定位或受阻则再次 `/acu-bugfix` |
| `/acu-review` | 本次 Spec、任务、改动差异、验证证据、已配置检查 | `review.md`（规范轴、质量轴、检查、证据、外部验收、阻塞与建议） | 范围与基线、测试质量（覆盖率/变异）、验证阻断、阻塞项 | 无阻断且结论「通过」才建议 `/acu-commit` |
| `/acu-commit` | 通过的审核、当前验证、全部任务完成、最终检查 | 原样移动变更目录到 `acu/archive/`；用户确认后本地提交 | 归档结果、待提交文件清单、中文提交说明、检查证据 | `/acu-push`（可选，另行显式调用） |
| `/acu-push` | 已提交的分支与远程 | 普通推送（首次设置 upstream） | 分支、远程与待推送提交 | 无（不创建 PR/MR） |
| `/acu-help` | 仓库状态（只读） | 无文件产物；阶段判断与下一步建议 | 不适用 | 由用户决定 |

`/acu-implement-with-test` 是 `/acu-implement` 的可选替代实现入口：它把“当前任务测试不通过 → 修复 → 重新测试”显式写成逐任务闭环，`--max-rounds <N>` 省略时持续到测试通过，指定时每个任务独立计数，轮次耗尽就停在当前任务并保持 `- [ ]`。它不改变自动阶段建议：`acu status` 仍建议 `/acu-implement`，是否使用闭环入口由用户显式选择。

## 独立 Spec 的边界

- 每次 Spec 只描述**本次变化**相对当前代码和基线要达成的外部行为；不复述旧主规格、不引用旧 Spec 作为要覆盖的编号集合。
- 新目标或行为变化就新开 `<change-id>`，写新的 `proposal.md`、`spec.md`、`tasks.md`；历史 Spec 与任务冻结，不重写。
- 实现完成后代码与测试是事实；如果代码行为与 Spec 不一致，先停下说明冲突，由用户决定是修复代码还是新开变更修订约定。不得为让文档“看起来通过”而改写历史。
- 验证项引用本次 Spec 的需求；实现、依赖、测试或配置变化会使证据过期，必须重新取得，不能沿用旧证据。

## 阶段闸门的含义

- **不自动推进**：技能结束前等待用户确认，不能自动调用下一个 `/acu-*`。
- **测试质量要达到约定**：每个行为任务必须写覆盖率门槛（默认 100%）与变异测试要求；实现实际运行并报告覆盖率、变异得分与存活变异体处理结论。
- **有阻塞项或验证阻断就不能通过**：`/acu-review` 只有在阻塞项为零、`currentlyVerified` 为 true 且 `verificationBlocks` 为空时才能写「通过」。缺失、未运行、失败、过期、外部前提缺失、待用户确认与未决登记都要修复、重取证并复审。没有“有条件通过”。只有修改本次 Spec 与任务并重新确认才能移除必需的验证义务，审核阶段不得自行删除。
- **外部验收是独立任务**：任务写 `环境：外部`，依赖真实运行时、浏览器、凭据或人员；测试桩、手写通过或风险接受不能替代。环境变量前提只报告名称，绝不记录值。
- **跳过要留痕且受限制**：不能跳过独立 Spec 与任务；可选原型可跳过，其它流程裁剪须用户明确同意并记录。
- **不伪造证据**：未配置写“未配置”，未运行写“未运行”，未运行的校验明确说“未运行 acu validate”。

## 目录结构

```text
your-project/
├─ acu/
│  ├─ config.yaml                 # 项目配置与检查命令
│  ├─ constitution.md             # 项目原则
│  ├─ GLOSSARY.md                 # 领域术语（按需产生）
│  ├─ adr/                        # 架构决定（按需产生）
│  ├─ agents/
│  │  ├─ work-items.md            # 工作项约定（/acu-init 写入）
│  │  └─ domain.md                # 领域文档读取规则（/acu-init 写入）
│  ├─ changes/<change-id>/        # 活跃变更
│  │  ├─ proposal.md              # 需求记录（必需）
│  │  ├─ diagnosis.md             # 缺陷修复记录（缺陷修复流程必需）
│  │  ├─ spec.md                  # 本次独立行为契约（必需）
│  │  ├─ design.md                # 可选设计
│  │  ├─ tasks.md                 # 任务与验证项（必需）
│  │  ├─ evidence/                # 真实证据
│  │  ├─ review.md                # 审核报告
│  │  └─ prototype/               # 可选原型
│  └─ archive/<change-id>/        # 归档：整份目录原样保留
├─ AGENTS.md                      # 含 ACU 受管区块（已有 CLAUDE.md 时也写入）
└─ ...
```

根目录的 `GLOSSARY.md`、`docs/adr/` 与 `docs/agents/` 属于其它工作流资料；ACU 的领域文档与约定都在 `acu/` 内：`acu/GLOSSARY.md`、`acu/adr/`、`acu/agents/`。遗留 `acu/specs/` 不再创建，只作只读历史。

## 已实现行为速览

- **提交与推送分离**：`/acu-commit` 原样归档并创建一个本地提交，**不自动推送**；`/acu-push` 只执行普通推送，不创建 PR/MR、不自动合并、不删除分支，绝不 force push。
- **没有 `/acu-archive` 技能**：归档由 `/acu-commit` 调用 `acu archive <change-id>` 完成。
- **归档不合并**：`acu archive` 只验证并把整个变更目录原样移动到 `acu/archive/<change-id>/`；不创建或修改 `acu/specs/`。
- **测试质量内建**：任务模板与实现/审核技能要求明确覆盖率门槛（默认 100%）与变异测试；审核需检查实际结果，而不是只看 `npm test` 全绿。
- **只读状态与真实证据**：`acu status`、`validate`、`verification` 只读；`acu verify` 真实执行并保存可过期记录；`acu observe` 记录实际观察；`acu status --json` 顶层字段为 `version`、`ok`、`configured`、`changes`。
- **不对接外部 issue tracker**：变更与 Spec 保存在仓库 Markdown 中，不读写 GitHub Issues、Linear 等。

## 相关文档

- [十二个命令参考](../reference/skills/index.md)
- [工作流产物格式](../reference/artifacts.md)
- [完整示例走查](./example.md)
- [CLI 参考](./cli.md)
