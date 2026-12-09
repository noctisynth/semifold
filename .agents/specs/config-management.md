# 配置管理与初始化

本规范定义 Semifold 配置文件契约、`smif init` 以及 `smif config`（`sync`、`migrate`、`channel`）的行为与校验边界。

## 1. 配置文件与字段契约

- Semifold 运行时与配置命令仅支持 TOML（`.changes/config.toml` 或 `.changesets/config.toml`）。发现 `config.json` 时返回明确错误 `UnsupportedConfigFormat`，提示迁移为 TOML（生态 manifest 如 `package.json`、`vcpkg.json` 不受此限）。
- 所有 TOML 配置字段统一使用 **kebab-case**（如 `dry-run`、`extra-env`、`extra-headers`、`pre-check`、`post-version`、`channel-bump`、`depends-on`、`changeset-template`、`github-release`、`allowed-origins`），**不为 snake_case 提供 serde alias**。
- `Project::load()` 严格返回结构化 `ProjectLoadError`（仓库未找到、changeset 目录缺失、配置缺失、`NonUtf8Path`、配置无效、打开仓库失败），禁止以 `.ok()` 吞错或做 lossy UTF-8 路径转换。`init` 使用独立的 `ProjectLocation` 发现结果。
- 路径规范化由共享 `PackagePathNormalizer` 完成：以项目根为基准，词法消解 `.`/`..`，使用 `/` 分隔符（根目录记为 `.`），并检查最深已存在祖先路径解析符号链接后未逃逸项目根；允许规范化尚不存在的 missing 路径。

## 2. `smif init`

- `init` 只负责首次创建配置与可选 GitHub Actions workflow，与 `config sync` 共享 `PackageDiscoveryService`、resolver registry、路径规范化与默认 package 生成逻辑；`init --force` 仅作显式重初始化，不作为日常同步手段。
- 生成配置时：
  - 为 Rust resolver 默认写入 `post-version` 命令 `cargo generate-lockfile`（`dry-run = true`），不附加 `--offline`；
  - 为 HTTP pre-check resolver 显式写入 `retry = [2, 5, 15, 30]`，不将运行时默认 `User-Agent` 固化到配置；
  - 显式写入与运行时 fallback 同源的默认 `[changelog]` `template` 与 `changeset-template`；
  - 不为表达默认值写入 `[release]` 分区；
  - 固定 `branches.release` 必须与 `branches.base` 不同，否则在写入任何文件前拒绝。
- `init` 通过 `SemifoldService::plan_init()` 生成不可变 `InitPlan`，再由 `apply_init()` 写入；全局 `--dry-run` 只规划不写入。

## 3. `smif config sync`

- 支持 `--check`（存在任何差异返回非零且不写文件）、`--prune`（显式删除缺失 package）、可重复的 `--resolver <id>`（须为已启用 resolver 的子集，否则返回 `ResolverNotEnabled`）。
- 与全局 `--dry-run` 的区别：`--dry-run` 输出完整 `ConfigSyncPlan` 但不写文件且退出码不表示漂移；`--check` 将漂移视为非零失败。
- **包匹配顺序**（纯领域服务 `ConfigSyncPlanner`）：
  1. 先检测同一生态内的重复 discovery 建议，直接标为 `AmbiguousMatch`；
  2. 匹配相同 `EcosystemId` 与相同规范化 path：默认建议唯一且 ID 不同则判为 `renamed`，跨生态复用同一默认建议时保留已配置 `PackageId`；
  3. 检查剩余未匹配 discovery 建议的全局唯一性，竞争或已被占用时标为 `AmbiguousMatch`；
  4. 剩余项按相同 `PackageId` 与 `EcosystemId` 匹配不同 path，判为 `moved`；
  5. 同路径或同 `PackageId` 的生态变更判为 `ResolverChanged` 冲突，不自动覆盖；
  6. 剩余 discovery 为 `added`，剩余配置为 `missing`。
- **变更与删除保护**：
  - `added` 仅写入最小默认字段（`path`、`resolver`），省略 `channel`、`publish`、`assets`、`depends-on`，按 `PackageId` 排序追加且不重排已有条目；
  - `renamed` 与 `moved` 保留原 table 的 `channel`、`publish`、`github-release`、`assets`、`depends-on`、未知字段及注释；若未消费 changeset 引用旧 `PackageId`，生成 warning 但不自动改写 changeset；
  - 只有**完整扫描成功**、未使用 `--resolver` 排除任何生态、无冲突且显式传入 `--prune` 时才允许删除 `missing` package；discovery 任一生态失败即整体报错，不产生部分快照；
  - 存在任何冲突时拒绝写入。
- **保格式编辑（`TomlConfigEditor`）**：修改前反序列化校验 `Config`，使用 `toml_edit::DocumentMut` 仅做局部修改，修改后再次反序列化校验 `Config`，内容无变化时不写文件，有变化时临时文件 + `rename` 原子写回。重复执行必须幂等。

## 4. `smif config migrate`

- `config migrate`（含 `--check`）是配置引导命令：在严格 `Project::load()` 之前直接读取原始 TOML 生成迁移计划、对目标内容执行严格 `Config` 校验并原子写回，不执行 workspace discovery。
- 迁移项包括：
  - `version-mode = "semantic"` 删除旧字段（不写入 `channel = "stable"`）；`version-mode = { pre-release = { tag = "X" } }` 转为 `channel = "X"`；与 `channel` 共存时报错冲突；
  - 已知 snake_case 键原位重命名为 kebab-case（`version_mode`、`channel_bump`、`depends_on`、`pre_check`、`post_version`、`extra_headers`、`extra_env`、`dry_run`），新旧共存时报错冲突；
  - 仅含 `url` 且缺少 `type` 的旧 `[resolver.*.pre-check]` 补充 `type = "http"`。
- 普通命令严格加载 TOML 收到 `ResolveError::InvalidConfig` 时，保留完整底层 TOML 行列与源码诊断，并另起一行以 `✘` 开头追加本地化建议提示先尝试 `smif config migrate`；JSON、配置缺失、I/O 错误与 `config migrate` 自身不附加该建议。

## 5. `smif config channel`

- `smif config channel set <channel> (--package <PackageId>... | --all) [--bump preserve|patch|minor|major] [--check]`
- `smif config channel clear (--package <PackageId>... | --all) [--check]`
- `set` 拒绝空值与保留字 `stable`（恢复 stable 必须用 `clear`）；`--package` 与 `--all` 互斥，未知 package 直接报错。
- `--bump` 仅写入本次实际切换 channel 的目标 package（已处于目标 channel 的 package 不因此改变）；`clear` 删除 `channel` 及未消费的 `channel-bump`。
- 均使用 `toml_edit::DocumentMut` 局部修改与原子写回，无变化时不写文件，重复执行幂等。
- **Node.js dist-tag 警告**：当 `channel set` 的实际目标包含使用内置 `nodejs` resolver 的 package，且其 `npm publish` 命令未显式携带 `--tag` / `--tag=<value>` 时，CLI 发出诊断警告提示补充 dist-tag（`--check` 与 `--dry-run` 下同样触发），但不自动改写共享 resolver 命令。
