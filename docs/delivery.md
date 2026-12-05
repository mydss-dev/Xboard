# 固定版本交付

本文描述历史固定试用包。当前正式站使用CF环境变量生成连接与品牌配置，登录页不再提供连接设置；最新规则见[部署配置](runtime-configuration.md)，旧包内容不随新版本改变。

交付包包含`source/`完整前端源码、`site/`静态构建、`evidence/`本次验收记录、`manifest.json`逐文件SHA-256、`verify.mjs`校验器和`preview.mjs`本机预览服务。交付版本用内容哈希固定；`baseCommit`仅说明源码起点，不代表工作区修改已经提交或远程CI已通过。

解压后在包根目录执行：

```sh
node verify.mjs
node preview.mjs
```

打开命令输出的本机地址。预览服务只监听127.0.0.1，无需安装依赖，不代理API。后端连接配置位于`site/settings.js`，登录页也可修改；配置文件只允许公开连接信息。会话不会打包。静态站点部署时需要将前端页面路由回退至index.html，同时保证缺失资源和API请求不会返回HTML。

源码复现需要Node 24+：进入`source/`执行`npm ci`、`npm test`和`npm run build`。输出在`source/dist/`，不会自动替换包内`site/`。已安装依赖、构建缓存、`.git`、本地环境文件不随源码交付；许可随源码和站点保留。

普通测试所需的原后端配置字段清单固定在`tests/fixtures/config-mappings.json`，含原提交号与控制器文件SHA-256，不依赖旁边存在后端目录。需要核对或更新样本时，使用对应原后端检出执行`node scripts/config-fixture.mjs <backend-path>`；该脚本拒绝不同提交。独立Laravel集成测试仍是另行准备后端的可选专项，见`scripts/acceptance/README.md`。

当前核验结果以包内`evidence/acceptance.json`及交付说明为准，测试与浏览器证据对应manifest中的文件。修改包内连接配置或任何文件后，原哈希校验会提示差异；保留原包供回退。该包用于独立试用，不代表已部署生产。

浏览器写入抽查使用隔离合成数据，真实后台仅查询/打开/取消。真实邮件送达、支付回调、权益发放、插件钩子、节点连接、证书申请和正式目标地址验收没有由此认证，详见[当前核查范围](current-audit.md)和[独立留档](deferred-maintenance.md)。
