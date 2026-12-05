import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  newNode,
  duplicateNode,
  createNode,
  updateNodes,
  sortNodes,
  nodeTypes,
} from '../src/domain/node-operations'
import { nodePayload } from '../src/domain/node'
import { changeProtocolPath } from '../src/domain/protocol'
const json = (data: unknown) => new Response(JSON.stringify({ data }))
const api = (f: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', f)
it('starts every supported protocol off the subscription list with the backend enabled default', () => {
  for (const type of nodeTypes) {
    const node = newNode(type)
    expect(node).toMatchObject({
      type,
      enabled: true,
      show: false,
      machine_id: null,
      group_ids: [],
    })
    expect(() =>
      nodePayload({ ...node, name: 'fixture', host: 'fixture.invalid' }, {}),
    ).not.toThrow()
  }
})
it('copies via the original API and retains enabled state, machine and protocol settings', async () => {
  const source = {
    ...newNode(),
    id: 7,
    name: 'live',
    show: true,
    enabled: true,
    machine_id: 3,
    code: 'private',
    u: 10,
    d: 20,
    protocol_settings: { tls: 2, reality_settings: { private_key: 'fixture' } },
  }
  const copied = { ...source, id: 8, show: false, code: null, u: 0, d: 0 },
    f = vi
      .fn()
      .mockResolvedValueOnce(json([source]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json([source, copied]))
  const rows = await duplicateNode(api(f), source)
  expect(rows[1]).toMatchObject({
    enabled: true,
    machine_id: 3,
    name: 'live',
    show: false,
    code: null,
    u: 0,
    d: 0,
    protocol_settings: source.protocol_settings,
  })
  expect(f.mock.calls[1][0]).toContain('/server/manage/copy')
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 7 })
})

it('accepts backend protocol defaults on create without ignoring input loss', async () => {
  const draft = { ...newNode(), name: 'fixture', host: 'fixture.invalid' }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(
      json([
        {
          ...draft,
          id: 11,
          rate: '1.00',
          protocol_settings: { tls: 0, network: 'tcp', multiplex: { enabled: false } },
        },
      ]),
    )
  expect((await createNode(api(f), draft)).id).toBe(11)
})
it('updates only selected IDs and sends explicit false values', async () => {
  const original = { ...newNode(), id: 11, show: true }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([original]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...original, show: false }]))
  await updateNodes(api(f), [original], { show: false })
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ ids: [11], show: 0 })
})
it('sorts the full node set using the actual root-array contract', async () => {
  const nodes = [{ id: 1 }, { id: 2 }]
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(nodes))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([...nodes].reverse()))
  await sortNodes(api(f), nodes, [2, 1])
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual([
    { id: 2, order: 1 },
    { id: 1, order: 2 },
  ])
})
it('rejects incomplete sort sets before any request', async () => {
  const f = vi.fn()
  await expect(sortNodes(api(f), [{ id: 1 }, { id: 2 }], [1])).rejects.toThrow('完整节点集合')
  expect(f).not.toHaveBeenCalled()
})
it('structured protocol edits preserve hidden ECH, Reality and custom fields', () => {
  const source = {
    tls_settings: { server_name: 'old', ech: { key_path: '/tmp/fixture', enabled: true } },
    reality_settings: { private_key: 'fixture' },
    multiplex: { brutal: { enabled: true } },
  }
  const updated = changeProtocolPath(source, 'tls_settings.server_name', 'new')
  expect(updated).toEqual({
    ...source,
    tls_settings: { ...source.tls_settings, server_name: 'new' },
  })
  expect(source.tls_settings.server_name).toBe('old')
})
