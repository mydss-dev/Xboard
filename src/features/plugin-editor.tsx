import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { pluginConfig, pluginValues, savePluginConfig } from '@/domain/plugin'
import { dynamicDraft, dynamicChanges, dynamicSpecs } from '@/domain/dynamic'
import { canonical } from '@/domain/records'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Loading, ErrorBox } from '@/components/common'
import { DynamicFields } from '@/components/dynamic-fields'
import { Button } from '@/components/ui/button'
export function PluginDialog({ plugin, onClose }: { plugin: RecordData; onClose: () => void }) {
  const { api } = useSession(),
    [record, setRecord] = useState<RecordData | null>(null),
    [error, setError] = useState<unknown>(null),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setRecord(null)
    setError(null)
    pluginConfig(api, String(plugin.code))
      .then((r) => {
        if (active) setRecord(r)
      })
      .catch((e) => {
        if (active) setError(e)
      })
    return () => {
      active = false
    }
  }, [api, plugin.code, revision])
  if (!record)
    return (
      <EditorDialog
        title={plugin.name + ' · 配置'}
        description="读取完整配置，仅保存在此编辑窗口。"
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {error ? <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} /> : <Loading />}
      </EditorDialog>
    )
  return <PluginForm key={revision} plugin={plugin} record={record} onClose={onClose} />
}
function PluginForm({
  plugin,
  record,
  onClose,
}: {
  plugin: RecordData
  record: RecordData
  onClose: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => dynamicDraft(record, pluginValues(record))),
    [secrets, setSecrets] = useState(false),
    [loading, setLoading] = useState(false),
    values = pluginValues(source),
    dirty = canonical(draft) !== canonical(dynamicDraft(source, values)),
    fields = dynamicSpecs(source)
  function accept(saved: RecordData) {
    setSource(saved)
    setDraft(dynamicDraft(saved, pluginValues(saved)))
    setSecrets(false)
  }
  async function reload() {
    setLoading(true)
    try {
      accept(await pluginConfig(api, String(plugin.code)))
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '读取失败')
    } finally {
      setLoading(false)
    }
  }
  return (
    <EditorDialog
      title={plugin.name + ' · 配置'}
      description="保留接口返回的配置项与当前类型；未修改项继续携带原值。"
      dirty={dirty}
      busy={loading || operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onReload={reload}
      onSave={
        fields.length
          ? () =>
              operation.run(
                () =>
                  savePluginConfig(
                    api,
                    String(plugin.code),
                    source,
                    dynamicChanges(source, values, draft),
                  ),
                (saved) => {
                  accept(saved)
                  toast.success('插件配置已保存，回读一致')
                },
              )
          : undefined
      }
    >
      {fields.some((f) => f.sensitive) && (
        <Button
          className="mb-5"
          type="button"
          variant="outline"
          disabled={loading || operation.busy}
          onClick={() => setSecrets(!secrets)}
        >
          {secrets ? '收起敏感字段' : '编辑敏感字段（含密钥）'}
        </Button>
      )}
      <DynamicFields
        schema={source}
        draft={draft}
        editSecrets={secrets}
        onChange={(key, value) => {
          setDraft({ ...draft, [key]: value })
          operation.clearVerified()
        }}
      />
      {!fields.length && (
        <p className="text-sm text-muted-foreground">
          此插件没有全局配置项。支付插件的渠道密钥在支付渠道中配置。
        </p>
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
