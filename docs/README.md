# 文档导航

当前工作是原版对照后的收尾复核，保持现有业务、API与黑白灰布局。状态以[当前核查总览](current-audit.md)及各组最新报告为准；历史阶段记录不自动转为新开发任务。

## 当前入口

正式发布：[Cloudflare Pages发布流程与验证](production-deployment.md)。

正式参数：[环境变量模板与配置文件生成](runtime-configuration.md)。

最新表格规范：[表头与内容统一对齐](table-alignment.md)。

最新编号核对：[ID列与当前原版管理端对照](id-columns-original-parity.md)。

当前业务依据：[原版功能对照与纠偏](original-parity.md)、[实页操作核对](original-live-audit.md)及[套餐/优惠券/礼品卡续查](original-followup-audit.md)。历史阶段完成记录不代表当前全站已无差异。

当前表单与操作方案：[统一行尾菜单、弹窗尺寸和底部操作区](forms-and-actions.md)。

最新验收反馈：[订单加载、代码块复制与表单入口精简](form-simplification.md)。

后续全局追查：[异步弹窗尺寸与高级入口清理](async-dialogs.md)。

最新列表规范：[多页面字段拆分、完整兑换码与四字批量入口](flat-lists.md)。

最新交互统一：[每组三页与Gemini讨论、实施与验证](gemini-interaction-review.md)。

最新使用规则：[操作、查询与表单使用复核](usability-review.md)，替代旧版批量入口迁移、逐条规则和敏感字段解锁方案。

列表更新与异常恢复：[自动更新规则及验证](auto-refresh.md)，日常刷新按钮已收起。

当前菜单方案：[侧栏分类](sidebar-navigation.md)，已按用户确认在本地实施。

优惠券新增页面：[使用记录与统计](coupon-reports.md)。

常用配置交互改造：[套餐与周期勾选、标签及配置表单](interactive-fields.md)。

全站布局与控件统一：[页面、操作区、表单和反馈规范](ui-consistency.md)。

主操作及多选规则复核：[逐页位置核查、多选范围与批量能力](selection-audit.md)。

| 内容                 | 入口                                                               |
| -------------------- | ------------------------------------------------------------------ |
| 本轮设计与工程打磨   | [联合审阅与改动记录](polish-review.md)                             |
| 侧栏功能与原端对照   | [23项用途、来源和收拢](sidebar-audit.md)                           |
| 已完成的迁移范围     | [13项完成清单](remaining-work.md)                                  |
| 迁移最终验收基线     | [v24报告](phase-twenty-four.md)、[验证记录](verification-v24.json) |
| API与维护约定        | [接口契约](contracts.md)、[覆盖矩阵](api-coverage.md)              |
| 独立留档，不混入本轮 | [后端、外部投递与部署事项](deferred-maintenance.md)                |

## 参考清单

- [独立管理端验收与剩余缺口](acceptance.md)
- [XBoard API 清单](api-inventory.md)
- [管理端页面与迁移清单](migration-status.md)

## 历史阶段归档

以下保留当时实现和验证证据；不作为当前待做事项。

<details>
<summary>展开各轮记录</summary>

- [第二批：核心操作与编辑流程收拢](phase-two.md)
- [第三批：套餐与权限组](phase-three.md)
- [第四批：服务器与机器管理](phase-four.md)
- [第五批：支付渠道与插件配置](phase-five.md)
- [第六批：公告与知识库](phase-six.md)
- [第七批：工单对话与处理](phase-seven.md)
- [第八批：单券优惠规则与生命周期](phase-eight.md)
- [第九批：礼品卡模板与兑换码管理](phase-nine.md)
- [第十批：审计日志与运行状态](phase-ten.md)
- [第十一批：系统设置与邮件模板](phase-eleven.md)
- [第十二批：后端内置主题兼容模块](phase-twelve.md)
- [第十三批：详细统计与流量记录](phase-thirteen.md)
- [第十四批：插件扩展菜单与标准 CRUD](phase-fourteen.md)
- [第十五批：插件上传、升级与文件删除](phase-fifteen.md)
- [第十六批：失败任务只读查看](phase-sixteen.md)
- [第十七批：全站回归与验收收拢](phase-seventeen.md)
- [第十八批：用户改密与 CSV 导出](phase-eighteen.md)
- [第十九批：队列主进程监控与历史统计边界](phase-nineteen.md)
- [第二十批：SMTP 与模板测试发送](phase-twenty.md)
- [第二十一批：连续补齐四个操作入口](phase-twenty-one.md)
- [第二十二批：选中导出、优惠券批量与原路由编辑](phase-twenty-two.md)
- [第二十三批：完整隔离后端HTTP与页面闭环](phase-twenty-three.md)
- [第二十四轮：前端迁移清单收拢](phase-twenty-four.md)

</details>

机器证据：[接口清单](api-inventory.json)、[覆盖矩阵](api-coverage.json)、[迁移清单](remaining-work.json)、[历史验证汇总](verification.json)、[v24证据目录](evidence)。
