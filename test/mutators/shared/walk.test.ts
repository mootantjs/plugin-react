import { describe, expect, it } from 'vitest'
import { parseSync } from 'oxc-parser'

import { listMutations } from '../../helpers/list-mutations'
import { walk } from '../../../mutators/shared/walk'

describe.concurrent('walk', () => {
  it('visits children in order, skipping holes and parent links', () => {
    let { program } = parseSync('tree.ts', 'call(a, [b,, c]); d')
    Object.assign(program.body[0]!, { parent: program })
    let visited: string[] = []
    walk(program, node => {
      visited.push(node.type === 'Identifier' ? node.name : node.type)
    })
    expect(visited).toStrictEqual([
      'Program',
      'ExpressionStatement',
      'CallExpression',
      'call',
      'a',
      'ArrayExpression',
      'b',
      'c',
      'ExpressionStatement',
      'd',
    ])
  })

  it('skips only the descendants of a node that returns false', () => {
    let { program } = parseSync('tree.ts', 'call(a, [b, c], d)')
    let names: string[] = []
    walk(program, node => {
      if (node.type === 'Identifier') {
        names.push(node.name)
      }
      return node.type !== 'ArrayExpression'
    })
    expect(names).toStrictEqual(['call', 'a', 'd'])
  })

  it('lists a fallback after a deeply nested expression', async () => {
    let code = `const x = a${'&&b'.repeat(11_000)}
import { Suspense } from 'react'
<Suspense fallback={<Spinner />}><Widget /></Suspense>`
    let mutants = await listMutations(code, {
      mutators: { 'react/suspense-fallback': 'on' },
    })
    expect(mutants).toStrictEqual([code.replace('<Spinner />', 'null')])
  })
})
