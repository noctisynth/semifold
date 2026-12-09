# 发布引擎、模板上下文与 CI 集成

本规范定义 `PublishPlan` 执行引擎、pre-check、workspace `ReleaseContext`、分层模板作用域、release PR 预算、GitHub 统一诊断、GitHub Actions workflow outputs 以及本地 Git / 远程推送行为。

## 1. `PublishPlan` 与发布执行

- `PublishPlan` 在 publish 进程中根据当前 `WorkspaceSnapshot`、配置、显式 `PublishOptions` 与 `WorkspaceGraph` 独立构造，不依赖已消费 changeset，也不持久化历史 `ReleaseContext`。
- **Changelog 存在性门槛**：所有 package 必须存在 `<package.path>/CHANGELOG.md` 才能进入 registry preflight、发布命令或 Forge release；缺失时以 `PublishSkipReason::MissingChangelog` 跳过全流程（优先级高于 private skip）。开启 `create_forge_release = true` 时，规划阶段即读取并校验最新 changelog，解析失败直接中止计划。
- **发布策略与覆盖**：
  - 有效 `publishable`（`packages.<id>.publish` 覆盖 adapter 推导值）决定是否执行 registry preflight 与发布命令。
  - `packages.<id>.github-release` 三态策略：缺省时有效 publishable package 默认创建、private 默认不创建；显式 `true` / `false` 覆盖缺省行为，但始终受 `PublishOptions.create_forge_release = false` 全局关闭约束。
- **执行顺序与状态**：
  1. 对全部非跳过、有效 publishable 的 package 统一执行 registry preflight；任一 preflight 失败不启动任何发布命令。
  2. 按 `WorkspaceGraph` 拓扑顺序逐包执行命令、展开 asset、创建 GitHub Release 并上传 asset；任一阶段失败即停止后续 package，未执行包标记 `NotStarted`。
  3. registry 版本已存在时以 `PublishSkipReason::RegistryVersionExists` 跳过该包的 registry 命令，但**不跳过**已规划的 GitHub Release：Release 不存在时仍创建并上传本次可用 asset，已存在时报告 `ForgeDisposition::AlreadyExists` 且不补传或覆盖 asset。CLI 必须在同一包行同时呈现 registry skip 与 Forge disposition。
  4. `PublishPlan` 只保留语法与路径已校验的 `AssetDeclaration`，不在命令前展开 glob；待 package 命令成功后由 `AssetResolver` 展开为稳定排序的 `ReleaseAsset` 并经 `FileSystem` 读取上传。缺失显式 asset、glob 无匹配或读取失败均计入结构化失败，不得静默省略。
  5. 部分失败通过 `PublishExecutionError` 携带完整 `PublishReport` 返回非零退出码；不回滚已发布版本，重试依靠 registry preflight 跳过已完成包。

## 2. Typed Publish Pre-check

配置使用带 `type` 判别的强类型结构：

- **`type = "http"`**：
  - 仅 `200 OK` 视为已存在，`404 Not Found` 视为不存在，其余状态均失败。
  - 运行时注入包含当前 engine 版本与项目地址的默认 `User-Agent`；`extra-headers` 中大小写不敏感的 `User-Agent` 可覆盖默认值。
  - `retry` 为秒级延迟数组（缺省为空不重试）；对传输错误及 `408`、`425`、`429`、`500`、`502`、`503`、`504` 按序重试，响应含有效 `Retry-After` 时优先采用。
  - 最终非 `200`/`404` 错误保留 HTTP status、有效 `Retry-After`、常见 request ID 响应头及最多 4 KiB UTF-8 lossy 响应正文（超限标明截断），**严禁输出请求 headers**。
- **`type = "command"`**：
  - 在 package 工作目录运行，stdin 传入单行 JSON `PublishPackageContext` + `\n`，stdout 必须仅返回单行 `{"exists": true}` 或 `{"exists": false}`，退出码必须为 0；stderr 继承用于诊断。
  - 普通 publish 与全局 `--dry-run` 下均执行（由用户保证只读），不复用发布命令的 `stdout`/`stderr`/`dry-run` 配置。

## 3. `ReleaseContext`、分层模板作用域与分支/PR 契约

- 一次 workspace release 的事实是完整 `ReleasePlan`，不引入“主 package”或隐式 `release.version` / `release.tag`。
- `ReleasePlanContext`：
  - `packages`（`BTreeMap<PackageId, PackageReleaseContext>`）只含实际发布包；
  - `changesets` 为稳定排序的 `Vec<ChangesetId>`；
  - `common_version` 仅在非空且全部 `next_version` 相同时存在；
  - `fingerprint` 为规范化 `(PackageId, next_version)` 与已消费 `ChangesetId` 序列的 SHA-256 前 12 位小写十六进制（不含路径、时间、Git SHA 或正文）。
- **严格模板作用域（MiniJinja strict undefined）**：
  - `branches.release`、`[release].commit-message`、`[release].pull-request-title`：仅暴露 `release.*`；`common_version = None` 时引用即配置错误；渲染后校验 branch ref 非法字符，commit message 非空，PR title 非空单行。
  - version 与 changelog 包级模板：暴露 `release.*` 与 `package.*`（`package.version` 为 `package.next_version` 的兼容别名；默认 `package.tag` 为 `<manifest-name>-v<next-version>`）。
  - publish pre-check / 命令 / asset / Forge：仅暴露独立 `PublishContext` 下的 `package.*` 及可选 `repository` / `ci`，不暴露或伪造 `release.*`。
  - 严禁向任何模板暴露项目绝对路径、原始完整配置、token、环境变量或 commit author email。
