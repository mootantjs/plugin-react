import { describe, expect, it } from 'vitest'

import { listMutations } from '../../helpers/list-mutations'

describe('getUndefined', () => {
  it.each([
    [
      'event-handler',
      'function View({onClick}){ const undefined=onClick;return <button onClick={onClick}/> }',
      'onClick',
    ],
    [
      'event-handler',
      'function View({onClick:undefined}){ return <button onClick={undefined}/> }',
      'undefined',
    ],
    [
      'forwarded-ref',
      'function View({ref}){ const undefined=ref;return <input ref={ref}/> }',
      'ref',
    ],
    [
      'element-key',
      'function View({id}){ const undefined=id;return <input key={id}/> }',
      'id',
    ],
    [
      'element-key',
      'function View({id:undefined}){ return <input key={undefined}/> }',
      'undefined',
    ],
    [
      'element-key',
      'function View({id}){ const undefined=id;return items.map(() => <input key={id}/>) }',
      'id',
    ],
  ])(
    'uses void 0 for a shadowed undefined in %s on %s',
    async (id, code, original) => {
      let result = await listMutations(code, {
        mutators: { [`react/${id}`]: 'on' },
      })
      expect(result).toStrictEqual([
        code.replace(`={${original}}`, '={void 0}'),
      ])
    },
  )
})
