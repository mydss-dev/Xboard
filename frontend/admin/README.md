# XBoard Shadcn Admin

基于 Shadcn Admin 的独立管理前端，沿用现有 XBoard API。保留黑白灰、细边框、统一圆角和响应式布局，新旧管理端并行。

**当前版本：原版业务对照及界面修正后的发布版本。** 各组验证范围见[当前核查总览](docs/current-audit.md)。最近测试为62文件987项，历史v24结论不代表当前全站所有字段均已核验。真实后台业务验收使用只读查询，写流程使用隔离数据；当前发布流程见[Cloudflare发布说明](docs/production-deployment.md)。

固定源码与静态站点交付包的校验、独立预览和源码复现方法见[交付说明](docs/delivery.md)。

## 从这里开始

当前菜单见[侧栏分类](docs/sidebar-navigation.md)，按当前页面展开并保留手动偏好。

- [文档导航](docs/README.md)：当前状态、维护约定与历史归档。
- [本轮打磨记录](docs/polish-review.md)：Gemini设计审阅、工程取舍和验证结果。
- [侧栏功能核对](docs/sidebar-audit.md)：23项用途、原位置和收拢方式。
- [当前核查总览](docs/current-audit.md) / [实页纠偏记录](docs/original-live-audit.md)：各组修复、当前证据与未覆盖范围。
- [历史13项清单](docs/remaining-work.md) / [v24验收报告](docs/phase-twenty-four.md)：保留当时的迁移基线，不作为当前全站认证。
- [接口与维护边界](docs/contracts.md) / [独立留档](docs/deferred-maintenance.md)：后端、Node、外部送达与正式部署事项。

历史阶段完整保留在[文档归档索引](docs/README.md#历史阶段归档)，状态以当前核查总览及各组最新报告为准。

## 本地运行

使用 Node 24（本次验证24.18.1）及npm：

```powershell
npm ci
Copy-Item .env.example .env.local
# Edit .env.local with local connection and brand values.
npm run dev
```

访问 `http://127.0.0.1:5173`，服务只监听本机回环地址。前端可以独立启动；登录与业务数据需要可访问的XBoard后端。

```powershell
npm test
npm run build
npm run preview
```

构建输出为 `dist/`，本地预览默认使用 `http://127.0.0.1:4173`。Cloudflare Pages 使用 `npm run build:cloudflare`，输出目录 `dist`；生产分支为 `main`。构建会生成公开连接配置、原有API/monitor代理及版本标识，保留前端路径回退，并为缺失的哈希资源返回404。具体发布结果以Cloudflare部署记录和线上`build-info.json`为准，见[发布说明](docs/production-deployment.md)。

## 连接与保存约定

连接及品牌配置使用[.env.example](.env.example)中的变量；正式值填写在Cloudflare Pages变量里，修改后重新部署。`public/settings.js`及带指纹的线上配置文件均由构建生成，不手工提交。登录页只填写账号密码。完整变量表见[部署配置](docs/runtime-configuration.md)。禁止在这些公开连接与品牌变量中填写密码或令牌。

会话只保存在当前标签页的sessionStorage。恢复会话会验证实际管理权限；菜单显示不构成权限控制。退出清除本地会话和查询缓存，后端未提供单独撤销当前会话的端点。

保存必须保留未展示的高级字段，执行并发检查和写后读回。结果未知时禁止盲目重试。真实环境与隔离fixture的证据分别记录；测试通过不代表真实邮件送达、财务回调、Node握手或生产插件钩子均已验收。

节点保留结构化字段与完整JSON编辑器；路由沿用原匹配规则和手工目标标签，自动出口增强仍属于另一方案。后端内置主题是用户端兼容入口，不用于更改此独立管理端的外观。

## 结构与维护

| 目录                | 职责                                 |
| ------------------- | ------------------------------------ |
| `src/api`           | 连接校验、认证、响应解析、错误及分页 |
| `src/app`           | 会话生命周期、导航与布局             |
| `src/domain`        | 单位、字段保留、并发与读回核对       |
| `src/features`      | 业务页面与表单                       |
| `src/components/ui` | 上游基础组件，升级时人工核对差异     |
| `tests`             | 接口边界、单位及字段保留回归         |
| `docs`              | 当前入口、契约与历史证据             |

依赖版本固定并提交lockfile，路由按模块分包。仓库CI运行测试与构建，Pages集成会另外触发分支发布；其成功状态不能代替托管文件核验。API失败不回退为演示数据。

生成源码路由清单时提供后端只读克隆路径：

```powershell
node scripts/inventory.mjs C:/path/to/Xboard
```

[API清单](docs/api-inventory.md)记录参考后端版本，实际部署可用性须单独验证。许可证和来源说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [LICENSE](LICENSE)。
