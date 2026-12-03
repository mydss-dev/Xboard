# 接口约定与维护边界

核对后端：`mydss-dev/Xboard@b85bea16d0892decb4796352e92a431c173b6134`。在线核验日期：2026-12-02。后端源码、用户端和 Node 未在本任务修改。

## 认证与代理

- V2 登录：`POST /api/v2/passport/auth/login`，请求为 email/password，使用返回的 `data.auth_data` 原样作为 Authorization。不是订阅 token，也不重复拼接 Bearer。
- V2 的 UserRoute **只有 info/resetSecurity**，没有 checkLogin。恢复会话先取 `/api/v2/user/info`，再请求 `/api/v2/{secure_path}/server/group/fetch`，以后端 Sanctum + `is_admin` 判断权限。
- 管理接口前缀来自运行时 `secure_path`，不是固定 `/admin`。
- 最新用户指定后端为 `https://api-xiao.top`，本次实际登录、读取和临时记录保存均在该地址验证。localhost 浏览器的 CORS 预检与实际认证请求可用。
- `litchia.cfd` 现有用户端代理只覆盖用户 API 等既定路径；请求 V2 管理地址返回 HTML。`min.litchi.cfd` 能转发 V2 管理 API。这里仅记录观测结果，未修改这两个站点的代理、部署或订阅域名逻辑。

## 响应格式

| 类别             | 实际结构                                       | 处理                                           |
| ---------------- | ---------------------------------------------- | ---------------------------------------------- |
| 大部分接口       | `{status,message,data,error}`                  | 检查 HTTP 和 status，再提取 data               |
| 路由等旧接口     | `{data: ...}`                                  | 显式支持                                       |
| 用户、订单等分页 | `{total,current_page,per_page,last_page,data}` | 保留分页元信息，不只取 data                    |
| 工单、审计列表   | `{total,data}`                                 | 使用该请求的分页参数补齐，不能假定响应包含页码 |
| 插件变更         | `{message}`                                    | 用 envelope 模式解析，然后重新读状态/配置      |
| Laravel 校验     | HTTP 422 + `{message,errors}`                  | 显示字段错误                                   |
| 权限失效         | HTTP 401/403                                   | 清除会话及缓存，退出受保护内容                 |
| 代理误路由       | HTTP 200 + HTML                                | 作为错误处理，不当成空列表或成功               |

查询不自动重试，写入不自动重试。网络中断、服务端 5xx 或成功后无法回读时，不能断言写入失败；编辑器要求先重新读取核对。对使用 POST 的纯查询单独标记为非变更请求。

## 分页、筛选与单位

- 用户和订单使用 `current`、`pageSize`，过滤为 `filter:[{id,value}]`、排序为 `sort:[{id,desc}]`。支持的字段从源码逐项取用，界面不接受任意 SQL 字段。
- 邮箱筛选使用 `like:`；状态使用 `eq:`。查询、状态或每页数量变化时回到第 1 页。
- 节点、套餐、路由等返回完整数组；其界面筛选、分页明确在全部结果中本地执行。没有伪造服务端总数。
- 礼品卡模板使用 `page` / `per_page`；审计使用 `current` / `page_size`，与用户/订单不同。
- 用户列表的 balance/commission_balance **已经是元**；用户详情是原模型金额（分）。本次对同一用户进行了只读比对，确认列表余额等于详情余额 / 100。
- 订单 total_amount、统计收入、支付固定手续费使用分；新版套餐 prices **使用元**，OrderService 创建订单时乘 100。旧 month_price 等列的迁移会除 100 写入 prices，不能按旧列的单位展示/提交新版价格。第三批已纠正此前文档及订单默认金额的错误换算。套餐 transfer_enable 使用 GiB；节点 transfer_enable、用户流量使用字节。数字 0、布尔 false、空数组与 null 不能混用。

## 节点保存与字段保留

节点保存使用 `server/manage/save`，不是只能修改 show/machine_id/enabled 的 `update`。以 ServerSave 的字段白名单提交。保留 protocol_settings、custom_outbounds、custom_routes、cert_config、分时倍率、父节点/机器/分组/路由引用；不回传统计、关系对象或缓存字段。

