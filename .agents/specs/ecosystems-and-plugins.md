# 内置生态适配器与脚本插件

本规范定义 `semifold-resolver` 的 `EcosystemAdapter` 接口、四个内置生态规则、开放 `EcosystemId`、Boa JavaScript 插件沙箱运行时以及 `@semifold/plugin-sdk` 协议生成契约。

## 1. `EcosystemAdapter` 边界

- 唯一多态生态接口为 `EcosystemAdapter`：`ecosystem()`、`discover()`、`inspect()`、`encode_version()`、`plan_edits()`。
- Adapter **只能**发现包、解析原生 manifest 提取包名/版本/发布资格/内部 `ManifestDependency`、按完整 `VersionMap` 规划 `FileEdit`；**禁止**持有全局状态、决定全局排序、直接写文件、执行子进程、访问 registry/Forge 或处理 dry-run。
- `discover()` 与 `inspect()` 返回原生 `ManifestDependency`（不猜测 Semifold `PackageId`），由应用层按 `(EcosystemId, manifest_name)` 唯一映射到 `PackageId`。
- 每个生态只拥有自身原生 manifest（Rust 拥有 `Cargo.toml`，Node.js 拥有 `package.json`，Python 拥有 `pyproject.toml`/`setup.cfg`/源码版本文件，C++ 拥有 `CMakeLists.txt`/`vcpkg.json`）。跨生态动态版本来源只读不写他生态 manifest。

## 2. 内置生态特有规则

- **Rust**：
  - 使用保格式 TOML 编辑器；一次批量 `plan_edits` 合并成员 `dependencies`、`dev-dependencies`、`build-dependencies`、根 `workspace.dependencies` 以及共享 `[workspace.package].version` 编辑，同一路径只生成一个 `FileEdit`，与输入顺序无关。
  - 依赖别名按 `package` 字段解析；`workspace = true` 仅更新根 `workspace.dependencies`；仅当目标包版本发生变化时才重写依赖约束；虚拟 workspace 根无归属包时使用 `EditSource::WorkspaceDependencies`。
  - 命名通道直接编码为标准 SemVer。
- **Node.js**：
  - 缺失 `version` 视作 `0.0.0`，写入时插入 `version`；显式但无效的 `version` 报错。
  - 更新 `dependencies`、`devDependencies`、`peerDependencies`、`optionalDependencies`。
  - `package.json` 经 `serde_json` + `preserve_order` 规范化输出（保持键序、标准缩进、末尾单换行），不维护自定义字节级 JSON 扫描器。
  - 命名通道直接编码为标准 SemVer。
- **Python**：
  - 支持 PEP 621、Poetry、Hatch、`setup.cfg` 与源码版本文件；动态版本可只读 `Cargo.toml`，禁止写入 `Cargo.toml`。
  - `encode_version()` 将 `alpha.N`、`beta.N`、`rc.N`、`post.N` 分别映射为 PEP 440 的 `aN`、`bN`、`rcN`、`.postN`（并在 `inspect` 时双向还原）；其他命名通道在规划阶段失败。
- **C++**：
  - 递归跟随项目根内各 `CMakeLists.txt` 的字面量 `add_subdirectory(path)`（不解析变量或 generator expression），每个可达的 `project(... VERSION ...)` 目录发现为 package，指向项目根外的路径报错。
  - 以自身 `project` 名作为首参调用 `target_link_libraries(...)` 且后续参数命中同工作区另一 `project` 名时建立内部依赖边（仅参与排序）。
  - 同步规划 `CMakeLists.txt` 与可选 `vcpkg.json` 的 `FileEdit`；拒绝命名通道（CMake `project(VERSION)` 仅接受稳定数字版本）。

## 3. 开放 `EcosystemId` 与插件注册

- 四个内置生态固定 canonical ID 为 `rust`、`nodejs`、`python`、`cpp`，注册表拒绝重复 ID 或覆盖内置 ID。
- 动态 `EcosystemId` 格式：小写 ASCII 点分段，每段以字母开头、以字母或数字结尾、中间允许数字和连字符，总长不超过 128 字节。
- 首版仅加载仓库内、相对项目根的单文件 `.js` ESM 插件（不支持 URL、registry 或运行时下载），配置格式：

```toml
[plugins."com.example.engine"]
path = "plugins/engine.js"
# sha256 = "可选 64 位小写十六进制摘要"
allowed-origins = ["https://api.example.com"]
```

