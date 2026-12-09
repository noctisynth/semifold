# 工作区图、版本规则与发布计划

本规范定义 `semifold-core` 与 `semifold-engine` 在工作区加载、依赖排序、版本计算、文件修改验证与 changeset 校验方面的现行契约。

## 1. 软件包身份与发布资格

- `PackageId` 在一份 Semifold 配置中全局唯一，运行时不隐式添加 `ecosystem:` namespace，也不从 `PackageId` 反向推导生态。
- `manifest_name` 只要求在同一生态内唯一。跨生态允许声明相同 `manifest_name` 并由用户配置的稳定 `PackageId` 区分；同一生态内出现重复 `manifest_name` 无法无歧义解析 manifest 依赖，工作区加载必须失败。
- 首次 `smif init` 遇到跨生态同名建议时，自动添加 `<ecosystem>-<manifest-name>` 前缀；若仍冲突，按稳定发现顺序追加 `-2`、`-3` 直到全局唯一。
- `PackageConfig.publish` 为可选布尔覆盖：缺省时不写入配置，沿用 ecosystem adapter 从原生 manifest 推导的 `publishable`（如 Rust `publish = false`、Node.js `private = true`）；显式 `true` / `false` 覆盖有效 `publishable`，仅控制 Semifold 是否执行 registry preflight 与发布命令，不修改原生 manifest。

## 2. `WorkspaceGraph` 与依赖传播

- `WorkspaceGraph` 合并生态 manifest 内部依赖（`DependencySource::Manifest`）与配置中显式声明的跨生态 `depends-on`（`DependencySource::Config`）。同一 package 通过两种来源指向同一目标时，图边去重但必须保留配置来源的传播语义。
- manifest 依赖只按 `(EcosystemId, manifest_name)` 在同一生态内解析，绝不跨生态按名称猜测；未匹配项视为外部依赖，未知 `depends-on` 目标或重复 `PackageId` 返回领域错误。
- `topological_order()` 生成“依赖在前、依赖方在后”的确定性拓扑序；无依赖节点按 `PackageId` 排序；存在依赖环时返回首尾相连的完整 `PackageId` 环路。
- **排序与传播分离**：
  - 所有内部依赖类别（`Runtime`、`Development`、`Build`、`Optional`、`Peer` 与 `Config`）都参与拓扑排序。
  - 首版只有 Rust `[dependencies]` 的 `Runtime` 边进入约束感知自动传播：仅当依赖的计划新版本不满足依赖方 manifest 约束时触发依赖方 `patch` bump；约束仍满足时不自动发布依赖方。
  - manifest 的 `Development`、`Build`、`Optional`、`Peer` 以及 Node.js/Python/C++ 的 manifest `Runtime` 边不自动传播（不得在 core/engine 用 `semver::VersionReq` 近似判断 npm、PEP 440 或 CMake 约束）。
  - 配置中的 `depends-on` 边无视生态与约束，依赖发生任意版本发布时触发依赖方 `patch` bump。
  - 依赖方已有显式 changeset 时保留更高 bump，同时追加 `ReleaseReason::DependencyPropagation`。

## 3. 版本通道（`ReleaseChannel`）与一次性 `channel-bump`

`ReleaseChannel::{Stable, Named(String)}` 表达发布流程状态，与 changeset/changelog 的 `tag` 完全独立（`[tags]` 只决定 changelog 分类，不影响版本通道）：

- 缺省 `channel` 与 `channel = "stable"` 均解析为 `ReleaseChannel::Stable`；`stable` 是保留字，不能作为自定义通道。
- 通道推进只依赖当前版本与当前 `channel`，不依赖已消费的历史 changeset：
  - **首次进入命名通道**：先按最高 bump（或一次性 `channel-bump`）计算下一稳定基准，再生成 `<base>-<channel>.0`。
  - **保持同一命名通道**：任意非 `Unchanged` changeset 只推进序号（如 `1.0.0-alpha.0 + major → 1.0.0-alpha.1`），不重复提升基准。
  - **切换命名通道**：保留稳定基准并将序号重置为 `.0`（如 `1.0.0-alpha.2 → 1.0.0-beta.0`）。
  - **返回 stable**：去掉 prerelease 后缀发布当前基准（如 `1.0.0-alpha.2 → 1.0.0`）。
  - **`Unchanged`**：不生成新版本。
