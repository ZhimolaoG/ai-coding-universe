# 致谢与灵感来源

ACU 的文本、模板、技能与代码是为中文工作流**原创中文重写**的，不是对下列项目的复制、翻译或分支。我们感谢这些项目公开分享的思路：

## Matt Pocock Skills

- 链接：[github.com/mattpocock/skills](https://github.com/mattpocock/skills)
- 启发：需求拷问、领域建模、测试先行（TDD）、审查与缺陷诊断（反馈回路、复现最小化、假设证伪、回归保护）的工程纪律，以及把大型工作流拆成可组合、渐进披露的技能。
- ACU 的差异：加入从中文需求讨论与症状驱动缺陷修复到提交的完整路径、独立变更 Spec、测试覆盖率与变异测试要求、诊断记录校验与原样归档工具，并面向多个 Agent 平台分发。

## OpenSpec

- 链接：[github.com/Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec)
- 启发：变更提案、行为契约与归档历史。ACU 保留了“先写清行为、再实现与归档”的思路，但采用每次变更独立的 Spec，不再维护主规格或合并 Spec。
- ACU 的差异：把每次变更的生命周期扩展到需求讨论、验证原型、任务清单、测试先行实现、两轴审核、提交与推送，并用独立 CLI 做确定性校验与原样归档。

## GitHub Spec-Kit

- 链接：[github.com/github/spec-kit](https://github.com/github/spec-kit)
- 启发：项目原则（constitution）→ 规格 → 设计/计划 → 任务的可追溯链路，以及任务与验收标准之间的对应关系。
- ACU 的差异：中文优先、跨平台技能包、每次变更独立的 Spec 与任务、代码唯一事实源，以及强制的阶段闸门与用户显式调用。

## 其他致谢

- [Agent Skills](https://agentskills.io/) 开放标准：`SKILL.md` 目录布局、frontmatter 与渐进披露。
- 各 Agent 平台的公开文档：技能目录映射与兼容说明见[跨平台安装指南](./installation.md)。
- 使用并反馈 ACU 的每一位贡献者。

## 许可证

ACU 以 MIT 许可证发布，Copyright (c) 2026 ZhimolaoG。许可证全文见仓库根目录的 `LICENSE` 文件。