- **独立发布分支强制约束**：固定 `branches.release` 及模板渲染后的最终分支都必须与 `branches.base` 不同；模板渲染结果必须在版本文件写入、分支切换或 force push 前再次校验。
- **发布 PR 正文与 65,536 字节预算**：
  - PR 正文不开放用户模板，由纯 renderer 消费 `ReleasePullRequestContext` 以 `# Releases` 开头按 `PackageId` 排序拼接各包 changelog；创建与更新共用同一 `RenderedReleasePullRequest.body`。
  - 以 **65,536 UTF-8 字节**为保守预算（确保低于 GitHub 65,536 字符上限）：预算内保持原正文逐字不变；超限时保留 `# Releases`，改为按 `PackageId` 排序的 `current → next` 摘要，并附 `rust-i18n` 本地化 `oversized_body_notice` 指引在 Files changed 查看完整变更日志。仅追加预算内完整行，不截断 Markdown 行或 Unicode 字符；提示本身异常超长时在 UTF-8 边界截断。

## 4. GitHub 操作统一诊断

- 共享不可变 `GitHubFailure` / `GitHubDiagnostic` 定义于 `crates/changelog`，经 engine 传递，由 CLI 统一本地化渲染，覆盖客户端初始化、CI PR 查询/创建/更新、status PR 文件分页与评论读写、publish Release 与附件上传、changelog PR 元数据查询。
- 展示内容包括失败操作、HTTP status、GitHub message、API validation errors、documentation URL；非 API 错误保留完整 source chain；403 提示按操作区分 PR/评论/Release 权限但不武断归因。
- 严禁输出请求头、token 或原始请求/响应 debug dump；动态文本清除控制字符并遮蔽当前 GitHub token。
- 语义边界保持不变：CI/publish 路径为致命错误，status 评论写入与 changelog PR 元数据查询为非致命降级，Release `AlreadyExists` 保持幂等。

## 5. GitHub Actions 工作流输出（Schema v1）

- 自动启用条件：仅当 `GITHUB_ACTIONS == "true"` 且 `GITHUB_OUTPUT` 存在时写入；不设额外 CLI flag，非 GitHub Actions 环境不写文件、不改变终端输出。
- Output key：`semifold-version`（`VersionWorkflowOutput`）与 `semifold-publish`（`PublishWorkflowOutput`），`schema-version = 1`；同一 major 内只允许新增可选字段，破坏性变更须升版本并保留前一版本至少一个 minor 周期。
- `smif ci` 必须委托 `version` / `publish` 既有输出路径，不复制 DTO 或写入逻辑。内置与仓库 workflow 的 Semifold step 使用稳定 ID `semifold`，并映射为 job outputs `version` 与 `publish`（见 [.github/workflows/semifold-ci.yaml](../../.github/workflows/semifold-ci.yaml)）。
- 字段采用严格 allowlist：仅暴露 `schema-version`、`dry-run`、`plan-fingerprint`、`release-branch` 及各包稳定 ID/版本/状态/`skip-reason`/`failure-stage`；禁止输出外部错误原文、header、环境变量、token、命令配置、完整配置、绝对路径或 author email。
- CLI writer 使用进程内唯一且不与 payload 冲突的 delimiter 原子追加 `name<<delimiter` 多行格式。
- **退出与写入优先级**：
  - `dry-run` 仍输出完整 DTO（`dry-run = true`）；
  - 命令成功后写入 output 失败返回非零；
  - publish 部分失败时先尽力写出完整恢复状态，再返回原 publish 错误（若写入同时失败，保留 publish 为主错误并把写入失败作 CLI warning）；
  - `ci` 在 version apply 成功后、Forge PR 操作前写出 version output，确保 PR 网络失败时后续 `always()` job 仍可读取版本事实。
- 使用内置 GitHub Actions workflow 前，仓库需在 Settings → Actions → General → Workflow permissions 启用 **Read and write permissions** 及 **Allow GitHub Actions to create and approve pull requests**。

## 6. 本地 Git（`gix`）与远程推送（`git2`）行为

- 本地操作全部基于 `gix`（无系统 Git 依赖）：
  - 严格信任校验：拒绝未经所有权或受保护 `safe.directory`（支持父目录 `/*`、精确路径、`*` 与空项重置，沿用 `gix` 官方前缀含父目录自身语义）授权的仓库；不写用户全局配置，不关闭检查。
  - 状态检查必须覆盖 staged、unstaged、删除、未跟踪与 submodule 变化，忽略 ignored 文件（不得直接用忽略 untracked 的 `gix::Repository::is_dirty()`）。
  - 历史遍历遵循 shallow 边界，按提交时间由早到晚并与第一父提交比较。
  - CI 暂存保留已有 index、应用工作区增删改并遵循忽略与属性规则，冲突或稀疏 index 暂存前显式拒绝；引用更新使用带旧值约束的事务；机器人身份仅用于 commit/reflog，不覆写仓库用户配置。
- `git2` 仅限 [crates/semifold/src/cli/ci_push.rs](../../crates/semifold/src/cli/ci_push.rs)：CI 推送路径在应用版本文件与修改引用前先执行 `PushAdapter::open` 预检；已知限制是 CI 推送仍受 libgit2 对目录通配 `safe.directory` 的限制。
