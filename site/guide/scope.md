# 第一版范围与后续计划

ACU 聚焦一件事：把一套中文优先、可移植的 AI 编程工作流做成可以立即使用、可以验证的十二个入口技能、一个轻量 CLI 与中文文档站。

## 第一版包含

- 十二个入口技能：`/acu-init`、`/acu-discuss`、`/acu-spec`、`/acu-prototype`、`/acu-tasks`、`/acu-implement`、`/acu-implement-with-test`、`/acu-bugfix`、`/acu-review`、`/acu-commit`、`/acu-push`、`/acu-help`。
- 症状驱动的缺陷修复路径：`/acu-bugfix` 从异常日志或现象出发，同样写入本次独立 `spec.md` 与 `tasks.md`，并额外保留 `diagnosis.md`；完成最小修复与回归保护后仍需审核与提交。
- `acu` CLI：`init`、`update`、`validate`、`status`、`verification`、`verify`、`observe`、`check-decision`、`archive`，以及 `--help`、`--version`。
- 每次变更独立：需求记录 `proposal.md`、独立行为契约 `spec.md`、任务 `tasks.md`，原样归档；不维护主规格，不合并 Spec。代码是唯一事实源，任务须指定覆盖率门槛（默认 100%）与变异测试要求。
- 七个内置平台的安装映射与手动复制兼容。
- 中文 README、VitePress 文档站与 MIT 许可证。

## 第一版不包含

以下内容明确不在当前范围内，请不要尝试调用对应的入口：

| 不包含项 | 说明 |
|---|---|
| `/acu-mvp` | 不存在这个入口技能；第一版从需求讨论开始，不提供单独的最小可用产品流程。 |
| `/acu-pr` | 不自动创建或更新 PR/MR；`/acu-push` 只负责推送。 |
| 独立的 `/acu-archive` | 不存在这个入口技能；归档由 `/acu-commit` 调用 `acu archive <change-id>` 完成。 |
| 外部 issue tracker 集成 | 不对接 GitHub Issues、Linear 等外部追踪器；规格与变更保存在仓库 Markdown 中。 |
| 平台专属插件 | 不为任何平台提供专属插件包或 vendor manifest；只发布开放 Agent Skills 标准技能。 |
| 服务器、Web UI | 不提供服务器、Web 管理界面或后台任务运行器；全部状态在仓库文件中。 |
| 自动模式 | Agent 不得自动进入下一阶段；十二个入口都仅由用户显式调用，并在阶段闸门等待确认。 |
| 英文文档 | 第一版只提供中文文档；命令名、文件格式标识与字段名保留英文。 |

另外，当前版本不会：

- 在 `/acu-commit` 中自动推送；
- 在不识别 `disable-model-invocation` 字段的平台强制执行该约束（那里只能依靠技能正文）；
- 代替用户执行有破坏性的 Git 操作，或执行任何 force push、自动合并、删除分支。

## 后续方向

后续版本可以在不破坏现有产物格式的前提下考虑：

- 为审核通过后的共享流程增加单独入口（例如 `/acu-pr`）；
- 与外部 issue tracker 双向同步变更提案与任务；
- 平台专属插件与更细的调用约束；
- 英文文档与多语言文档站；
- 可选的服务器 / Web UI 与自动模式。

这些只是方向，**不在当前版本中承诺**。实际可用能力以当前 CLI 帮助、技能目录与文档为准。
