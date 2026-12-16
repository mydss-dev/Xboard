import { useId, useState, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { isRecord, type RecordData } from '@/api/client'
import { Field } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { type FieldSpec } from '@/domain/forms'
import { changeProtocolField, vlessFlowOptions } from '@/domain/protocol'
import { hasNoRealityKeys } from '@/domain/node'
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
  const id = useId()
  const [revealed, setRevealed] = useState(false)
  // Use a masked text field where supported so password managers don't see a login form.
  // Fall back to a native mask rather than displaying the key in clear text.
  const maskedText = globalThis.CSS?.supports('-webkit-text-security', 'disc') === true
  return (
    <div className="field">
      <label htmlFor={id}>{spec.label}</label>
      <div className="relative">
        <Input
          id={id}
          type={revealed || maskedText ? 'text' : 'password'}
          autoComplete={maskedText ? 'off' : 'new-password'}
          autoCapitalize="none"
          spellCheck={false}
          placeholder={spec.placeholder}
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          className={!revealed && maskedText ? 'pr-11 [-webkit-text-security:disc]' : 'pr-11'}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-0 top-0 h-full w-10"
          aria-label={revealed ? '隐藏 Reality 私钥' : '显示 Reality 私钥'}
          onClick={() => setRevealed((current) => !current)}
        >
          {revealed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
      </div>
    </div>
  )
}
export function ProtocolFields({
  type,
  settings,
  allowKeyGeneration = false,
  savedSocksTls = false,
  onChange,
  echAction,
}: {
  type: string
  settings: RecordData
  allowKeyGeneration?: boolean
  savedSocksTls?: boolean
  onChange: (settings: RecordData) => void
  echAction?: ReactNode
}) {
  const fields: FieldSpec[] = []
  const generatePlaceholder =
    allowKeyGeneration && hasNoRealityKeys(settings) ? '留空自动生成' : undefined
  const tlsActive = ['hysteria', 'tuic', 'anytls'].includes(type) || Number(settings.tls) === 1
  // Both managed SOCKS inbounds are plain SOCKS. Preserve the existing
  // subscription setting for deployments that terminate TLS outside the node.
  if (type === 'socks' && savedSocksTls)
    fields.push({
      key: 'tls',
      label: '订阅 TLS',
      help: '仅保留既有订阅配置。节点本身不终止 TLS。',
      kind: 'number',
      options: [['0', '关闭 TLS'], ['1', '保留现有设置']],
    })
  if (['vless', 'vmess', 'trojan', 'http', 'naive'].includes(type)) {
    const modes: [string, string][] = [
      ['0', '关闭 TLS'],
      ['1', 'TLS'],
    ]
    if (['vless', 'trojan'].includes(type)) modes.push(['2', 'Reality'])
    fields.push({ key: 'tls', label: '安全层', kind: 'number', options: modes, required: type !== 'trojan' })
    if (['vless', 'vmess', 'trojan'].includes(type)) {
      const networks = ['tcp', 'ws', 'grpc', 'httpupgrade', 'h2']
      if (settings.network && !networks.includes(String(settings.network)))
        networks.push(String(settings.network))
      fields.push({
        key: 'network',
        label: '传输协议',
        required: true,
        options: networks.map((n) => [n, n.toUpperCase()]),
      })
    }
    if (Number(settings.tls) === 2)
      fields.push(
        { key: 'reality_settings.server_name', label: 'Reality 目标域名', required: true, placeholder: '例如：www.example.com' },
        {
          key: 'reality_settings.server_port',
          label: '目标端口',
          placeholder: '留空默认 443',
          kind: 'number',
          integer: true,
          min: 1,
          max: 65535,
        },
        {
          key: 'reality_settings.public_key',
          label: 'Reality 公钥',
          placeholder: generatePlaceholder ?? '与私钥配对填写',
          autoComplete: 'off',
        },
        {
          key: 'reality_settings.private_key',
          label: 'Reality 私钥',
          placeholder: generatePlaceholder ?? '与公钥配对填写',
        },
        {
          key: 'reality_settings.short_id',
          label: 'Short ID',
          placeholder: generatePlaceholder ?? '选填',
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
        options: vlessFlowOptions(settings.flow),
      })
  }
  if (type === 'shadowsocks')
    fields.push(
      {
        key: 'cipher',
        label: '加密方式',
        required: true,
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
        required: true,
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
      required: true,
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
        {fields.map((spec) => {
          const onFieldChange = (value: unknown) => {
            const next = changeProtocolField(settings, spec, value)
            if (type === 'trojan' && spec.key === 'tls_settings.server_name')
              next.server_name = value
            onChange(next)
          }
          const value = readPath(settings, spec.key)
          if (spec.key === 'reality_settings.private_key')
            return (
              <RealityPrivateKey
                key={spec.key}
                spec={spec}
                value={value}
                onChange={onFieldChange}
              />
            )
          const field = <Field key={spec.key} spec={spec} value={value} onChange={onFieldChange} />
          return spec.key === 'tls_settings.allow_insecure' || spec.key === 'tls.allow_insecure' ? (
            <div key={spec.key} className="md:self-end">{field}</div>
          ) : field
        })}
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
