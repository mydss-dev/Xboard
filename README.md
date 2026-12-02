# XBoard Shadcn Admin — independent preview

基于 Shadcn Admin 的独立管理前端。保留黑白灰、细边框、统一圆角、响应式侧栏和 Radix 交互组件，业务逻辑以当前 XBoard API 为准。当前为分阶段迁移的首批可运行版本，**尚不是完整管理端替代品**。

本分支与现有编译管理端并存；没有部署步骤、生产切换、数据库迁移或 Node 改动。旧管理端、用户端与订阅域名修复均保持原状。

## 本地运行

安装 Node 24（本次验证使用 24.18.1）及 npm，然后：

```powershell
npm ci
npm run dev
```

访问 `http://127.0.0.1:5173`。只监听本机回环地址。无需后端开发环境即可运行前端，登录及业务数据需要能访问实际后端。

`public/settings.js` 只包含可公开的连接配置，当前按用户要求默认连接 `https://api-xiao.top`。登录页可更改 API 域名和管理安全路径。禁止在此文件、源码或构建变量中填写密码和令牌。登录通过 `/api/v2/passport/auth/login`，随后请求 `/api/v2/user/info` 和实际受 `admin` 中间件保护的权限组接口验证权限。菜单显示不构成权限控制。

Bearer 会话只保存在当前标签页的 sessionStorage。退出清除本地会话和查询缓存；当前后端没有提供直接撤销“当前会话”的独立退出端点，前端不会误删其他设备会话。

```powershell
npm test
npm run build
npm run preview
```

构建输出为 `dist/`，`npm run preview` 默认使用 `http://127.0.0.1:4173`。静态托管需要将非资源路径回退到 `index.html`；本任务没有配置或发布托管。

## 当前实现与验证边界

详见 [页面与迁移清单](docs/migration-status.md)、[API 清单](docs/api-inventory.md)、[接口约定](docs/contracts.md) 和 [验证记录](docs/verification.json)。已实现不等于每项都已在真实环境执行写入；记录按读取、保存、重开和清理分别说明。

首批重点是登录、首页、用户/订单真实分页查询、节点查看编辑、原有路由管理。套餐、权限组、服务器、公告、知识库、设置、支付和插件已有真实接口页面及部分编辑流程，但仍有未迁移或未做真实写入验证的操作。

高级节点配置当前使用完整 JSON 编辑器，避免在协议控件未覆盖全部字段时丢失数据。后续可以逐项增加结构化控件；保留快照、并发检查和保存回读机制不能取消。路由只保留已有标签动作，不包含“选择已有节点并自动生成出口配置”。

## 结构

| 目录 | 职责 |
| --- | --- |
| `src/api` | 连接校验、Bearer、响应解析、错误及分页 |
| `src/app` | 会话生命周期与 Shadcn 侧栏布局 |
| `src/domain` | 金额/流量单位、节点字段白名单、并发与回读核对 |
| `src/features` | 按业务模块组织页面及表单 |
| `src/components/ui` | 从上游保留的组件；升级时人工对照差异 |
| `tests` | 接口边界、表单类型、单位和字段保留回归测试 |
| `docs` | API、迁移范围、已知限制、脱敏验证记录 |

依赖版本固定并提交 lockfile；路由按模块分包。CI 仅测试与构建，不部署。升级依赖先跑测试、构建和实际页面检查，再更新锁文件。业务模块不导入演示数据，不在 API 失败时回退到假数据。

要重新生成源码路由清单，请提供后端只读克隆路径：

```powershell
node scripts/inventory.mjs C:/path/to/Xboard
```

源码路由清单由当前后端提交 `b85bea16d0892decb4796352e92a431c173b6134` 生成，包含 132 个管理路由声明。实际部署可用性需要另行在线验证。

许可证和来源说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [LICENSE](LICENSE)。
