# 部署配置

仓库只提供[.env.example](../.env.example)模板。正式参数填写在Cloudflare Pages的生产环境变量；预览使用预览环境变量。本机开发复制模板为`.env.local`，该文件不提交Git。

| 变量                    | 用途                                       | 必填                       |
| ----------------------- | ------------------------------------------ | -------------------------- |
| `XBOARD_API_BASE`       | 原XBoard后端HTTPS地址，供Pages API代理使用 | 是                         |
| `XBOARD_ADMIN_PATH`     | 后端现有`secure_path`，不含斜杠            | 是                         |
| `XBOARD_ADMIN_NAME`     | 登录页、侧栏和浏览器标题的管理端名称       | 否，默认XBoard             |
| `XBOARD_ADMIN_SUBTITLE` | 管理端副标题                               | 否，默认管理控制台         |
| `XBOARD_ADMIN_LOGO`     | Logo图片地址，支持HTTPS或`/`开头的站内路径 | 否，空值使用默认图标       |
| `XBOARD_ADMIN_FAVICON`  | 浏览器图标地址                             | 否，依次使用Logo、默认图标 |

Cloudflare构建命令保持`npm run build:cloudflare`，输出`dist`。修改变量后重新部署，构建会生成带内容指纹的`settings.<hash>.js`及站点标题/图标；不需要改源码。旧的`XBOARD_FRONTEND_CONFIG` JSON变量已由上述独立变量替代。

登录页只填写邮箱、密码，不提供连接地址或管理路径输入框；浏览器旧连接配置不会覆盖部署配置。API地址和路径属于公开连接信息，不能在这些变量中放数据库密码、支付密钥或管理员凭据。

`XBOARD_ADMIN_PATH`必须与后端现有安全路径一致，修改CF变量不会修改后端安全路径。如果在系统设置中修改后端路径，当前标签页继续沿用已确认的新路径；还需同步CF变量并重新部署，保证后续打开的标签页使用新路径。

管理端名称可填写后端已有的`app_name`，Logo可填写已有的`logo`地址；最终由CF变量独立控制。Logo为空时使用默认图标，之后填写Logo/Favicon变量并重新部署即可替换。

测试文件保留在源码仓库用于维护，不进入生产目录。构建会拒绝发布测试目录、模拟数据目录、测试脚本和source map；发布内容仅为`dist`静态资源和Pages代理。邮件“测试发送”等原后台业务功能不属于模拟数据，不因本次清理删除。
