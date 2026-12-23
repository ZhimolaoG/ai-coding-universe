# 10: 推送、状态与帮助

**What to build:** 用户可以通过 `/acu-push` 独立把已提交的工作推送到远程；`acu status` 用中文显示活跃变更、规模、任务进度和下一步建议；`/acu-help` 根据仓库状态告诉用户下一步该用哪个入口技能。推送不含 PR/MR 创建，也不自动发生。

**Blocked by:** 09 — 归档与提交

**Status:** resolved
**Resolved in:** integration/acu-bootstrap @ a2ca2df（含 code review 修复）

- [x] `/acu-push` 技能可见且只由用户显式调用：确认当前分支与远程，首次推送时设置 upstream；推送失败时报告原因并停止；从未自动调用。
- [x] `/acu-push` 不执行或建议 `--force` 类的强制推送；不创建 PR/MR、不自动合并、不删除分支。
- [x] `acu status` 列出所有活跃变更的 ID、标题、规模、任务完成数（例如 `2/5`）和下一步建议；没有任务清单和无活跃变更时也能正常工作；不修改任何文件。
- [x] `acu status --json` 输出合法且字段稳定的 JSON；`--change` 可限定单个变更。
- [x] 状态推断按阶段给出合理建议：无规范建议 `/acu-spec`，无任务建议 `/acu-tasks`，任务未完成建议 `/acu-implement`，无审核或阻塞建议 `/acu-review`，通过建议 `/acu-commit`；小改动流程在实现后建议 `/acu-review`。
- [x] `/acu-help` 只读仓库状态并说明下一步及其理由；不改文件、不代替用户执行技能；未初始化的仓库建议安装和 `/acu-init`。
