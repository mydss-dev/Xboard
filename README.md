# XBoard Shadcn Admin

基于 Shadcn Admin 的独立管理前端，沿用现有 XBoard API。保留黑白灰、细边框、统一圆角和响应式布局，新旧管理端并行。

**当前任务：整理与打磨。** 原管理端迁移13项已收拢；本轮集中改善折叠侧栏、手机编辑体验、状态提示、奖励摘要与文档导航。539项测试/37文件、TypeScript/Vite构建及针对性交互复验通过。正式生产尚未切换。

## 从这里开始

- [文档导航](docs/README.md)：当前状态、维护约定与历史归档。
- [本轮打磨记录](docs/polish-review.md)：Gemini设计审阅、工程取舍和验证结果。
- [侧栏功能核对](docs/sidebar-audit.md)：23项用途、原位置和收拢方式。
- [13项迁移完成清单](docs/remaining-work.md) / [v24验收报告](docs/phase-twenty-four.md)：迁移基线529项测试、11组隔离API与69次页面回归。
- [接口与维护边界](docs/contracts.md) / [独立留档](docs/deferred-maintenance.md)：后端、Node、外部送达与正式部署事项。

历史阶段完整保留在[文档归档索引](docs/README.md#历史阶段归档)，历史待验以当前完成清单为准。

## 本地运行

使用 Node 24（本次验证24.18.1）及npm：

```powershell
npm ci
npm run dev
```

访问 `http://127.0.0.1:5173`，服务只监听本机回环地址。前端可以独立启动；登录与业务数据需要可访问的XBoard后端。

```powershell
npm test
npm run build
npm run preview
```

构建输出为 `dist/`，本地预览默认使用 `http://127.0.0.1:4173`。静态托管需要将非资源路径回退到 `index.html`。已有Pages项目的自动构建面向旧编译产物，本分支预览使用已核验的 `dist/` 直接上传；后续更新同样需要核对实际发布产物。全局构建配置和生产部署保持原状，具体提交、预览地址和归档哈希见该次交付manifest。

## 连接与保存约定

`public/settings.js` 只包含可公开的连接配置，当前默认连接 `https://api-xiao.top`。登录页可更改API域名和管理安全路径。禁止在源码、设置文件和构建变量中填写密码或令牌。

会话只保存在当前标签页的sessionStorage。恢复会话会验证实际管理权限；菜单显示不构成权限控制。退出清除本地会话和查询缓存，后端未提供单独撤销当前会话的端点。

保存必须保留未展示的高级字段，执行并发检查和写后读回。结果未知时禁止盲目重试。真实环境与隔离fixture的证据分别记录；测试通过不代表真实邮件送达、财务回调、Node握手或生产插件钩子均已验收。

节点保留结构化字段与完整JSON编辑器；路由沿用原匹配规则和手工目标标签，自动出口增强仍属于另一方案。后端内置主题是用户端兼容入口，不用于更改此独立管理端的外观。

## 结构与维护

| 目录 | 职责 |
| --- | --- |
| `src/api` | 连接校验、认证、响应解析、错误及分页 |
| `src/app` | 会话生命周期、导航与布局 |
| `src/domain` | 单位、字段保留、并发与读回核对 |
| `src/features` | 业务页面与表单 |
| `src/components/ui` | 上游基础组件，升级时人工核对差异 |
| `tests` | 接口边界、单位及字段保留回归 |
| `docs` | 当前入口、契约与历史证据 |

依赖版本固定并提交lockfile，路由按模块分包。仓库CI运行测试与构建，Pages集成会另外触发分支发布；其成功状态不能代替托管文件核验。API失败不回退为演示数据。

生成源码路由清单时提供后端只读克隆路径：

```powershell
node scripts/inventory.mjs C:/path/to/Xboard
```

[API清单](docs/api-inventory.md)记录参考后端版本，实际部署可用性须单独验证。许可证和来源说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [LICENSE](LICENSE)。
