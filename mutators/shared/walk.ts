import type { AST } from 'mootant'

/**
 * Visits each node before its children without using the call stack. Push
 * children in reverse order so the first child is visited next.
 *
 * @param root - Root of the subtree.
 * @param visit - Return false to skip the children of the visited node.
 */
export function walk(root: AST.Node, visit: (node: AST.Node) => unknown): void {
  let stack = [root]
  while (stack.length > 0) {
    let node = stack.pop()!
    if (visit(node) === false) {
      continue
    }
    let keys = Object.keys(node)
    for (let index = keys.length - 1; index >= 0; index--) {
      let key = keys[index]!
      let value: unknown = Reflect.get(node, key)
      if (Array.isArray(value)) {
        for (let offset = value.length - 1; offset >= 0; offset--) {
          let child: unknown = value[offset]
          if (isNode(child)) {
            stack.push(child)
          }
        }
      } else if (key !== 'parent' && isNode(value)) {
        stack.push(value)
      }
    }
  }
}

/**
 * Distinguishes child nodes from source offsets, raw values and array holes.
 *
 * @param value - A field of a syntax node.
 * @returns Whether the field holds a syntax node.
 */
function isNode(value: unknown): value is AST.Node {
  return typeof value === 'object' && value !== null && 'type' in value
}
