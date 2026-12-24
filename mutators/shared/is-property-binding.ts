import type { AST } from 'mootant'

/**
 * Matches a binding like { children: content } by its property name and the
 * identifier it declares. A default or a nested pattern changes the value.
 *
 * @param pattern - Parameter or variable pattern.
 * @param identifier - Identifier that declares the binding.
 * @param name - Expected property name.
 * @returns Whether the binding takes this property directly.
 */
export function isPropertyBinding(
  pattern: AST.Node,
  identifier: AST.Node,
  name: string,
): boolean {
  return (
    pattern.type === 'ObjectPattern' &&
    pattern.properties.some(
      property =>
        property.type === 'Property' &&
        !property.computed &&
        property.value === identifier &&
        ((property.key.type === 'Identifier' && property.key.name === name) ||
          (property.key.type === 'Literal' && property.key.value === name)),
    )
  )
}
