/**
 * Checks the options of a mutator that has none, so an option that does nothing
 * stops the run instead of going unnoticed.
 *
 * @param options - Options from the configuration.
 * @returns What is wrong with the first option, or null when there is none.
 */
export function rejectOptions(options: object): string | null {
  let [name] = Object.keys(options)
  return name === undefined ? null : `"${name}" is not an option`
}