- `channel-bump`（`preserve` | `patch` | `minor` | `major`）仅在当前为 stable 且首次进入命名通道时生效；只在 `version` 成功完成文件应用与全部 post-version 命令后从配置中消费并删除，dry-run 或任一失败路径均保留。
- 领域层使用 SemVer 形状保存过渡版本，最终文本由各生态 `EcosystemAdapter::encode_version()` 校验并编码（见 [生态适配器与插件](ecosystems-and-plugins.md#2-内置生态特有规则)）。

## 4. Rust 共享 `VersionSource`

Rust `package.version.workspace = true` 建模为 manifest 派生的共享 `VersionSource::Shared(VersionSourceId { manifest, field })`：

- 同一 `VersionSourceId` 的成员形成隐式版本组，组内显式 bump 取最高值；任意成员（含 private 成员）触发变化时，全组进入发布闭包并获得相同 `next_version`，其余成员记录共享版本原因并继续参与依赖传播。
- 同组成员的 `channel` 与 `channel-bump` 必须完全一致，否则规划失败。
- 成员 manifest 的 `version.workspace = true` 保持不变，Rust adapter 仅对根 `Cargo.toml` 的 `[workspace.package].version` 生成单点编辑并与 `workspace.dependencies` 合并为同一 `FileEdit`。
- private 成员参与版本计算但不执行外部发布（在 `PublishPlan` 中跳过 registry）。

## 5. `ReleasePlan`、`FileEdit` 与 `ReleaseApplyPlan`

- `ReleasePlan` 是 `status` 与 `version` 共享的纯领域结果：`packages` 只包含实际发布包，`versions`（`VersionMap`）包含工作区全部包的计划后版本（未发布包为当前版本），`order`、`consumed_changesets` 确定性排序。
- 每个 `FileEdit` 显式声明目标路径（项目根内规范相对 UTF-8 路径，拒绝绝对路径与 `..`）及规划时的目标状态：已有文件携带源字节的小写十六进制 SHA-256 `FileHash`，新建文件要求应用时仍不存在（不得将不存在视为空文件）。
- `prepare_release(project, release, options)` 负责校验待消费 changeset、收集可选 Git/Forge 元数据（dry-run 时 `collect_remote_metadata = false`）、渲染并校验 changelog、组装 `ReleaseApplyPlan`（含 `post_version_commands`、`changesets_to_remove`、`channel_bumps_to_consume`）。
- `FileEditExecutor` 先完成全部路径、重复目标、预期状态/hash 校验，再将全部新内容写入同目录临时文件，最后逐个 `rename` 替换。前置校验或临时文件写入任一失败时，不替换任何目标文件并尽力清理临时文件。
- **执行顺序与失败恢复**：
  1. 校验并原子替换 manifest 与 changelog；
  2. 执行 post-version 命令；
  3. 仅在全部文件与 post-version 命令均成功后，删除 changeset 并消费 `channel-bump`。
  - post-version 命令失败时保留已写入文件和全部 changeset，不尝试跨进程回滚；`ApplyReport` 返回已替换文件、失败命令和未消费 changeset 供修复后重试。

## 6. Changeset 校验契约

- CLI `commit` 与 MCP 写工具都先构造统一 `ChangesetDraft`，由应用层统一完成名称规范化、重复检查、package/tag 校验与写入。
- 磁盘加载器与创建路径执行一致校验：支持当前双 `---` 包围 YAML front matter 格式，同时兼容不含开头 `---`、仅以单 `---` 结束 front matter 的旧格式；拒绝缺失、重复或正文中的独立 `---` 分隔符。
- front matter 必须包含至少一个已配置 `PackageId`，分隔符后必须包含非空 summary；加载阶段即返回结构化错误，不延迟到规划或 changelog 渲染阶段。

## 7. 已知延期项

- `PackageReleaseState`（通过 registry package metadata 查询包是否首次发布）：当前明确延期，不得复用 publish 的“目标版本是否存在” pre-check 近似推断。新包首次引入时可将初始 manifest 版本设为 `0.0.0` 过渡。
