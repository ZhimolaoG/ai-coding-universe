## Agent skills

### Issue tracker

Issues and specs live as local Markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default triage vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Engineering invariants

### Code is the single source of truth

- 一切以代码的实际实现和行为为准。Spec、设计、任务、审核记录与总结只是辅助材料；与代码冲突时以代码为准并修正文档，不得为了迎合文档保留或添加代码行为。
- **Spec 产物不合并。** 不再执行规范增量到主规格的合并，也不新增以合并 Spec 产物为目的的流程、命令或规则；行为变更直接由代码与测试承载。规范合并实现已移除，不得重新引入；遗留 `acu/specs/` 只作只读历史。
- **每次变更独立立项。** 任何需求或行为变更都必须新开需求、新建本次 Spec 和任务；每次 Spec 都是独立快照，不跨变更合并，也不改写历史 Spec 或任务来承载新变更。新 Spec 以当时的代码为准描述本次变化。

### Testing requirements

- 任何涉及行为的改动都必须包含可执行测试，并在测试方案、任务或完成摘要中明确写出**覆盖率门槛**与**变异测试要求**。
- 覆盖率门槛必须给出具体数值；未指定时默认 **100%**，并写明统计范围与运行命令。低于默认值必须明确写出目标与原因。
- 必须指定并实际运行变异测试，写明工具、范围、通过标准和命令；报告变异得分及存活变异体的处理结论。未达到约定标准时不得宣称测试通过。
