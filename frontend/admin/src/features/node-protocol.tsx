import { useState, type ReactNode } from 'react'
import { isRecord, type RecordData } from '@/api/client'
import { Field } from '@/components/common'
import { Button } from '@/components/ui/button'
import { type FieldSpec } from '@/domain/forms'
import { changeProtocolField } from '@/domain/protocol'
import { protocolAdvancedSections } from '@/domain/node-advanced-fields'
function readPath(record: RecordData, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), record)
}
function RealityPrivateKey({
  spec,
  value,
  onChange,
}: {
  spec: FieldSpec
  value: unknown
  onChange: (value: unknown) => void
}) {
  const [editing, setEditing] = useState(false)
  if (editing) return <Field spec={spec} value={value} onChange={onChange} />
  const configured = typeof value === 'string' && value.length > 0
  return (
    <div className="field">
      <span className="text-sm font-medium">{spec.label}</span>
      <div className="flex min-h-9 items-center justify-between gap-2 rounded-md border px-3">
        <span className="text-sm text-muted-foreground">{configured ? '已设置' : '未设置'}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="编辑 Reality 私钥"
          onClick={() => setEditing(true)}
        >
          编辑
        </Button>
      </div>
    </div>
  )
}
export function ProtocolFields({
  type,
  settings,
  creating = false,
  onChange,
  echAction,
}: {
  type: string
  settings: RecordData
  creating?: boolean
  onChange: (settings: RecordData) => void
  echAction?: ReactNode
}) {
  const fields: FieldSpec[] = []
  const tlsActive = ['hysteria', 'tuic', 'anytls'].includes(type) || Number(settings.tls) === 1
  if (['vless', 'vmess', 'trojan', 'socks', 'http', 'naive'].includes(type)) {
    const modes: [string, string][] = [
      ['0', '关闭 TLS'],
      ['1', 'TLS'],
    ]
    if (['vless', 'trojan'].includes(type)) modes.push(['2', 'Reality'])
    fields.push({ key: 'tls', label: '安全层', kind: 'number', options: modes })
    if (['vless', 'vmess', 'trojan'].includes(type)) {
      const networks = ['tcp', 'ws', 'grpc', 'httpupgrade', 'h2']
      if (settings.network && !networks.includes(String(settings.network)))
        networks.push(String(settings.network))
      fields.push({
        key: 'network',
        label: '传输协议',
        options: networks.map((n) => [n, n.toUpperCase()]),
      })
    }
    if (Number(settings.tls) === 2)
      fields.push(
        { key: 'reality_settings.server_name', label: 'Reality 目标域名', placeholder: '例如：www.example.com' },
        {
          key: 'reality_settings.server_port',
          label: '目标端口',
          placeholder: '例如：443',
          kind: 'number',
          integer: true,
          min: 1,
          max: 65535,
        },
        {
          key: 'reality_settings.public_key',
          label: 'Reality 公钥',
          placeholder: creating ? '公钥和私钥均留空时自动生成' : '粘贴 Reality 公钥',
          autoComplete: 'off',
        },
        {
          key: 'reality_settings.private_key',
          label: 'Reality 私钥',
          placeholder: '粘贴 Reality 私钥',
          kind: 'password',
          autoComplete: 'new-password',
        },
        {
          key: 'reality_settings.short_id',
          label: 'Short ID',
          placeholder: creating ? '自动生成密钥时一并生成' : '例如：0123abcd',
          autoComplete: 'off',
        },
      )
    else if (Number(settings.tls) === 1)
      fields.push(
        { key: 'tls_settings.server_name', label: 'TLS SNI', placeholder: '选填' },
        { key: 'tls_settings.allow_insecure', label: '允许不安全 TLS', kind: 'boolean' },
      )
    if (settings.network === 'ws')
      fields.push(
        { key: 'network_settings.path', label: 'WebSocket 路径', placeholder: '例如：/ws' },
        { key: 'network_settings.headers.Host', label: 'WebSocket Host', placeholder: '选填' },
      )
    if (settings.network === 'grpc')
      fields.push({ key: 'network_settings.serviceName', label: 'gRPC 服务名称', placeholder: '例如：proxy' })
    if (type === 'vless')
      fields.push({
        key: 'flow',
        label: 'Flow',
        placeholder: '选填，例如：xtls-rprx-vision',
      })
  }
  if (type === 'shadowsocks')
    fields.push(
      {
        key: 'cipher',
        label: '加密方式',
        options: [
          'aes-128-gcm',
          'aes-256-gcm',
          'chacha20-ietf-poly1305',
          '2022-blake3-aes-128-gcm',
          '2022-blake3-aes-256-gcm',
          '2022-blake3-chacha20-poly1305',
          String(settings.cipher ?? 'aes-128-gcm'),
        ]
          .filter((n, i, a) => a.indexOf(n) === i)
          .map((n) => [n, n]),
      },
      {
        key: 'obfs',
        label: '混淆类型',
        options: [
          ['', '无'],
          ['http', 'HTTP'],
          ['tls', 'TLS'],
        ],
      },
    )
  if (['hysteria', 'tuic', 'anytls'].includes(type))
    fields.push(
      { key: 'tls.server_name', label: 'TLS SNI', placeholder: '选填' },
      { key: 'tls.allow_insecure', label: '允许不安全 TLS', kind: 'boolean' },
    )
  if (type === 'hysteria')
    fields.push(
      {
        key: 'version',
        label: '协议版本',
        kind: 'number',
        options: [
          ['1', 'Hysteria 1'],
          ['2', 'Hysteria 2'],
        ],
      },
      { key: 'bandwidth.up', label: '上行带宽（Mbps）', placeholder: '选填', kind: 'number', integer: true, min: 0 },
      { key: 'bandwidth.down', label: '下行带宽（Mbps）', placeholder: '选填', kind: 'number', integer: true, min: 0 },
    )
  if (type === 'tuic')
    fields.push({
      key: 'congestion_control',
      label: '拥塞控制',
      options: [
        ['cubic', 'CUBIC'],
        ['bbr', 'BBR'],
        ['new_reno', 'New Reno'],
      ],
    })
  if (type === 'mieru')
    fields.push({
      key: 'transport',
      label: '传输方式',
      options: [
        ['TCP', 'TCP'],
        ['UDP', 'UDP'],
      ],
    })
  const renderAdvanced = (spec: FieldSpec) => (
    <Field
      key={spec.key}
      spec={spec}
      value={readPath(settings, spec.key)}
      onChange={(value) => onChange(changeProtocolField(settings, spec, value))}
    />
  )
  const enabled = (spec: FieldSpec) => {
    const flag = readPath(settings, spec.key)
    return flag === true || flag === 1 || flag === '1'
  }
  return (
    <div className="space-y-5">
      <div className="form-grid">
        {fields.map((spec) =>
          spec.key === 'reality_settings.private_key' ? (
            <RealityPrivateKey
              key={spec.key}
              spec={spec}
              value={readPath(settings, spec.key)}
              onChange={(value) => onChange(changeProtocolField(settings, spec, value))}
            />
          ) : (
            <Field
              key={spec.key}
              spec={spec}
              value={readPath(settings, spec.key)}
              onChange={(value) => {
                const next = changeProtocolField(settings, spec, value)
                if (type === 'trojan' && spec.key === 'tls_settings.server_name')
                  next.server_name = value
                onChange(next)
              }}
            />
          ),
        )}
      </div>
      {protocolAdvancedSections(type).map(({ label, fields: [toggle, ...options] }) => {
        const active = enabled(toggle)
        const multiplex = toggle.key === 'multiplex.enabled'
        const brutal = options.find((field) => field.key === 'multiplex.brutal.enabled')
        const ech = toggle.key.endsWith('.ech.enabled')
        return (
          <details key={toggle.key} className="group rounded-lg border p-4">
            <summary className="cursor-pointer text-sm font-medium">
              {label}
              <span className="ml-2 text-xs font-normal text-muted-foreground group-open:hidden">
                {active ? '已开启' : '已关闭'}
              </span>
            </summary>
            <div className="mt-4 space-y-4">
              {renderAdvanced(toggle)}
              {active &&
                (multiplex ? (
                  <>
                    <div className="form-grid">
                      {options
                        .filter(
                          (field) =>
                            !field.key.startsWith('multiplex.brutal.') && field.kind !== 'boolean',
                        )
                        .map(renderAdvanced)}
                    </div>
                    <div className="form-grid">
                      {options.filter((field) => field.kind === 'boolean').map(renderAdvanced)}
                    </div>
                    {brutal && enabled(brutal) && (
                      <div className="form-grid">
                        {options
                          .filter(
                            (field) =>
                              field.key.startsWith('multiplex.brutal.') && field.kind !== 'boolean',
                          )
                          .map(renderAdvanced)}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-4">{options.map(renderAdvanced)}</div>
                ))}
              {ech && tlsActive && echAction && <div>{echAction}</div>}
            </div>
          </details>
        )
      })}
    </div>
  )
}
