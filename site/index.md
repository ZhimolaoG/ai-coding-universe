---
layout: home
hero:
  name: AI Coding Universe
  text: 中文优先的 AI 编程工作流
  tagline: 每次变更独立立项，从需求、行为契约与任务到测试先行实现、两轴审核和原样归档——代码是唯一事实源，一套可在多个 Agent 平台复用的中文工作流。
  actions:
    - theme: brand
      text: 快速开始
      link: /guide/quick-start
    - theme: alt
      text: 完整示例走查
      link: /guide/example
features:
  - title: 十二个入口技能
    details: /acu-init、/acu-discuss、/acu-spec、/acu-prototype、/acu-tasks、/acu-implement、/acu-implement-with-test、/acu-bugfix、/acu-review、/acu-commit、/acu-push、/acu-help。每个阶段都由用户显式调用并确认。
  - title: 每次变更独立
    details: 每次行为变化都新开需求、独立的 spec.md 与新任务；不维护主规格，不合并或改写旧 Spec，归档只原样移动整个变更目录。
  - title: 测试先行 + 两轴审核
    details: 行为变更先写失败测试；任务写明覆盖率门槛（默认 100%）与变异测试要求。规范轴与质量轴同时审核，逐项核对当前证据，不以测试全绿替代测试质量。
  - title: 跨平台与中文优先
    details: 同一套技能包可安装到七个内置平台，也可手动复制到任何遵循 Agent Skills 标准的技能目录。
---

## 从这里开始

- [快速开始](/guide/quick-start) — 安装、初始化并完成第一次需求讨论。
- [工作流总览](/guide/workflow) — 独立变更、阶段闸门与核心模型。
- [命令参考](/reference/skills/) — 十二个 `/acu-*` 入口的用途、输入、输出与下一步，包括逐任务测试闭环 `/acu-implement-with-test` 与从症状出发的 `/acu-bugfix`。
- [工作流产物格式](/reference/artifacts) — proposal、diagnosis、行为契约、design、tasks 与 review 的格式与校验规则。
- [跨平台安装指南](/guide/installation) — 七个平台的目录映射、安装选项与手动复制。
- [完整示例走查](/guide/example) — 用一个中等变更走完 proposal → 行为契约 → 可选 design → tasks → review → 原样归档。
- [CLI 参考](/guide/cli) — `acu init`、`update`、`validate`、`status`、`verification`、`verify`、`observe`、`check-decision`、`archive` 的选项、输出与退出码。

## 当前状态

本站在 GitHub Pages 在线发布：<https://zhimolaog.github.io/ai-coding-universe/>。文档站源码位于仓库的 `site/` 目录，也可本地构建阅读。`ai-coding-universe@0.1.3` 已发布到 npm：<https://www.npmjs.com/package/ai-coding-universe>，可直接用 `npx ai-coding-universe init` 安装。

::: tip 由你掌控节奏
ACU 的十二个入口技能都只应由用户显式调用，Agent 不会自动进入下一阶段；每个阶段结束时会展示摘要并等待你确认。
:::