1. 打开时保留完整可写快照。仅合并用户改动，未展示的可写字段继续携带原值。
2. JSON 在提交前解析，数字与 nullable ID 进行类型转换；空 ID 保持 null。
3. 保存前重新查询，若可写配置已变更则拦截，避免用旧快照覆盖其他操作。
4. 保存后重新查询，逐项核对全部提交字段；仅显示 HTTP 200 不能判定成功。
5. 将回读到的新记录同步写入列表缓存，再后台刷新，避免立即关闭重开时读取旧值。

预检查与写入间仍可能发生并发修改：后端没有版本条件写入/ETag，这个竞争窗口只能由后端支持进一步解决。当前没有为此修改后端。后端模型本身会按协议白名单规范化配置；接口未返回或模型不支持的原始字段，前端无法从浏览器恢复。

路由沿用 match、action、action_value 与节点 route_ids。不推导已有节点为出口，不生成系统出口，不重复实现原任务的路由增强方案。

## 配置与其他模块

系统配置 fetch 是分组结构，save 接收扁平修改项。只提交变更字段；未修改组、密码和订阅地址不发送。管理安全路径在此版本只读，避免与连接设置脱节。插件 updateConfig 会整体替换已存配置，因此必须载入完整定义和值并提交全部保留项，不能只发可见/改动字段。

支付保留完整 config；套餐 save 不包含 show/sell/renew 的专用 update 行为，不能假定 save 能修改上下架。用户 update 无条件处理 invite_user_email，当前编辑已回传原邀请关系，不能直接把详情对象或用户列表对象提交回去。用户详情金额为分，而 user/update 的 balance/commission_balance 参数为元；user/generate 创建单个指定邮箱时不传 generate_count，未指定套餐时遵循试用默认规则。

套餐专用页面现已分别接入 save/update/sort/drop。价格键使用 monthly/quarterly/half_yearly/yearly/two_yearly/three_yearly/onetime/reset_traffic，金额为元，保留两位小数；重置方式 null=系统，0=每月1日，1=按月，2=不重置，3=每年1月1日，4=按年。容量限制 null=不限，0=阻止新购，不能把 0 当成不限。普通保存不传 force_update。单独同步前完整读取所有套餐用户，force_update 仅覆盖权限组、字节额度、限速、设备限制，不按有效/封禁状态筛选。排序发送 `{ids:[...]}`，与节点根数组排序不同。详见 phase-three.md。

订单详情为 POST 纯查询；assign 接收分和 legacy 周期键，只创建待支付订单，paid/cancel 接收 trade_no。paid 后状态 1 为开通中；佣金确认可能被后台任务异步结算。当前没有对真实订单执行 paid 或佣金发放。

节点排序必须发送根数组 `[{id,order},...]`；batchUpdate 的显示状态发送 0/1，其他修改显式指定所选 IDs。当前复制不使用后端 copy，改用隐藏禁用且不关联机器的创建草稿；避免复制时继承运行状态。高级字段严格回读不放宽：实际部署把 ECH key_path/config_path 清空为 null 时会提示差异并要求刷新，而不伪装保存成功。

## 机器接口

机器 save 创建返回 `{id,token,install_command}`，编辑返回 true；列表隐藏 token。getToken/installCommand/nodes/history 为 GET，resetToken/drop 为 POST。nodes/history 使用 machine_id，其他机器接口使用 id。创建响应不缓存敏感字段，令牌读取单独显式触发。重置以新旧令牌及回读一致确认，删除以机器不存在和原节点解除关联确认。installCommand 的面板来自 app_url，未必等于当前管理 API；页面展示两者，不能自动改写命令。历史 limit 10–1440，range_hours 1–24；节点源码确认容量为字节、网络速率为字节/秒，CPU 0–100%。

## 已确认的后端缺口

空对象提交节点 save 在线返回 HTTP 500。源码中 `rules()` 在校验前将空 type 传入 `getProtocolRules(string $type)`，与该现象相符；本次未查看服务端异常日志，因此原因属于源码推断。建议后续后端任务将缺失/非法类型在生成协议规则前处理为 422。正常界面编辑保留已有 type，并在前端校验完整必填字段。此问题不需要为首批管理端接入更改数据库或 Node。

## 依赖与来源

上游界面源码为 Shadcn Admin `0b401ca`，保留 MIT LICENSE。演示认证、Faker 数据、静态业务页和 mock 操作已移除。独角后台仅作为参考，未复制其 GPL 源码。

