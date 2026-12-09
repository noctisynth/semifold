# Semifold 架构与模块边界

## 模块与依赖方向

Rust workspace 配置见 [Cargo.toml](../Cargo.toml)，JavaScript workspace（Bun canary + `bun.lock`）配置见 [package.json](../package.json)。

| 模块 | 路径 | 职责 | 依赖方向与约束 |
| --- | --- | --- | --- |
| `semifold-core` | [crates/semifold-core](../crates/semifold-core) | 跨生态工作区图、版本规划、不可变 release/changelog 上下文、config sync 规划与 `FileEdit` 领域模型 | 纯领域层；禁止依赖 `gix`、`git2`、`reqwest`、`octocrab`、`clap`、`inquire`、真实文件系统与子进程 |
| `semifold-resolver` | [crates/resolver](../crates/resolver) | 内置生态适配器（Rust/Node.js/Python/C++）、配置与 changeset 解析、Boa JS 插件协议与沙箱运行时 | 依赖 `semifold-core`；禁止执行发布命令、直接写版本文件、访问 Forge 或持有全局状态 |
| `semifold-changelog` | [crates/changelog](../crates/changelog) | Git/GitHub 变更元数据收集、`GitHubFailure`/`GitHubDiagnostic` 诊断模型与 MiniJinja changelog 渲染 | 依赖 `semifold-core`、`semifold-resolver`；本地 Git 使用 `gix` |
| `semifold-engine` | [crates/semifold-engine](../crates/semifold-engine) | 应用服务 `SemifoldService`、项目加载、`toml_edit` 配置编辑、`FileEditExecutor`、发布引擎、本地 Git 与 workflow output DTO | 编排 core/resolver/changelog，通过 port 隔离外部副作用；禁止包含终端着色和本地化文案 |
| `semifold` | [crates/semifold](../crates/semifold) | `smif`/`semifold` CLI 参数解析、`Terminal` 渲染、`rust-i18n`、交互回退、CI 编排与远程推送、MCP server、离线 `skill` 发现 | 最外层入口；禁止包含版本计算或 manifest 文件操作 |
| `semifold-napi` | [crates/semifold-napi](../crates/semifold-napi) | 向 Node.js 暴露 CLI 参数入口与退出码的 N-API 8 薄适配层（`publish = false`） | 仅转发参数给 `semifold` CLI runner；不复制渲染、配置或业务编排 |
| `@semifold/cli` | [packages/cli](../packages/cli) | npm 公开 CLI wrapper（`smif`/`semifold` bin）与 napi-rs loader | 通过 `depends-on = ["semifold"]` 保持版本同步；不提交临时平台包 `npm/` |
| `@semifold/plugin-sdk` | [packages/plugin-sdk](../packages/plugin-sdk) | 插件 schema v1 TypeScript 类型与构造辅助函数（ESM-only，零运行时依赖） | wire types 由 `semifold-resolver` 经 `ts-rs` + Biome 自动生成，禁止手写漂移 |
| `@semifold/docs` | [docs](../docs) | Next.js 16 + Fumadocs 静态双语文档站与 Agent 任务指南单源 | `docs/content/docs/{en,zh}/agent-tasks/*.mdx` 经 `generate-skill.mjs` 生成 `crates/semifold/assets/skill/` 与 locale 标记区块 |
| Semifold Skill | [skills/semifold/SKILL.md](../skills/semifold/SKILL.md) | 面向使用者的单文件发现入口（仅保留 `skill list/get` 发现协议） | 不承载仓库贡献规则，不附带旁路 references |

## 核心架构不变量

### Plan → Validate → Apply

- 所有写文件与外部发布必须先构建不可变、可序列化的计划（`ReleasePlan`、`ReleaseApplyPlan`、`ConfigSyncPlan`、`PublishPlan`、`InitPlan`），校验通过后再应用。
- `status` 与 `version` 消费同一个 `ReleasePlan`；`publish` 从当前 workspace、配置与 `WorkspaceGraph` 独立重建 `PublishPlan`，不持久化或反推历史 `ReleaseContext`。
- `dry-run` 是执行器策略而非散落在各层的条件分支（细节见 [CLI、MCP、Skill 与分发](specs/cli-and-distribution.md#2-全局---dry-run)）。

### 不可变按作用域上下文

系统禁止恢复全局可变 `Context` 或 `RefCell` 版本缓存。所有渲染与编排使用按场景构造的不可变快照：

- `ReleaseContext`（workspace 级计划事实、repository/CI 快照，定义于 `crates/semifold-core/src/release_context.rs`）
- `ReleasePackageContext`（version/changelog 包级视图）
- `ChangelogContext`（单包 changelog 聚合输入）
- `PublishContext`（publish 阶段从当前 manifest 重建的包级视图，定义于 `crates/semifold-engine/src/publish_plan.rs`）

上述上下文均不持有 Git 句柄、HTTP/Forge 客户端、文件系统句柄、token、完整配置或项目绝对路径。

### 本地 Git 与远程推送边界

- **本地 Git 统一使用 `gix`**（[crates/semifold-engine/src/git.rs](../crates/semifold-engine/src/git.rs) 与 [crates/changelog/src/utils.rs](../crates/changelog/src/utils.rs)）：覆盖仓库发现、worktree 定位、状态检查、changeset 历史、引用校验、暂存与提交创建；采用严格信任策略，显式校验所有权与受保护 `safe.directory` 配置，不因 `gix` 默认 reduced trust 而跳过信任校验。
- **`git2` 仅允许存在于 [crates/semifold/src/cli/ci_push.rs](../crates/semifold/src/cli/ci_push.rs)**：封装 CI 远程 `origin` 查找、token 认证与强制推送；禁止向本地操作暴露 `git2` 句柄，禁止修改全局 Git 配置或关闭所有权检查。

### 错误、Panic 与国际化边界

- 分层错误：`DomainError`（core）→ `AdapterError`（resolver）→ `AppError`（engine）→ `anyhow`（仅 CLI 最外层）。
- 生产代码禁止 `unwrap()`、`panic!()` 与未校验索引/切片；workspace clippy 配置见 [Cargo.toml](../Cargo.toml)。
- `rust-i18n` 与终端着色只存在于 `crates/semifold`，禁止渗入 core、resolver、changelog 或 engine。

## 验证与 CI 入口

权威命令以脚本和 workflow 为准，不在此重复抄录版本号或参数细节：

- Rust、插件 SDK、npm CLI 与 Agent 文档无构建检查：[.github/workflows/unit-test.yaml](../.github/workflows/unit-test.yaml)
- 六平台二进制、N-API 组装与自动发布流水线：[.github/workflows/semifold-ci.yaml](../.github/workflows/semifold-ci.yaml)
- 文档站完整构建与部署：[.github/workflows/docs-deploy.yaml](../.github/workflows/docs-deploy.yaml)
- 本地 hooks（typos、cargo fmt）：[.pre-commit-config.yaml](../.pre-commit-config.yaml)
- JS workspace 与子包脚本：[package.json](../package.json)、[docs/package.json](../docs/package.json)、[packages/cli/package.json](../packages/cli/package.json)、[packages/plugin-sdk/package.json](../packages/plugin-sdk/package.json)
