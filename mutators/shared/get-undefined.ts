import type { MutatorContext } from 'mootant'

/**
 * Writes the missing value even if a binding shadows the global undefined.
 *
 * @param context - Mutator context of the file.
 * @returns An expression that always evaluates to undefined.
 */
export function getUndefined(context: MutatorContext): 'undefined' | 'void 0' {
  return context.syntax.isGlobalName('undefined') ? 'undefined' : 'void 0'
}
