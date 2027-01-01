# GitHub API 兜底（git push / gh 不通时）

这台机器上的已知情况：`gh` CLI 通常不可用，`git push` / `git fetch` 走 `github.com:443` 会超时；`https://api.github.com` 可达（Node 20 的 `fetch` 或 Git 自带的 curl 都可以）。本文件只说明如何用 GitHub REST API 完成同一件事。

正常发布优先使用 `node scripts/release.mjs`：它已实现下面的回放算法，并把 Git blob 上传改成有界并发，避免逐提交串行等待。本参考用于理解实现或执行器不可用后的手动兜底。

## 取得凭据

```powershell
$raw = ("protocol=https`nhost=github.com`n`n" | git credential fill 2>$null)
# 从 $raw 取 username 与 password；password 就是 token
```

- 在受限沙箱里 `git credential fill` 可能报 `sh.exe … couldn't create signal pipe, Win32 error 5`，此时用更宽的权限重试这一条命令。
- 只把 `password` 放进进程环境变量 / 局部变量，绝不打印进输出、写进文件或提交。错误响应只保留前几百字，别回显请求头。
- 请求头：`Authorization: Bearer <token>`、`Accept: application/vnd.github+json`、`X-GitHub-Api-Version: 2022-11-28`、`User-Agent: dsh-agent`。JSON 请求再带 `Content-Type: application/json`。
- Base：`https://api.github.com/repos/ZhimolaoG/ai-coding-universe`。

## 同一个提交推到远端（Git Data API）

要得到与本地逐字节相同的提交 SHA，必须带上相同的 tree、parent、author/committer 与 message。步骤：

1. `BASE` 是远端已有的基准（例如 `main` 的 SHA，或本次发布分支上本地起点）。`git rev-list --reverse BASE..HEAD` 得到要推的提交（旧的在前）。
2. `parentTree` = `GET /git/commits/<BASE>` 的 `tree.sha`。
3. 对每个本地提交 `<sha>`：
   - message：`git cat-file commit <sha>`，取第一个 `\n\n` 之后的全部内容（原样）。
   - 身份与时间：`git log -1 --format=%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI <sha>`，按 NUL 拆成 author/committer 的 name、email、ISO date。
   - 变更：`git diff-tree --no-commit-id --name-status -r <sha>` 得到每条 `状态<TAB>path`（当前仓库均为 100644，无重命名）。
   - 新增/修改：`git show <sha>:<path>` 取原始字节，转 base64，`POST /git/blobs { content, encoding: "base64" }` 得到 blob sha，树条目 `{ path, mode: "100644", type: "blob", sha }`。
   - 删除：树条目 `{ path, mode: "100644", type: "blob", sha: null }`。
   - `POST /git/trees { base_tree: parentTree, tree: 条目数组 }` 得到新 tree。
   - `POST /git/commits { message, tree, parents: [parentSha], author: { name, email, date }, committer: { … } }`。
   - 正常情况下返回的 `sha` 与本地 `<sha>` 完全相等（上次 4 个提交都相等）。不相等也继续，但提醒后续引用以远端 SHA 为准。
   - `parentSha = commit.sha`，`parentTree = tree.sha`。
4. 建分支：`POST /git/refs { ref: "refs/heads/<branch>", sha: parentSha }`。分支已存在时停下（不覆盖、不 force）。
5. 核对：`GET /git/ref/heads/<branch>` 的 `object.sha` 等于本地 HEAD。可在本地执行 `git update-ref refs/remotes/origin/<branch> <sha>` 保持 tracker 一致。

（本仓库的 `.scratch/acu-owned-workflow-directory` 与 `release/0.1.1` 推送就是这样完成的；脚本的思路与上面一致。）

## 其它常用端点

| 动作 | 请求 |
|---|---|
| 读 main | `GET /git/ref/heads/main` → `object.sha` |
| 读某提交的 tree | `GET /git/commits/<sha>` → `tree.sha` |
| 创建 PR | `POST /pulls { title, head: "<分支名>", base: "main", body }` |
| 读 PR（合并性） | `GET /pulls/{n}`（`mergeable: true`、`merged`、`merge_commit_sha`） |
| 合并 PR | `PUT /pulls/{n}/merge { merge_method: "merge", commit_title, commit_message }` |
| 建 tag | `POST /git/refs { ref: "refs/tags/vX.Y.Z", sha: <main SHA> }` |
| 看 tag | `GET /git/ref/tags/vX.Y.Z` |
| 列 runs | `GET /actions/runs?per_page=20`（看 `name`、`head_branch`、`event`、`status`、`conclusion`、`html_url`、`id`） |
| 看某 run | `GET /actions/runs/{id}`；`GET /actions/runs/{id}/jobs` 可看每个 step 的结论 |
| 下载日志 | `GET /actions/runs/{id}/logs`（返回 zip；可落临时文件后用 `Expand-Archive` 解压后查 `npm error` / staged 相关行） |

## 等与核对

- 轮询间隔 10–20 秒，不要用“问用户要不要继续”代替等待。一次轮询循环里查 status，直到 `completed`。
- 新 tag 触发的 run：`event == "push"` 且 `head_branch == "vX.Y.Z"`（created_at 应在打 tag 之后）。会先跑 4 个 verify 矩阵，再跑 publish job，通常几分钟。
- 发布成功的**最终**判据是 `https://registry.npmjs.org/ai-coding-universe` 的 `dist-tags.latest === "X.Y.Z"`（Node `fetch` 可加 `cache-control: no-cache`）；registry 可能滞后几十秒到几分钟，继续轮询，不要只看 GitHub run。
- run 是 success 但 registry 长时间不变：可能是 npm 的 Staged Publishing 要求维护者在 npmjs.com 的 Staged Packages 页面用 2FA 点 Approve。把这一点明确告诉用户，不要把暂存当成已上线。
- 失败就停：保留 run URL、失败的 job / step 名与原文报错。不要同版本重发，不要 force push。