本次依赖检查发现上游快照的 Vite/Vitest 开发依赖告警，已固定到 Vite 8.4.0 / Vitest 4.1.12 并重新测试构建；npm audit 当前为 0 项已知告警。升级依据包含 [Vite 官方公告](https://github.com/vitejs/vite/security/advisories/GHSA-9jrq-w75r-8gcw) 和 [Vitest 官方公告](https://github.com/vitest-dev/vitest/security/advisories/GHSA-qxg6-89mg-rqv8)。这不是对未来漏洞或零风险的承诺。

## 支付与插件动态配置（第五批）

支付 getPaymentMethods 可返回稀疏对象；getPaymentForm 是 POST 纯查询。save 白名单保留完整 config，新建默认 enable=false；固定费为整数分，比例 0–100。show 只接收 id 并翻转状态，sort 接收 `{ids:[...]}`；drop 前端检查禁用及订单 payment_id 引用。完整配置只在编辑窗口读取，列表缓存不保留密钥。网关 required 元数据未返回，不能推断完整凭据验证。

插件配置元数据含当前值：boolean/switch 使用布尔控件，text/textarea 使用多行。保存前核对定义及完整可见值；配置整体保存。后端只暴露定义键，并过滤后替换存储，因此无法保证未暴露数据库扩展字段的保留。插件安装/启停/卸载使用 message-only envelope，核对原状态及版本后写入并回读；核心插件卸载在前端禁止。真实环境现有全部为核心插件，本轮未做全局配置或生命周期实写。详见 phase-five.md。

## 公告与知识库（第六批）

notice/fetch 返回完整记录，knowledge/fetch 不带 id 为目录（无 body/language/sort），带 id 才是完整详情；getCategory 返回派生分类。notice/save 取 title/content/img_url/tags/show/popup，实际当前记录未返回 popup，因此前端不提交该列并保留 tags。knowledge/save 使用 title/category/language/body/show，language 按数据库 char(5) 限制。新建显式 show=false；两个 show 接口均翻转状态，sort 均接收 `{ids:[...]}`，不能将期望 show 值当作独立更新参数。保存完整可写保留项、完整详情预检查和回读；删除前要求隐藏。当前全程隐藏验证，发布和全量排序只做契约核验，未变更现有顺序或用户可见内容。

正文默认原文编辑，注释和订阅占位符保留；可视模式仅支持基础 HTML，含注释/占位符禁用转换。DOMPurify 3.5.0 仅用于可视载入与隔离预览；预览 sandbox/CSP 禁止脚本及远程资源，不改保存原文，不模拟用户权限和订阅变量。详见 phase-six.md。

## 工单（第七批）

ticket/fetch 列表返回 `{data,total}`，参数 current/pageSize/status/reply_status/email/filter。status 使用 0/1，reply_status 使用数组；email 为规范化精确匹配，subject 使用 filter 的 LIKE 子串。详情 POST `{id}` 为纯查询，返回 messages 和完整 user；适配层剔除凭据，仅保留用户 id/email，正文按纯文本显示。info 无 id，回复作者由 info 邮箱/uuid 与精确用户查询唯一确认。

reply 接收 `{id,message}`，会持久化消息、更新 reply_status/last_reply_user_id，再调用插件钩子和邮件；通知异常可能发生在消息已落库后。close 接收 `{id}`，只改 status=1。前端先查最新完整会话，写后严格核对；关闭工单前端禁止回复，但后端无条件版本写入，仍有竞争窗口。没有 reopen/drop/message-delete API。线上全部只读，隔离服务实写不等同真实通知验证。连接重置测试观察到浏览器重发 POST，前端检测重复而不报成功；exactly-once 需要后端幂等。详见 phase-seven.md。

## 优惠券（第八批）

fetch 使用 current/pageSize/filter，字符串 filter 为 LIKE，数组为 whereIn，精确 ID/码查询必须发送数组。generate 单张创建/携带 id 编辑返回 true，不发送 generate_count；批量强制 show=1 并输出 CSV，尚未迁移。show 为翻转接口，update 没有明确成功响应，本版不用。type=1/value 为整数分；type=2/value 是减免百分比的整数，20 等于减免20%，不是二折。null 次数不限、0不可用；limit_use 在优惠创建订单时递减，每用户次数排除待支付和取消订单。

周期 accessor 将旧键映射成新键、null 读成 []；套餐 null 与空数组按未修改原值保留。新券默认禁用、默认剩余0，单独启用确认；启用中的规则只读，禁用后才可保存或删除。写前核对全规则/次数/状态，写后完整回读；删除另查 coupon_id 关联订单。代码排重不替代数据库唯一/幂等约束。实际2张券已清理，未核销，详见 phase-eight.md。

## 礼品卡（第九批）

templates/codes/usages使用page/per_page。types确认仅1通用/2套餐/3盲盒；模板映射计数字段变量未返回，不能据缺少codes_count认定无引用。code列表实际返回原模型及template/user关系，适配层剔除完整码和嵌入凭据，仅在详情窗口显式读取。模板create显式status=false，update只发白名单或独立status；完整JSON保留，balance为分、transfer_enable为字节。

generate-codes仅在模板启用时可用，返回batch_id/count，不直接返回码。按批次完整分页核对，TXT导出基于同批次真实codes列表，不调用会新增批次的CSV生成路径。toggle-code接收id/action=enable或disable，恢复会设置为未使用，因此前端禁止已消费或过期码恢复。码编辑仅未使用且禁用、只发expires_at/max_usage，保留metadata与实际奖励；删除还有后端usage保护。模板删除前单独查码/记录。统计日期只影响daily_usages，总计和type_stats为历史全量。

临时通用模板每用户0次限制下生成2码，管理流程实写并清理，原有2模板2码与统计一致。没有兑换发奖；套餐/盲盒/节日/邀请组合和非空真实记录尚未端到端验证，详见phase-nine.md。

## 审计与运行状态（第十批）

getAuditLog支持GET/POST，返回{data,total}，current/page_size，action/admin_id精确匹配，keyword搜索uri/request_data。改用GET避免RequestLog为查询新增记录；POST日志不含业务成功结果。缓存前转换白名单摘要、规范化action路径，剔除原URI/邮箱/IP和未知顶层字段；请求文本与未知标量默认隐藏，敏感容器整体隐藏，详情不支持显露原文。后端仅顶层过滤敏感键，递归最小化/历史治理是独立缺口。

getSystemStatus/getQueueStats/getQueueWorkload均GET，分别独立查询/显示错误。schedule_last_runtime允许数字字符串，状态严格布尔，未知数值显示破折号；periods是分钟，workload.wait为秒。仅映射已知指标，不显示异常/任务载荷原文；未实现失败任务详情与控制操作。真实9队列只读与编译版验证完成，详见phase-ten.md。

## 系统设置与邮件模板（第十一批）

config/fetch按组返回，save接收扁平已验证键。只提交修改项；force_https/stop_register为整数0/1，提现限额直接是元；安全/邀请等bool与null数字需用定义而非当前值猜类型。未知扩展只读且值不展示；secure_path、frontend_theme及recaptcha_enable兼容别名只读。保存前查修改键，保存后还核对全部未改字段，仅允许captcha_enable影响recaptcha_enable。完整源配置不进入Query缓存。

mail/template/list/get为GET，save/reset为POST。get不返回updated_at或自定义覆盖之外的默认原文；并发用完整内容/主题/变量快照核对。save仅name/subject/content，required_vars要求精确{{var}}子串，保存后customized=true并逐字回读。reset删除覆盖并读取默认；不预知真实默认源码。test会发真实邮件、用已保存配置，本批不调用。预览DOMPurify+空sandbox+CSP，使用虚构示例，源码不被净化结果覆盖。真实只读，保存重置仅本地HTTP隔离验证，见phase-eleven.md。

## 内置主题兼容（第十二批）

getThemes返回{themes,active}，空themes可能为[]。configs为数组，field_name/field_type/select_options/default_value映射动态表单。getThemeConfig为POST且缺省时initConfig会写默认值，不能标记为纯查询；saveThemeConfig只合并定义字段，完整读回确认未展示值。切换需config/save的frontend_theme，没有挂载独立switchTheme路由。getThemes.active取frontend_theme，但can_delete同时参考current_theme，删除还须验证is_system/can_delete/active。切换配置不证明文件复制成功或独立用户端换肤。

上传为multipart file最大10MiB，新主题检查ZIP及元数据后上传、重读列表；已有名称拒绝，升级未实现。当前真实返回空列表、active=v2board，只读GET核对，主题配置读取和全部写入仅隔离验证。该模块按用户要求保留兼容，不扩大为独立前端主题管理。

## 统计与流量记录（第十三批）

getOrder GET start_date/end_date返回list/summary，金额为分、平均值可为小数分；默认不发送type以保留所有列，日明细本地分页。getStats为独立今日/本月概况，收入基于创建时间排除待支付/取消，activeUsers只查期限。getTrafficRank GET type=user/node及秒start_time/end_time，最多10行、value/previousValue可能字符串；上期0显示无基数，缓存前遮蔽用户邮箱。当前源码getRanking有路由无控制器方法，未接入不可用邀请排行。

getStatUser GET user_id/page/pageSize返回{data,total}；traffic-reset/logs为page/per_page及嵌套pagination；stats?days独立窗口；user/{id}/history?limit为最近最多50条。日志来源筛选仅用模型getSourceNames白名单，常量order/gift_card不代表可筛选。metadata剔除、邮箱遮蔽、N/A标注关联已删除；history 404友好处理，不抹掉原日志。只读，不调用reset-user；更多边界见phase-thirteen.md。

## 插件扩展（第十四批）

plugin/getPlugins提供admin_menus[]及admin_crud[path]，version1声明list/save/delete、columns、form和actions。目录仅缓存裁剪摘要；完整schema在组件短期持有。仅安装启用可访问，写前/回读重查状态、版本和定义。API限/plugin/{code}/...同插件命名空间；GET list使用current/pageSize/search/sort_field/sort_order，响应{data,total}或嵌套同形；POST save提交声明字段（编辑加ID），delete仅ID，message确认后仍回读。无标准详情API，核对全量最多1000条/10页，缺页/重复/总数变化停止。高级字段保留，结果未知禁止自动重试。无CRUD菜单仅说明。真实插件无声明，非空契约仅本地验证；权限/事务/幂等/副作用需插件后端保证。详见phase-fourteen.md。

## 插件生命周期（第十五批）

POST plugin/upload采用multipart file，ZIP≤10MiB、唯一config.json位于根或一层目录、Plugin.php及name/code/version/description/author；后端版本要求三段数字。新传不安装，已有未安装更高版本只替换文件，已安装上传自动update并启用。POST plugin/upgrade只发code，需is_installed和need_upgrade；实际先禁用、迁移/钩子、最后启用。version是文件版本，数据库版本未独立暴露。POST plugin/delete仅code，前端要求非核心且can_be_deleted/未安装/未启用，避免后端隐式卸载回滚。上传绑定文件哈希及完整列表摘要，提交前重查；回读核对目标版本/状态/旧暴露配置值与其他插件。config/readme不入列表缓存。Manager部分执行失败也返回400，所有已发出的生命周期失败均需重新查询，禁止盲重试。格式/标识/版本兼容范围、预检查并发窗口与仅API投影核对限制见phase-fifteen.md；真实环境只读。

## 失败任务（第十六批）

GET system/getHorizonFailedJobs返回{data,total,current,page_size}。参考controller调用Horizon getFailed()，锁定v5.33.1默认只取前50个引用，再slice；total来自独立countFailed。前端只GET current=1&page_size=50并本地分页真实返回，不假装能取得其他记录；统计不一致/缺页明确提示。缓存前裁剪UUID/数字ID、代码式元数据、秒数、状态、异常类及SQLSTATE；payload/context/异常原文/堆栈参数与未知字段不保留，后端错误message/errors也改为固定读取错误。ID或格式异常停显旧数据；只读详情来自查询快照。真实0/0，非空/500/冲突/手机为隔离验证；无重试/清理/服务控制动作。版本依据和边界详见phase-sixteen.md。

## 全站收拢（第十七批）

用户/订单服务端列表在page超过last_page时回有效页，staleTime=0确保切回的缓存页重新查询，覆盖25条缩至3条的分页边界。空结果不等于所有数据不存在，失败隐藏旧表/分页。132条管理声明的实现映射与GET/POST分别核验见api-coverage.md；ANY的实际查询方法按客户端和controller核对，POST查询不作为业务保存。真实回归记录只保留方法/归一化路径/状态/查询键，未存认证头或原始响应。覆盖与验收不是完整业务/后端副作用/生产切换承诺，详见acceptance.md。

## 用户改密与导出（第十八批）

user/update的password最少8字符且不回读；独立改密只提交id/password/保留邀请邮箱。data=true只代表接口确认；422固定错误、5xx/中断/缺确认按结果未知阻止重试，清除明文。user/dumpCSV是POST JSON只读导出，scope=filtered带列表已应用filter或scope=all忽略筛选，不带分页/排序/选中ID。text/csv按原8列严格解析，BOM/引用/换行/公式文本化；返回行数与近时同范围计数不同则不下载。CSV含订阅地址，真实导出与改密本轮未执行，仅模拟HTTP后端验证；细节和限制见phase-eighteen.md。401/403在解析响应前处理，HTML错误同样退出会话。

## 主进程与历史统计（第十九批）

system/getQueueMasters由Horizon控制器返回原生名称索引对象或空[]/{}，使用局部json-value传输后裁剪验证，不能套data信封。Horizon403先复核普通管理权限，普通管理200仅显示区域错误；普通管理403及任意401仍退出会话。完整options/命令/未知字段不缓存。详情宽表的通用Dialog form需min-w-0约束，表格内部横向滚动。stat/getStatRecord只有适配器；参考控制器不设置startAt/endAt且不读日期参数，产品UI不请求。所选paid_total/commission_total已经由后端除以100，不再按分换算。真实Horizon403、统计接口未探测，不能视为两接口真实功能验收通过；详见phase-nineteen.md。

## 邮件测试发送（第二十批）

POST config/testSendMail空对象，固定当前管理员；仅接受日志error:null且email一致，不保留SMTP config或原始错误。POST mail/template/test只传name/email，只接受data:true；使用已保存模板及后端示例变量，不提交主题/正文草稿。显式单封确认，无自动重试。4xx固定反馈，401/403沿用会话规则；网络/5xx/非JSON/格式异常/SMTP日志错误锁定当前窗口先核对，不把HTTP200当投递完成。成功仅表示后端报告成功，不能宣称回读或收件箱送达。隔离9次合成发送，真实发送0；实际SMTP/模板渲染/客户端待验。详见phase-twenty.md。

## 四个操作声明（第二十一批）

traffic-reset/reset-user仅user_id；手动来源manual而reset_type按套餐；控制器reason没有被manualReset保存，UI不提供虚假原因留档。资格/快照预查后重读用户和新增日志，未知结果禁重试；真实钩子待验。user/sendMail必须显式scope，filtered/all/selected；data:true仅任务入队，收件范围预览不是原子快照。Webhook空POST使用保存配置，返回签名URL丢弃，命令注册失败可被后端吞掉，成功不代表外部读回。generateEchKey是显式GET，校验PEM/域名/容器内配置匹配，窗口内存和显式下载，不自动写节点/ECH路径。全部写入只隔离HTTP模拟，真实业务动作0。详见phase-twenty-one.md。

## 第二十二轮行为与验证边界

user/dumpCSV selected携带明确ID并核对实际邮箱集合，最多500；跨页选择与错人拦截已做隔离页面验收。优惠券批量不调用原generate_count，逐张原单券generate、禁用回读、失败停止、分别导出已确认/整批待核对CSV，最多50；3张成功及第二张失败的实际文件已独立解析。路由逐条编辑保留原文、顺序、重复及未知前缀，保存重开保留动作/标签与服务端高级字段，不开发节点出口。ECH两路径遗漏已在独立后端PR3修复，SQLite/array及MySQL/Redis各108项实际组件检查通过，未部署。真实前端只打开窗口，业务写入0；完整HTTP/Sanctum、SMTP、生产插件与ECH握手仍待验。详见phase-twenty-two.md。

## 第二十三轮完整HTTP验证

原Laravel Kernel、中间件、真实密码和Sanctum，两环境各51项检查；浏览器真实保存重开和数据库回读通过。测试环境array邮件真实渲染/捕获，不出网。MailService不再把config数组写入日志或返回，email/subject/template_name/error保持，前端原判定兼容；配置读取编辑契约不变。标准迁移没有config列，v22转换告警来自额外测试列，不能认定生产报错。重置成功后摘要更新已核验用量/次数。目标Octane启动、实际SMTP及生产插件仍待验，详见phase-twenty-three.md。
