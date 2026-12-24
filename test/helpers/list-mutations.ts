import type { ListMutantsOptions } from 'mootant/testing'

import { listMutants } from 'mootant/testing'

import { react } from '../../index'

/**
 * Lists the mutants of a TSX snippet with the plugin registered as `react`.
 *
 * @param code - Code of the snippet.
 * @param options - Mutators and presets to apply; `react/effect-dependencies`
 *   is on when no mutators are given.
 * @returns Each mutated version of the snippet, sorted.
 */
export async function listMutations(
  code: string,
  options: Pick<ListMutantsOptions, 'mutators' | 'extends'> = {},
): Promise<string[]> {
  let { mutators = { 'react/effect-dependencies': 'on' } } = options
  let { mutants } = await listMutants({
    ...options,
    filename: 'example.tsx',
    plugins: { react },
    mutators,
    code,
  })
  return mutants.map(mutant => mutant.code).toSorted()
}
