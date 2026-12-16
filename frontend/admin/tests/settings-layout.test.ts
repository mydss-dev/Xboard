import { describe, expect, it } from 'vitest'
import { settingsSections } from '@/domain/settings-layout'

describe('settings layout', () => {
  it('keeps switches next to related settings without changing values', () => {
    const entries: [string, unknown][] = [
      ['commission_auto_check_enable', false],
      ['invite_commission', 0],
      ['withdraw_close_enable', true],
      ['commission_withdraw_limit', 120],
    ]
    expect(settingsSections('invite', entries)).toEqual([
      {
        title: '佣金规则',
        fields: [
          ['invite_commission', 0],
          ['commission_auto_check_enable', false],
        ],
      },
      {
        title: '提现规则',
        fields: [
          ['withdraw_close_enable', true],
          ['commission_withdraw_limit', 120],
        ],
      },
    ])
  })

  it('keeps unmapped fields in their original category and skips empty sections', () => {
    expect(settingsSections('site', [['new_field', null]])).toEqual([
      { title: '其他设置', fields: [['new_field', null]] },
    ])
    expect(settingsSections('new_category', [['field', 'abc']])).toEqual([
      { title: '其他设置', fields: [['field', 'abc']] },
    ])
    expect(settingsSections('email', [])).toEqual([])
  })
})