- 配置了 `sha256` 时加载前严格校验摘要；未配置时仍计算并记录本次摘要，以仓库 commit 作为内容边界。未注册 adapter 的动态 ID 必须返回明确错误，不得回退内置生态。

## 4. Boa 插件运行时、协议与安全边界

- **运行时**：纯 Rust 嵌入式 Boa 执行单文件 ESM；使用拒绝所有 `import` 的 module loader（不内置 TypeScript 转译，不支持 Lua）。插件命名导出 `metadata` 对象，默认导出同步或异步函数 `(request, host) => response`。
- **协议（Schema v1）**：Host 与插件仅交换 UTF-8 JSON（kebab-case 字段，`schema-version = 1`），覆盖 `discover`、`inspect`、`plan-edits` 与结构化诊断；首版插件包版本模型限定为严格 SemVer。同一 schema 仅允许新增可选字段，破坏性改动须提升 `schema-version`。
- **Host Capability 沙箱**：
  - 无任意文件系统、环境变量、子进程或宿主凭据访问。读取 `metadata` 时不创建文件 capability 且禁用网络。
  - 每次 operation 创建并冻结独立 `host` 对象，仅注入 `listFiles(pattern)`、`readText(path)` 与受控 `fetch`。调用时只传递 `project-root = "."`，并由 adapter 校验调用方项目根与绑定根一致。
  - 文件路径必须为 `/` 分隔的规范相对路径（拒绝绝对路径、反斜杠、`.`、`..` 与逃逸项目根的符号链接）；`listFiles` 只接受与 `metadata.read-patterns` 逐字相同的 glob（不隐式匹配 `.` 开头分段），结果去重按 UTF-8 字典序排序；`readText` 只接受命中已声明 glob 的普通文件。
  - 网络默认拒绝，仅允许配置中显式声明的精确 HTTPS origin；禁用自动重定向和 ambient proxy，初始 URL 与每次重定向均校验协议、origin 和自定义 DNS 公网地址（防 DNS rebinding 与私网访问）；跨 origin 重定向移除 `authorization`、`cookie`、`proxy-authorization` 头。
- **固定资源预算（首版不可配置）**：
  - 源文件 ≤ 1 MiB；每次 operation 使用全新 Boa Context，循环上限 `10,000,000`、递归深度上限 `256` + VM stack limit；
  - 单文件读取 ≤ 4 MiB，`readText` 单次 operation 累计 ≤ 32 MiB，`listFiles` 累计 ≤ 10,000 路径；
  - 单次网络请求超时 10s、请求体/响应体各 ≤ 8 MiB、最多 5 次重定向；单次 operation 最多 8 请求、4 并发、请求/响应体各累计 ≤ 32 MiB（每次重定向计入）；
  - 载荷与诊断同样限额，任何超限转为结构化插件诊断且不复用失败 Context；host 对返回的路径、符号链接、重复目标和流式 SHA-256 哈希执行与内置 adapter 相同的最终校验。
  - 已知限制：Boa 暂无 QuickJS 级硬内存上限，允许未审查第三方插件前须迁至独立进程隔离。

## 5. `@semifold/plugin-sdk` 与协议类型生成

- `@semifold/plugin-sdk`（[packages/plugin-sdk](../../packages/plugin-sdk)）是 ESM-only、零运行时依赖的独立 npm 包；以 ES2022 为目标，编译与类型测试环境仅加载 ECMAScript 标准库，**严禁引入 DOM 或 Node.js ambient 类型**，只为 Boa 实际支持的 `PluginHostV1`、`fetch` 与 `URL` 子集声明类型。
- **Rust 为唯一协议真值**：`src/generated/protocol.ts` 必须通过 `semifold-resolver` 的 `ts-rs` 生成器导出并经固定版本 Biome 格式化；公共只读与 operation-specific 类型通过 TypeScript 类型运算从 raw wire layer 派生，保持 `schema-version: 1` 字面量与 kebab-case 字段。
- 生成、漂移校验与测试命令见 [packages/plugin-sdk/package.json](../../packages/plugin-sdk/package.json) 与 [.github/workflows/unit-test.yaml](../../.github/workflows/unit-test.yaml)；`prepack` 从受控源码重建 `dist`，不得调用 Cargo。
- 配套 Vite 单文件 ESM bundler 尚未实现（追踪见 [plugin-vite-bundler.md](../todos/plugin-vite-bundler.md)），文档与 SDK 不得宣称其已可用。
