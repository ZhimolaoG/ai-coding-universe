# /acu-review 两轴审核

> 入口技能 `acu-review`，**仅由用户显式调用**。技能文件：`skills/acu-review/SKILL.md`。

## 用途

对本次变更差异做**规范轴**与**质量轴**审查，调用 `acu verification --change <change-id> --json` 逐项读取验证项当前状态、真实执行记录、观察证据与外部环境前提，并实际运行 `acu/config.yaml` 中配置的 `test`、`typecheck`、`lint`、`build` 检查。报告写入 `review.md`，分开记录已配置检查、补充验证、验证证据与外部/观察验收；复审严格先归档旧报告、再撰写、最后校验。

## 前置条件

- 实现已完成；或缺陷修复的 `diagnosis.md` 有效且状态为 `已修复`，并且本次 `spec.md`、`tasks.md` 与实现齐全。
- 没有 Spec 先回 `/acu-spec`；任务未完成先继续 `/acu-implement`；需求未定先 `/acu-discuss`。
- 任何必需验证项缺失、未运行、失败、过期、外部前提缺失、待用户确认或未决登记都阻止「通过」。

## 典型输入

- `proposal.md`、本次唯一的 `spec.md`、可选 `design.md`、`tasks.md`、相关代码与测试、`acu/config.yaml`、`acu/constitution.md`、领域术语与 ADR；当前 `review.md` 与 `review-history/`。
- `acu verification` 的当前状态、证据编号、检查登记与阻断；缺陷修复的 `diagnosis.md`。

## 典型输出

- `acu/changes/<change-id>/review.md`：唯一结论「通过」或「阻塞」、轮次、审核范围与基线、规范轴、质量轴、已配置检查、补充验证、验证证据、外部与观察验收、阻塞项与建议项。
- 质量轴必须核对测试先行证据、断言有效性、**覆盖率是否达到约定门槛（默认 100%）**、变异测试是否真实运行并达到标准、存活变异体如何处理；不存在以测试全绿替代测试质量证据。
- 只报告问题，不改任务勾选、不新增或重开任务、不改证据/配置/实现/Spec；已勾选任务不实时用「不实任务：T#；关联验证项：V#」标记。
- 复审先用 `acu review-archive --change <change-id>` 原样归档上一轮，再写带轮次与旧阻塞关闭核对的新报告并运行 `acu validate --change <change-id>`。

## 下一步

仅当结论为「通过」、阻塞项为「无」、`currentlyVerified` 为 true 且 `verificationBlocks` 为空时，才由用户显式调用 `/acu-commit`。阻塞时回到实现/缺陷修复或相应上游阶段，修复后重新审核。
