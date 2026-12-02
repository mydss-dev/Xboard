import { useState } from 'react'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { preparePluginUpload, uploadPlugin, type PluginUploadPlan } from '@/domain/plugin-lifecycle'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { ErrorBox } from '@/components/common'
import { Input } from '@/components/ui/input'
export function PluginUpload({
  onClose,
  onSaved,
}: {
  onClose: () => void
  onSaved: (rows: RecordData[]) => void
}) {
  const { api } = useSession(),
    [file, setFile] = useState<File | null>(null),
    [plan, setPlan] = useState<PluginUploadPlan | null>(null),
    [checking, setChecking] = useState(false),
    [error, setError] = useState<unknown>(null),
    operation = useOperation()
  const label =
    plan?.kind === 'upgrade'
      ? '上传、升级并启用'
      : plan?.kind === 'replace'
        ? '替换插件文件'
        : '上传新插件'
  return (
    <EditorDialog
      title="上传插件包"
      description="插件包包含服务端代码，请选择可信来源；文件检查不代表代码审计。已安装插件会自动升级并启用。"
      dirty={!!file}
      busy={checking || operation.busy}
      blocked={!file || !plan || operation.reviewRequired}
      onClose={onClose}
      saveLabel={plan?.kind === 'upgrade' ? '上传升级并核对（自动启用）' : label + '并核对'}
      onSave={() => {
        if (
          file &&
          plan &&
          window.confirm(
            `${label}「${plan.pack.name}」至 ${plan.pack.version}？${plan.kind === 'upgrade' ? '后端将运行迁移/升级钩子并启用插件，可能立即影响业务。' : plan.kind === 'replace' ? '现有文件将被覆盖，插件仍未安装。' : '只上传文件，不自动安装或启用。'}`,
          )
        )
          operation.run(
            () => uploadPlugin(api, file, plan),
            (rows) => {
              onSaved(rows)
              onClose()
            },
          )
      }}
    >
      <label htmlFor="plugin-package" className="mb-2 block text-sm font-medium">
        ZIP 插件包
      </label>
      <Input
        id="plugin-package"
        type="file"
        accept=".zip,application/zip"
        disabled={checking || operation.busy || operation.reviewRequired}
        onChange={async (e) => {
          const f = e.target.files?.[0] ?? null
          setFile(f)
          setPlan(null)
          setError(null)
          operation.reset()
          if (!f) return
          setChecking(true)
          try {
            setPlan(await preparePluginUpload(api, f))
          } catch (e) {
            setError(e)
          } finally {
            setChecking(false)
          }
        }}
      />
      <p className="mt-3 text-sm text-muted-foreground">
        ZIP不超过10MiB；config.json在根目录或一层目录内，需有Plugin.php。已有插件须更高的三段数字版本；受保护插件不能覆盖。
      </p>
      {checking && (
        <p className="mt-4" role="status">
          正在检查文件和当前插件状态…
        </p>
      )}
      {error != null && <ErrorBox error={error} />}
      {plan && (
        <dl className="mt-5 grid gap-3 break-words rounded-lg border p-4 text-sm">
          <div>
            <dt className="text-muted-foreground">插件</dt>
            <dd>
              {plan.pack.name} · {plan.pack.code}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">文件版本</dt>
            <dd>
              {plan.previousVersion ?? '新增'} → {plan.pack.version}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">操作结果</dt>
            <dd>
              {plan.kind === 'upgrade'
                ? '覆盖文件，运行升级并自动启用'
                : plan.kind === 'replace'
                  ? '替换未安装插件的文件，不安装、不启用'
                  : '新增未安装插件，不安装、不启用'}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">包信息</dt>
            <dd>
              {plan.pack.type} · {plan.pack.entryCount}项 · 解压约
              {(plan.pack.expandedBytes / 1024).toFixed(1)}KiB
            </dd>
          </div>
        </dl>
      )}
      <OperationFeedback operation={operation} />
      {operation.reviewRequired && (
        <p className="mt-3 text-sm">
          关闭窗口，刷新列表核对版本、待升级标记、启用状态和配置；不要重复上传同一个包。后端失败也可能已经修改文件或执行部分迁移。
        </p>
      )}
    </EditorDialog>
  )
}
