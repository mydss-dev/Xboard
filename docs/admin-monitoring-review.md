# 管理端统计与队列只读接口修复草稿

日期：2026-12-02。基于 `b85bea16d0892decb4796352e92a431c173b6134`。本补丁尚未部署；前端v19的历史统计仍未启用，不能将本地补丁测试当作线上修复成功。

## 实际部署核对

通过用户已打开的aaPanel终端只读检查：实际服务是 `xboard-app` 容器，镜像 `mydss-xboard:subscription-origin-b85bea1`，PHP 8.2.36；容器工作目录 `/www`。宿主机目录 `/www/wwwroot/Xboard` 的checkout是 `5d26a3b32f73bde24accc2a3ab033c6538ce121d1`，并不是判断实际PHP源码版本的依据。

容器只挂载运行数据、日志、主题、插件、Redis、配置与环境文件，PHP应用代码在镜像内。宿主机git pull不等于更新服务；部署需要独立构建/替换应用镜像及回滚安排。未读取环境文件内容或数据库凭据。

容器内下列五个关键文件SHA-256，与仓库基准提交的LF原始内容逐项一致：

| 文件 | SHA-256 |
| --- | --- |
| app/Http/Controllers/V2/Admin/StatController.php | b203b46cbaf4d7b1b03b05076f9681869ea4727852377165ee1d2cc06f3bc4af |
| app/Http/Controllers/V2/Admin/SystemController.php | bdc19626a3ff8fee2c356dbb7ba2c55bce13eb579fbd28e7f8dc08e2aee9044f |
| app/Http/Routes/V2/AdminRoute.php | 69e30fcfd4ea0d7eb10f2d47c3b0f53c8e003408a768f9d5f22d0ca497d0088f |
| app/Providers/HorizonServiceProvider.php | 9b8db60cb46e3de76d93b959d70afdb0e8ba4c67789fa0089f392abe60049f7d |
| app/Services/StatisticalService.php | db77d38d26153fe4ed8aaea4c1ac4e541fcd6e37444827ea6f8fe7a15a7c18ab |

## 统计修复

`stat/getStatRecord` 原来调用依赖范围的服务，却没有设置startAt/endAt；在同版本依赖的隔离容器中复现查询构造异常。

现在接受 `type`（paid_total、commission_total、register_count）及可选 `start_date/end_date`（Y-m-d），按后端app.timezone查询，包含结束自然日。默认最近30个自然日；仅给结束日时从它向前取30日，仅给开始日时截止今天；拒绝非法日期、倒序和超过366个自然日的范围。

每次请求都重设两端，避免长驻服务残留范围；结束界限使用下一自然日而不是固定加86400秒，适应夏令时。响应保持data数组并增加实际range（start_date、end_date、timezone）。只有所选金额列换算为主货币单位，其他旧字段单位不变。除数改为100.0，使SQLite整数列也保留小数；MySQL仍按原有分→主货币换算。

## 队列接口衔接

`system/getQueueMasters` 原来直连Horizon控制器，因此除XBoard管理员鉴权外，还要求Horizon自己的Authenticate/Gate。现有生产Horizon Gate名单为空；此前真实API表现为普通管理200而队列403。

草稿将这个现有GET路由指向XBoard SystemController的只读方法。保留原admin和log中间件；匿名、员工和普通用户仍403，仅已有XBoard管理员可读取。**这会让XBoard管理员能够读取此前还需要Horizon额外授权的这一个进程快照端点，是明确的访问策略调整，部署前需要审阅确认。** 不更改HorizonServiceProvider、Horizon控制台、其独立Gate、账号角色或其他路由，不添加进程控制能力。

保留按主进程名称索引的原生JSON形状、环境/PID/状态、监督进程、工作分布及预设inactive条目；实时条目覆盖同名预设。响应只保留队列配置，裁剪完整options、命令、其他凭据与未知字段。

## 实测与限制

测试复用部署机器现有应用镜像中的PHP/Composer依赖，在另外两个一次性容器运行原版复现与修复回归；没有在生产应用进程中运行测试，没有启动应用entrypoint，没有挂载生产数据库、环境文件、Redis或其他生产数据。

容器参数：`--network none --read-only --user 0 --cap-drop ALL --cap-add DAC_OVERRIDE --security-opt no-new-privileges --pids-limit 64 --memory 256m --tmpfs /tmp`；只读挂载测试文件目录至 `/opt/check`。DAC_OVERRIDE仅用于读取镜像内已有权限的应用依赖；生产容器权限未修改。测试PHP使用Composer autoload，不bootstrap整个应用，数据库仅SQLite `:memory:`。

原版复现结果：`baseline=reproduced, problem=uninitialized range rejected by query builder`。

修复回归：**38项通过**。覆盖金额小数与非金额单位、首尾边界/空结果/默认值/仅给一端/366日上限、非法日期、服务复用、23小时和25小时夏令日；队列原生HTTP形状、实时与预设去重、敏感options裁剪，以及真实Laravel Router与真实XBoard Admin中间件的匿名/员工/普通用户拒绝和管理员成功。认证用户提供器与Horizon仓库是只读假数据，审计中间件只检查路由保留并在测试中替换为空操作，不宣称测试了真实Sanctum令牌、Redis心跳或审计写入。

运行：先安装生产Composer依赖（不执行安装脚本），然后：

```sh
MONITORING_VENDOR="$PWD/vendor/autoload.php" php tests/admin-monitoring.php
```

工作流只做lint/安装依赖/回归，不构建发布镜像、不部署。现有Docker发布工作流只监听master/new-dev，本草稿分支不触发它。

未改数据库结构、订阅域名、Node服务、插件生命周期或实际业务记录。真实接口修复后的返回、MySQL实际记录、Redis进程快照及前端历史统计启用，需部署到获准的独立环境后再验收。本补丁的线上应用和容器替换尚未执行。
