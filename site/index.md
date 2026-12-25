---
layout: home
hero:
  name: AI Coding Universe
  text: 中文优先的 AI 编程工作流
  tagline: 从需求讨论、症状驱动的缺陷修复到规范、任务、测试先行实现、两轴审核、归档提交与推送——一套可在多个 Agent 平台复用的中文工作流。
  actions:
    - theme: brand
      text: 快速开始
      link: /guide/quick-start
    - theme: alt
      text: 完整示例走查
      link: /guide/example
features:
  - title: 十一个入口技能
    details: /acu-init、/acu-discuss、/acu-spec、/acu-prototype、/acu-tasks、/acu-implement、/acu-bugfix、/acu-review、/acu-commit、/acu-push、/acu-help。每个阶段都由用户显式调用并确认。
  - title: 主规格 + 规范增量
    details: 主规格按能力长期演化；每次变更用可审计的规范增量描述新增、修改与删除，审核通过后原子合并归档。
  - title: 测试先行 + 两轴审核
    details: 行为变更先写失败测试；规范轴与质量轴同时审核，逐项核对验证项当前状态与真实执行记录，分开记录已配置检查、补充验证与验证证据。
  - title: 跨平台与中文优先
    details: 同一套技能包可安装到七个内置平台，也可手动复制到任何遵循 Agent Skills 标准的技能目录。
---

## 从这里开始

- [快速开始](/guide/quick-start) — 安装、初始化并完成第一次需求讨论。
- [工作流总览](/guide/workflow) — 三档流程、阶段闸门与核心模型。
- [命令参考](/reference/skills/) — 十一个 `/acu-*` 入口的用途、输入、输出与下一步，包括从症状出发的 `/acu-bugfix`。
- [工作流产物格式](/reference/artifacts) — proposal、diagnosis、规范增量、design、tasks 与 review 的格式与校验规则。
- [跨平台安装指南](/guide/installation) — 七个平台的目录映射、安装选项与手动复制。
- [完整示例走查](/guide/example) — 用一个中等变更走完 proposal → 规范增量 → design → tasks → review → 归档后的主规格。
- [CLI 参考](/guide/cli) — `acu init`、`update`、`validate`、`status`、`verification`、`verify`、`observe`、`check-decision`、`archive` 的选项、输出与退出码。

## 当前状态

本站在 GitHub Pages 在线发布：<https://zhimolaog.github.io/ai-coding-universe/>。文档站源码位于仓库的 `site/` 目录，也可本地构建阅读。`ai-coding-universe@0.1.2` 已发布到 npm：<https://www.npmjs.com/package/ai-coding-universe>，可直接用 `npx ai-coding-universe init` 安装。

::: tip 由你掌控节奏
ACU 的十一个入口技能都只应由用户显式调用，Agent 不会自动进入下一阶段；每个阶段结束时会展示摘要并等待你确认。
:::
