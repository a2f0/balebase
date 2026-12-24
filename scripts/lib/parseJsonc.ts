/**
 * Parses JSONC whose root is an object, or returns undefined.
 *
 * Bun's parser stops after the first value, so a brace closed too early would
 * silently drop the rest of the file. Parsing the text as the first of two
 * array elements makes anything after that value an error or an extra element.
 */
export function parseJsoncObject(
  text: string,
): Record<string, unknown> | undefined {
  let values: unknown;
  try {
    values = Bun.JSONC.parse(`[${text}\n,null]`);
  } catch {
    return undefined;
  }
  if (!Array.isArray(values) || values.length !== 2) return undefined;
  const [root] = values as unknown[];
  return typeof root === "object" && root !== null && !Array.isArray(root)
    ? (root as Record<string, unknown>)
    : undefined;
}
