import type { ReactNode } from 'react'
import { isRecord, type RecordData } from '@/api/client'
import { Field } from '@/components/common'
import { type FieldSpec } from '@/domain/forms'
import { changeProtocolField } from '@/domain/protocol'
import { protocolAdvancedSections } from '@/domain/node-advanced-fields'
function readPath(record: RecordData, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), record)
}
export function ProtocolFields({
  type,
  settings,
  onChange,
  echAction,
}: {
  type: string
  settings: RecordData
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
        { key: 'reality_settings.public_key', label: 'Reality 公钥', placeholder: '粘贴 Reality 公钥' },
        { key: 'reality_settings.private_key', label: 'Reality 私钥', placeholder: '粘贴 Reality 私钥', kind: 'password' },
        { key: 'reality_settings.short_id', label: 'Short ID', placeholder: '例如：0123abcd' },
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
  return (
    <div className="space-y-5">
      <div className="form-grid">
        {fields.map((spec) => (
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
        ))}
      </div>
      {protocolAdvancedSections(type).map((section) => (
        <details key={section.label} className="rounded-lg border p-4">
          <summary className="cursor-pointer text-sm font-medium">{section.label}</summary>
          <div className="form-grid mt-4">
            {section.fields.map((spec) => (
              <Field
                key={spec.key}
                spec={spec}
                value={readPath(settings, spec.key)}
                onChange={(value) => onChange(changeProtocolField(settings, spec, value))}
              />
            ))}
          </div>
          {section.label === 'ECH' && tlsActive && echAction && (
            <div className="mt-4">{echAction}</div>
          )}
        </details>
      ))}
    </div>
  )
}
