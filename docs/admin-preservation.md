# 管理端保存契约与 ECH 路径修复草稿

日期：2026-12-03。基于 master b85bea16，仅在独立草稿分支准备；未部署或合并，和统计/队列的 P2 草稿分开。

## 根因和修复

模型 Server::ECH_CONFIGURATION 和 Helper::normalizeEchSettings 都支持 key_path/config_path。ServerSave::ECH_RULES 遗漏这两个字段，Laravel excludeUnvalidatedArrayKeys 会在 validated() 剔除它们，随后模型归一化时填成 null。用户改其他字段时连带清空已保存路径，是后端校验和模型契约不一致。

补丁仅增加 key_path/config_path 两条 nullable|string 规则，复用于 tls_settings.ech 和 tls.ech，支持现有9类TLS协议。没有更改路径内容、节点订阅、Node、数据库结构、认证或既有未识别字段策略；数组值仍拒绝，不扩大为任意字段通行。

## 隔离验证

tests/admin-preservation.php 加载真实锁定 Composer/Laravel/Eloquent 组件，用 SQLite :memory: 表和 array 缓存；不 bootstrap .env，不启动应用、队列或真实网络服务。

- 原版基准 ServerSave 文件通过 git show 单独加载，9种协议、两个路径共18项复现路径被剔除。
- 修复回归108项：9类协议全部ECH字段、数据库保存/重开/再次保存、非法数组拒绝；真实设置 helper/controller 保存，当前请求与新实例缓存失效，未展示密钥/扩展/订阅域名保留；真实模板保存/重开/必需变量拒绝/重置与正负缓存失效；真实模板渲染经过HTML转义和邮件捕获替身；真实流量重置事务、次数/额度/下次时间、缓存失效、新增日志、manual来源及真实HookManager中的合成回调，封禁用户拒绝。
- 不向 SMTP 投递：mailer是捕获替身；未测试真实客户端。名为redis的缓存存储刻意配置为array，不能宣称验证了真实Redis。重置回调是合成测试插件，不代表生产插件副作用全部验收。
- CI push和PR检查结果以最终提交回读为准，运行不构建/发布镜像。现有Docker发布工作流只监听master/new-dev，本分支不触发。

发现的独立问题：MailService把config('mail')数组交给没有config cast的MailLog写入，SQLite驱动报告“Array to string conversion”。测试仍完成并在日志中保留告警；不能把它当作无告警的完整邮件链路验收。生产是否被错误处理器转成异常以及日志中SMTP敏感字段的取舍需要独立验证。本补丁不直接增加完整SMTP配置的持久化，也不改日志/通知行为来掩盖告警。

## 后续

宝塔会话过期，尚未能启动目标机器上MySQL/Redis齐备的独立候选环境；需用户登录后继续。生产实例未执行保存、重置或重启。本次通过的是实际Laravel组件的隔离持久化验证，不是完整Sanctum/API进程/真实MySQL-Redis或生产部署验收。ECH实际握手仍待专用节点环境。
