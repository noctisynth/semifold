# 配套 Vite 插件打包与构建期检查

对应规范：[生态适配器与插件](../specs/ecosystems-and-plugins.md#5-semifoldplugin-sdk-与协议类型生成)

## 未完成项

- [ ] 实现面向生态插件作者的配套 Vite 插件，将 TypeScript/ESM 源码打包为单文件无 `import` 的 ESM 产物（适配 Boa 运行时 loader）。
- [ ] 在构建期检查并拒绝残留 `import`、Node.js builtin、动态 module 加载以及 Boa 运行时不支持的 Web API（作为开发期反馈，不替代 Rust host 运行时校验）。
- [ ] 为 Vite 插件补齐单文件输出、拒绝非法能力与端到端 Boa 加载测试，并接入发布与双语插件文档。

## 当前约束

- 本能力完成并发布前，公开文档和 `@semifold/plugin-sdk` 只能要求作者自行产出无 runtime `import` 的单文件 ESM，不得展示尚不存在的 Vite 命令或 package。
