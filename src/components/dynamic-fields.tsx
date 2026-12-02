import { type RecordData } from '@/api/client'
import { dynamicSpecs } from '@/domain/dynamic'
import { Field } from '@/components/common'
export function DynamicFields({
  schema,
  draft,
  onChange,
  editSecrets,
}: {
  schema: RecordData
  draft: RecordData
  onChange: (key: string, value: unknown) => void
  editSecrets: boolean
}) {
  return (
    <div className="form-grid">
      {dynamicSpecs(schema).map((spec) =>
        spec.sensitive && !editSecrets ? (
          <div className="field" key={spec.key}>
            <p className="font-medium">{spec.label}</p>
            <p>敏感值已载入并保留，开启敏感字段编辑后可修改。</p>
          </div>
        ) : (
          <Field
            key={spec.key}
            spec={{
              ...spec,
              hint: spec.supported ? spec.hint : '暂不支持此字段类型，按原值保留。',
            }}
            value={draft[spec.key]}
            onChange={(value) => onChange(spec.key, value)}
          />
        ),
      )}
    </div>
  )
}
