import { isRecord, records, type XboardApi } from '@/api/client'
import { canonical, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { matchesRequestText } from '@/domain/request-text'
const names = ['verify', 'notify', 'remindExpire', 'remindTraffic', 'mailLogin']
const nameOf = (name: unknown) => {
  if (typeof name !== 'string' || !names.includes(name)) throw Error('邮件模板名称无效')
  return name
}
export async function mailList(api: XboardApi, signal?: AbortSignal) {
  return records(await api.admin('mail/template/list', undefined, { signal })).map((r) => {
    if (typeof r.customized !== 'boolean') throw Error('邮件模板状态格式不匹配')
    return {
      name: nameOf(r.name),
      label: typeof r.label === 'string' ? r.label : String(r.name),
      customized: r.customized === true,
      updatedAt: typeof r.updated_at === 'number' ? r.updated_at : null,
    }
  })
}
const variables = (v: unknown) => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !/^\w+$/.test(x)))
    throw Error('模板变量定义格式不匹配')
  return v as string[]
}
export function parseMail(d: unknown) {
  if (
    !isRecord(d) ||
    typeof d.subject !== 'string' ||
    typeof d.content !== 'string' ||
    typeof d.customized !== 'boolean'
  )
    throw Error('邮件模板响应格式不匹配')
  return {
    name: nameOf(d.name),
    label: typeof d.label === 'string' ? d.label : String(d.name),
    customized: d.customized,
    subject: d.subject,
    content: d.content,
    required: variables(d.required_vars),
    optional: variables(d.optional_vars),
  }
}
export type MailDetail = ReturnType<typeof parseMail>
export async function mailDetail(api: XboardApi, name: string, signal?: AbortSignal) {
  const detail = parseMail(
    await api.admin('mail/template/get?name=' + encodeURIComponent(nameOf(name)), undefined, {
      signal,
    }),
  )
  if (detail.name !== name) throw Error('邮件模板身份不匹配')
  return detail
}
export function mailPayload(source: MailDetail, draft: { subject: string; content: string }) {
  if (!draft.subject.trim() || draft.subject.length > 255) throw Error('邮件主题需要 1–255 个字符')
  if (!draft.content.trim()) throw Error('邮件正文不能为空')
  const missing = source.required.filter((v) => !draft.content.includes('{{' + v + '}}'))
  if (missing.length)
    throw Error('正文缺少必要占位符：' + missing.map((v) => '{{' + v + '}}').join('、'))
  return { name: nameOf(source.name), subject: draft.subject, content: draft.content }
}
async function fresh(api: XboardApi, source: MailDetail) {
  const current = await mailDetail(api, source.name)
  if (canonical(current) !== canonical(source))
    throw Error('模板或变量定义已被其他操作更新，请重新加载')
  return current
}
export async function saveMail(
  api: XboardApi,
  source: MailDetail,
  draft: { subject: string; content: string },
) {
  const payload = mailPayload(source, draft)
  await fresh(api, source)
  return verifiedMutation({
    write: () => api.admin('mail/template/save', payload),
    read: () => mailDetail(api, source.name),
    verify: (saved) => {
      if (
        !saved.customized ||
        !matchesRequestText(payload.subject, saved.subject) ||
        !matchesRequestText(payload.content, saved.content) ||
        canonical(saved.required) !== canonical(source.required) ||
        canonical(saved.optional) !== canonical(source.optional)
      )
        throw new ReadbackError(['邮件模板主题/正文/变量'])
    },
  })
}
export async function resetMail(api: XboardApi, source: MailDetail) {
  if (!source.customized) throw Error('当前已是默认模板')
  await fresh(api, source)
  return verifiedMutation({
    write: () => api.admin('mail/template/reset', { name: source.name }),
    read: () => mailDetail(api, source.name),
    verify: (saved) => {
      if (
        saved.customized ||
        canonical(saved.required) !== canonical(source.required) ||
        canonical(saved.optional) !== canonical(source.optional)
      )
        throw new ReadbackError(['默认模板状态/变量'])
    },
  })
}
const examples: Record<string, string> = {
  name: '示例站点',
  url: 'https://example.invalid',
  code: '123456',
  content: '这是一条示例通知，预览不会发送邮件。',
  link: 'https://example.invalid/login?token=preview-only',
}
export function renderMailSample(text: string) {
  return text.replace(
    /\{\{\s*([a-zA-Z0-9_.-]+)(?:\|([^}]*))?\s*\}\}/g,
    (match, key: string, fallback: string | undefined) =>
      Object.hasOwn(examples, key)
        ? examples[key]
        : fallback !== undefined
          ? fallback.trim()
          : match,
  )
}
