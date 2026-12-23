# /acu-push 推送

> 入口技能 `acu-push`，**仅由用户显式调用**。技能文件：`skills/acu-push/SKILL.md`。

## 用途

在本地提交之后独立运行，把已经由 `/acu-commit` 创建的本地提交推送到远程分支。它只做普通推送：不创建 PR/MR、不自动合并、不删除分支，绝不执行或建议 `--force`、`--force-with-lease` 或等价行为。

## 前置条件

- 用户显式调用 `/acu-push`，且当前目录是 Git 仓库。
- 位于具名分支（不是 detached HEAD），至少有一个本地提交，并且能确定要推送的远程仓库；有多个远程且未指明时，先让你选择。
- 用户已在展示分支、远程与待推送提交后明确确认推送。

## 典型输入

- 当前分支：`git branch --show-current`（或 `git rev-parse --abbrev-ref HEAD`）。
- 远程：`git remote -v`；是否已有 upstream：`git rev-parse --abbrev-ref --symbolic-full-name @{u}`；待推送提交：`git log @{u}..HEAD --oneline` 或 `git log --oneline -5`。
- 工作区状态：`git status --porcelain`（未提交改动会展示，但不会被本次推送包含）。
- 用户对远程、分支与推送的确认。

## 典型输出

- 远程分支被普通推送更新。已有 upstream 时运行 `git push`；首次推送（尚无 upstream）运行 `git push -u origin <branch>` 设置 upstream；用户选择的其它远程则把 `origin` 换成该远程名。
- 中文结果摘要：推送的分支、远程与目标远程分支、是否首次推送并设置了 upstream、推送的提交数或“远程已是最新”、实际命令与退出码。
- 推送失败时把 Git 原始错误关键行与中文原因报告给用户，并立即停止；不重试强制推送，不改写历史，不擅自 `git pull` / `rebase` / `reset` / `merge`。
- 不产生 Git 提交，不修改工作区文件，不执行 `git config` 或 `git remote set-url` 等修改 Git 配置的命令；不创建 PR/MR，不自动合并，不删除分支。

## 流程要点

- 先只读确认当前分支、远程、上游与待推送提交，并全部展示给用户，等待明确确认（例如回复“确认推送”）。
- 处于 detached HEAD、没有本地提交、没有远程仓库时，说明原因并停止；由你自行处理前置条件。
- 认证失败、网络错误、远程不存在或权限不足时，报告原因并停止；需要交互式凭据输入时，由你在终端自行完成认证。
- 远程拒绝（例如非快进）时，说明远程含本地没有的提交；由你手动同步与处理后再显式重新调用，不强制覆盖远程历史。

## 下一步

无。推送成功后本阶段结束；如果用户需要创建 PR/MR 或合并，请自行使用相应工具完成（第一版没有 `/acu-pr` 技能，本技能不创建 PR/MR、不自动合并、不删除分支）。推送失败时，等你解决原因后再显式调用 `/acu-push`。
