# Semifold 项目上下文

本文件面向修改 Semifold 仓库的协作者与 Agent。使用 Semifold CLI 的终端用户指南见 [skills/semifold/SKILL.md](skills/semifold/SKILL.md) 与 [docs/content/docs/zh/agents.mdx](docs/content/docs/zh/agents.mdx)。

## 主题导航

| 主题 | 文档 | 涵盖关键词 |
| --- | --- | --- |
| 架构与模块边界 | [.agents/ARCHITECTURE.md](.agents/ARCHITECTURE.md) | crate 分层、依赖方向、上下文不变量、Git 边界、错误边界、CI 与检查脚本 |
| 工作区与版本规划 | [.agents/specs/release-planning.md](.agents/specs/release-planning.md) | `PackageId`、`WorkspaceGraph`、拓扑排序、版本通道、`depends-on`、共享 `VersionSource`、`ReleasePlan`、`FileEdit`、changeset 校验 |
| 配置管理与初始化 | [.agents/specs/config-management.md](.agents/specs/config-management.md) | TOML / kebab-case 契约、`init`、`config sync`、`config migrate`、`config channel`、`toml_edit` |
| 发布引擎与 CI 集成 | [.agents/specs/publishing-and-ci.md](.agents/specs/publishing-and-ci.md) | `PublishPlan`、pre-check、Forge/asset、`ReleaseContext`、模板作用域、release branch/PR 预算、GitHub 诊断、workflow outputs |
| 变更日志 | [.agents/specs/changelog.md](.agents/specs/changelog.md) | `ChangelogContext`、`[changelog]` 两阶段模板、`summary_paragraphs`、`Dependencies` 区段、release marker |
| 生态适配器与插件 | [.agents/specs/ecosystems-and-plugins.md](.agents/specs/ecosystems-and-plugins.md) | `EcosystemAdapter`、Rust/Node/Python/C++ 规则、`EcosystemId`、Boa 插件运行时、schema v1、`@semifold/plugin-sdk`、`ts-rs` |
| CLI、MCP、Skill 与分发 | [.agents/specs/cli-and-distribution.md](.agents/specs/cli-and-distribution.md) | `Terminal`、进度与配色、`--dry-run`、无 `--non-interactive` 交互契约、PR comment、MCP CRUD、离线 `skill`、N-API / `@semifold/cli`、安装脚本 |
| 双语文档站与 Agent 入口 | [.agents/specs/documentation.md](.agents/specs/documentation.md) | Fumadocs 静态导出、`en`/`zh` 路由与术语规范、`/llms.txt`、`/markdown/`、`agent-tasks` 单源生成与校验 |
| 进行中待办 | [.agents/todos/](.agents/todos/) | 当前未完成专题、阻塞点与下一步（专题完成后直接删除对应文件） |

## 仓库硬规则

- **规范先行与上下文同步**：修改行为、契约、文档结构或架构前，先核对对应规范；目标设计变化、任务中确立新约定、或核对源码发现规范偏差时，必须在同一任务内原地更新 `.agents/specs/`、`.agents/ARCHITECTURE.md` 与 `.agents/todos/`（专题全部完成后直接删除对应待办文件）。完成任务时，明确说明本次方案相对既有设计的变动。
- **改动边界**：未经用户明确要求，不直接修改代码或配置文件；领域设计、接口与测试策略优先于副作用实现。
- **禁止手改 `Cargo.toml`**：增删依赖、crate、workspace member 或元数据必须使用 Cargo CLI（`cargo add` / `cargo remove` / `cargo new` / `cargo init`）。CLI 无法表达或失败时立即停止并向用户确认。
- **生产代码不 panic**：外部输入、文件系统、配置与领域查询失败必须返回可处理错误。禁止在生产 Rust 代码中新增 `unwrap()`、`panic!()` 或未经校验的索引/切片；仅可在类型、构造器或同一函数内穷尽分支已证明的内部不变量处使用 `expect()` 并写明该不变量。不恢复全局可变 `Context`。
- **CLI 国际化**：所有面向用户的 CLI 文案（命令描述、flag help、成功/错误/状态输出和交互提示）必须经 `rust-i18n` 的 `t!` 宏提供，并同步更新 [en.toml](crates/semifold/locales/en.toml) 与 [zh.toml](crates/semifold/locales/zh.toml)，保持两国 key 集合完全一致。
- **文档与 Skill 同步**：改动影响用户可见行为、配置契约、CLI/API、工作流、示例或架构说明时，在同一任务中同步更新 `docs/content/docs/en` 与 `docs/content/docs/zh`（不依赖英文 fallback，不编辑旧 `docs/docs`）；若不影响，在最终总结中明确说明原因。版本相关 Agent 任务指南只编辑 `docs/content/docs/{en,zh}/agent-tasks/*.mdx`，随后在 `docs/` 运行 `bun run generate:skill` 并提交同步产物，不手改生成内容。含静态构建的 `bun run docs:check` 仅在用户允许本地构建时运行，否则只跑无构建校验并交由 CI。
- **Changeset 规则**：影响任一已发布 package 的功能、修复、重构、依赖或测试能力变更，必须在 `.changes/` 新增独立 changeset（纯文档或不影响 package 的仓库维护除外），使用 `.changes/config.toml` 中已配置的 package ID，默认一个独立任务一个 changeset、不复用已有任务的 changeset；生成后用 `cargo run -p semifold --bin smif -- status` 校验解析与发布计划。
