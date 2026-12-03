# 管理端保存契约与 ECH 路径修复草稿

日期：2026-12-03。基于 master b85bea16，仅在独立草稿分支准备；未部署或合并，和统计/队列的 P2 草稿分开。

## 根因和修复

模型 Server::ECH_CONFIGURATION 和 Helper::normalizeEchSettings 都支持 key_path/config_path。ServerSave::ECH_RULES 遗漏这两个字段，Laravel excludeUnvalidatedArrayKeys 会在 validated() 剔除它们，随后模型归一化时填成 null。用户改其他字段时连带清空已保存路径，是后端校验和模型契约不一致。

补丁仅增加 key_path/config_path 两条 nullable|string 规则，复用于 tls_settings.ech 和 tls.ech，支持现有9类TLS协议。没有更改路径内容、节点订阅、Node、数据库结构、认证或既有未识别字段策略；数组值仍拒绝，不扩大为任意字段通行。

## 隔离验证

tests/admin-preservation.php 加载真实锁定 Composer/Laravel/Eloquent 组件，分别用 SQLite :memory:/array缓存，以及GitHub CI新建的MySQL8/Redis7运行。不会bootstrap .env，不启动生产应用、队列或SMTP。

- 原版基准 ServerSave 文件通过 git show 单独加载，9种协议、两个路径共18项复现路径被剔除。
- 修复回归108项：9类协议全部ECH字段、数据库保存/重开/再次保存、非法数组拒绝；真实设置 helper/controller 保存，当前请求与新实例缓存失效，未展示密钥/扩展/订阅域名保留；真实模板保存/重开/必需变量拒绝/重置与正负缓存失效；真实模板渲染经过HTML转义和邮件捕获替身；真实流量重置事务、次数/额度/下次时间、缓存失效、新增日志、manual来源及真实HookManager中的合成回调，封禁用户拒绝。
- 第二次独立运行使用MySQL8的临时xboard_fixture_22数据库和Redis7数据库14，108项全部通过；没有借用生产数据库、Redis、密码或宿主机挂载。容器随CI销毁。不向SMTP投递：mailer是捕获替身；未测试真实客户端。重置回调是合成测试插件，不代表生产插件副作用全部验收。
- CI push和PR检查结果以最终提交回读为准，运行不构建/发布镜像。现有Docker发布工作流只监听master/new-dev，本分支不触发。

v23完整应用核对纠正：仓库44个迁移生成的v2_mail_log没有config列，Eloquent会忽略该非列属性，标准表下未复现数组转换告警。v22组件测试额外建了config列，告警来自这一非标准表条件，不能据此认定生产SMTP报错。已将组件表改回真实结构，并从MailService结果/写入属性移除整个config数组：完整HTTP测试确认修复前测试响应含SMTP密码canary，修复后不再返回配置，发送结果与原字段保持兼容。没有增加配置cast或数据库列，不持久化SMTP配置。真实SMTP异常文本和通知链路仍需另行专项，不把array传输当真实投递。

## v23完整应用HTTP验收

tests/http-isolated显式要求XBOARD_HTTP_ISOLATED=1，绕过任何.env和已有配置缓存，使用独立storage目录，按仓库真实迁移创建全部44项结构，再通过原HTTP Kernel、中间件、密码校验和Sanctum访问原API。Windows浏览器环境为SQLite/持久化file缓存（包括Setting固定命名redis的测试配置），仅该测试bootstrap作覆盖；Linux CI使用全新MySQL8 xboard_fixture_23数据库和Redis7的13/14号库，MySQL初始化限GitHub服务容器，原Redis驱动不替换。

51项HTTP检查在两环境通过：无令牌/普通账号/非法令牌403、错误密码400、真实管理员登录，设置保存与新请求缓存/未改字段，模板保存/必要变量拒绝/渲染捕获/重置，SMTP测试不返回配置，ECH路径保存与非法数组拒绝，非零流量重置/次数/额度/新增manual日志。Mail使用真实Laravel array传输并通过MessageSent捕获渲染，绝不连接SMTP；没有启用生产插件、启动队列或运行Octane定时器。单独组件检查更新为每环境109项。

浏览器连接同一完整后端，验证登录、普通账号拒绝、真实令牌撤销后清会话、设置刷新回显、模板保存重开/捕获渲染/重置、节点改名后ECH路径保留、非零流量重置与页面更新。前端另修复成功后仍显示旧用量/次数的摘要。三个390px浅/深色截图已检查。测试账户、数据和密码均为fixture，测试文件/cache不进入Git或交付包。

本地运行需先安装锁定Composer依赖及PHP8.2扩展，在仓库目录仅运行以下测试入口：

```sh
export XBOARD_HTTP_ISOLATED=1
php tests/http-isolated/setup.php
php -S 127.0.0.1:5193 tests/http-isolated/router.php
# 另一终端（仍在仓库目录）
node tests/http-isolated/check.mjs
```

setup初次执行真实迁移及合成种子；迁移内含重置时间修正，仅作用于全新空测试库。重复验收前可用setup.php --restore-reset-fixture，仅恢复fixture用户用量，不重置其他设置。实际HTTP响应和数据库为真，array邮件不出网；不得把此入口指向生产或拷贝生产.env。

## 后续

完整隔离HTTP和Sanctum已完成以上范围，不能替代目标主机Octane镜像启动、生产插件、真实SMTP/收件箱、ECH握手、负载或生产部署验收。没有在目标机器启动候选应用或连接生产数据测试；生产实例未执行保存、重置或重启。统计/队列P2草稿仍单独保留。
