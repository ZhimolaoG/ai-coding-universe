# /acu-commit 归档与提交

> 入口技能 `acu-commit`，**仅由用户显式调用**。技能文件：`skills/acu-commit/SKILL.md`。

## 用途

审核通过后，用 `acu archive <change-id>` 把整个变更目录**原样移入归档**；不合并、不改写 Spec，不创建或修改主规格。随后在用户明确确认提交说明与文件清单后创建一个本地 Git 提交。它不自动推送，也不自动调用 `/acu-push`；没有独立的 `/acu-archive` 技能。

## 前置条件

- `review.md` 有效、结论为「通过」且阻塞项为「无」。
- 重新调用 `acu verification --change <change-id> --json`：`currentlyVerified` 为 true 且 `verificationBlocks` 为空；审核报告中的验证项状态与当前证据编号仍一致。
- 每次变更都要求 `spec.md` 与 `tasks.md`；任务全部 `[x]` 且有真实证据。缺陷修复时 `diagnosis.md` 必须有效且状态为 `已修复`。
- 没有未决迁移、最终检查（已配置命令与 `acu validate`）通过，并且当前目录是 Git 仓库。
- 任一前置不满足就停止，不归档、不暂存、不提交。

## 典型输出

- 先解析本地 CLI，再运行 `acu archive <change-id>`；只有本地入口不存在时才回退 `npx --yes ai-coding-universe archive <change-id>`。它校验审核、任务、本次 Spec 与缺陷诊断（若适用），然后把 `acu/changes/<change-id>/` 原样移到 `acu/archive/<change-id>/`。
- `--json` 成功输出只包含 `version`、`ok`、`changeId`、`archivedTo`，不再声明能力或主规格。
- 归档后确认活跃目录消失、归档里 `spec.md` 逐字节不变、没有新建或修改 `acu/specs/`。
- 用户明确确认后，按精确文件清单执行 `git add -- <路径...>`（归档移动用显式路径的 `git add -A -- acu/changes/<id> acu/archive/<id>`）与一次 `git commit`。只提交本次相关文件；无关改动不暂存、不提交、不回退。
- 默认一次变更一个提交；只提交本地，不执行 `git push`，不自动调用 `/acu-push`。

## 下一步

本地提交完成后，建议由用户另行显式调用 `/acu-push`（是否推送由用户决定）。前置失败时按诊断回到相应阶段。
