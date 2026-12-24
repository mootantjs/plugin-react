import type { MutatorContext, Replacement, TextEdit, AST } from 'mootant'

/**
 * Edits a JSX node in place and reports the first edit alone.
 *
 * @param target - Element, opening tag or attribute to change.
 * @param context - Mutator context of the file.
 * @param edits - Changes to apply, with the reported edit first.
 * @returns The replacement or null when Mootant cannot switch the node.
 */
export function editJsxElement(
  target: AST.JSXOpeningElement | AST.JSXAttribute | AST.JSXElement,
  context: MutatorContext,
  edits: [TextEdit, ...TextEdit[]],
): Replacement | null {
  let { sourceCode, syntax } = context
  return syntax.getJsxHost(target) ?
      {
        text: sourceCode.editText(target, edits),
        focus: edits[0],
        node: target,
      }
    : null
}

/**
 * Replaces both tags of a paired JSX element with a fragment and reports the
 * opening tag alone.
 *
 * @param element - Element with a closing tag.
 * @param context - Mutator context of the file.
 * @returns The replacement or null when Mootant cannot switch the element.
 */
export function unwrapJsxElement(
  element: AST.JSXElement,
  context: MutatorContext,
): Replacement | null {
  let { closingElement: close, openingElement: open } = element
  return editJsxElement(element, context, [
    { start: open.start, end: open.end, text: '<>' },
    { start: close!.start, end: close!.end, text: '</>' },
  ])
}
