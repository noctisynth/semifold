# `@semifold/cli` 六平台实装一致性核验

对应规范：[CLI、MCP、技能发现与分发](../specs/cli-and-distribution.md#7-n-apisemifoldcli与官网安装脚本)

## 未完成项

- [ ] 在全部六个支持 target（`aarch64-apple-darwin`、`x86_64-apple-darwin`、`aarch64-unknown-linux-gnu`、`x86_64-unknown-linux-gnu`、`aarch64-pc-windows-msvc`、`x86_64-pc-windows-msvc`）上核验 `npm install --global @semifold/cli` 安装唯一匹配的 N-API 平台包，且 `smif` / `semifold` 命令行为与独立原生二进制一致。

## 说明

- 本地验证只能覆盖当前宿主机；其余平台依赖真实发布包或 CI 目标矩阵 runner 核验。
- 完成全部六个平台核验后，可将平台实测结论归档至 `.agents/evidence/`（如有离线测试无法覆盖的环境边界），并直接删除本待办文件。
