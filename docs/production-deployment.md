# Cloudflare Pages 发布

2026-12-05，用户明确授权将当前验收版本上传Git并发布到Cloudflare。

- GitHub：`mydss-dev/xboard-admin`，生产分支`main`。
- Pages：`xbord-admin`，默认域名`v2-admin.pages.dev`，正式域名`min.litchi.cfd`。
- 构建：`npm run build:cloudflare`，输出`dist`，Node版本沿用`.node-version`。
- 现有生产部署`50b225ae-8913-46a6-b635-00825642f029`对应旧提交`2786a21`，作为切换前的回退点；完整构建配置备份留在工作区`outputs/production-release-20261205/cf-before.json`。

## 环境及路由

Pages使用[.env.example](../.env.example)中的独立变量：`XBOARD_API_BASE`、`XBOARD_ADMIN_PATH`及名称、Logo、Favicon等品牌参数；原`XBOARD_FRONTEND_CONFIG` JSON变量已替换。`scripts/build-pages.mjs`生成公开配置，并将浏览器API origin设为当前站点。`scripts/pages-proxy.mjs`沿用原版`/api/v2`及`/monitor`代理，转发原方法、认证头、请求体、查询及状态码，API响应禁止缓存。登录页不能修改连接，正式参数不提交Git，详细说明见[部署配置](runtime-configuration.md)。没有修改用户端项目或订阅代理。

Pages继续使用静态SPA回退。只在`assets`目录生成`404.html`，因此缺失的哈希资源返回404，而`/orders`等前端路径仍回退至首页。`settings.js`、加载CSS及`build-info.json`配置为重新验证缓存。版本文件包含Cloudflare构建环境的`CF_PAGES_COMMIT_SHA`，用于核对实际托管版本。

切换期间发现浏览器仍缓存旧版`settings.js`，其内容只定义`window.settings`，会导致新版缺少管理路径。首次正式切换已临时回退到旧部署。构建现改为生成带内容指纹的`settings.<hash>.js`并改写HTML引用，配置脚本不依赖旧文件缓存；对该脚本显式禁用延迟处理。保留旧配置缓存的浏览器也必须完成正式域名回查后，才判定重新发布成功。

依据：[Pages构建环境](https://developers.cloudflare.com/pages/configuration/build-image/)、[Git集成](https://developers.cloudflare.com/pages/configuration/git-integration/)、[静态文件与SPA回退](https://developers.cloudflare.com/pages/configuration/serving-pages/)。

## 发布与检查

1. 提交全部已验收的前端源码及部署脚本，推送迁移分支；确认同提交GitHub CI及Cloudflare预览。
2. 原生产main是迁移分支祖先，因此以正常快进发布当前提交，不强制覆盖远程历史。
3. Pages自动构建生产版本，核对部署提交、`build-info.json`、首页和深层路由、哈希资源、缺失资源404、同源API返回，以及管理端代表列表。
4. 发布后证据放在工作区`outputs/production-release-20261205/`，不将“构建成功”等同于线上版本一致。

如需回退，使用上述原生产部署的Pages rollback，并恢复对应构建配置；仅回退前端和代理配置，不改变后端数据。当前包的987项测试包含Pages打包/代理、生产目录检查与固定配置回归。真实站点仅做读取，不用生产数据试写财务、邮件、券或节点操作。
