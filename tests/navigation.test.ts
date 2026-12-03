import { expect, it } from 'vitest'
import {
  navigation,
  menuTarget,
  sectionForPath,
  sectionPreferences,
  expandSection,
  sectionExpanded,
  navigationLabel,
} from '../src/app/navigation'

it('retains twenty core sidebar destinations plus overview, with optional pages mapped to their parent', () => {
  const paths = navigation.flatMap((group) => group.items.map(([path]) => path))
  expect(new Set(paths).size).toBe(20)
  expect(paths).toEqual(
    expect.arrayContaining([
      '/users',
      '/nodes',
      '/plans',
      '/orders',
      '/settings',
      '/plugins',
      '/audit',
      '/statistics',
      '/system',
    ]),
  )
  expect(menuTarget('/themes')).toBe('/settings')
  expect(menuTarget('/plugin-extensions/qa/records')).toBe('/plugins')
  expect(sectionForPath('/themes')).toBe('system')
  expect(sectionForPath('/plugin-extensions')).toBe('system')
  expect(navigationLabel('/themes')).toBe('内置主题')
})
it('only expands the target section, retaining other open and manually closed sections', () => {
  expect(navigation.map((group) => sectionExpanded({}, group.id, false))).toEqual([
    true,
    true,
    true,
    true,
    false,
  ])
  expect(navigation.map((group) => sectionExpanded({}, group.id, true))).toEqual([
    false,
    false,
    false,
    false,
    false,
  ])
  expect(sectionExpanded({ users: false }, 'users', false)).toBe(false)
  expect(sectionExpanded({ users: true }, 'users', true)).toBe(true)
  expect(sectionExpanded({}, 'plugin:qa', false)).toBe(false)
  const manual = { users: false, network: true, system: false }
  expect(expandSection(manual, 'system')).toEqual({ users: false, network: true, system: true })
  expect(manual).toEqual({ users: false, network: true, system: false })
  expect(expandSection({}, sectionForPath('/'))).toEqual({})
  expect(expandSection({}, sectionForPath('/orders'))).toEqual({ subscriptions: true })
})
it('ignores malformed or unrelated stored preferences, preserving only boolean section choices', () => {
  expect(sectionPreferences(null)).toEqual({})
  expect(sectionPreferences(['users'])).toEqual({})
  expect(
    sectionPreferences(
      JSON.parse(
        '{"users":false,"network":true,"system":"false","unknown":true,"__proto__":true,"plugin:qa":false}',
      ),
    ),
  ).toEqual({ users: false, network: true, 'plugin:qa': false })
})
