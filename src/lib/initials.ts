/** The letters of a name's first and last words: "Ana Maria Pop" → ["A", "P"]. Takes "A.P." (see publicNames.ts) too. */
export function nameLetters(name: string): string[] {
  const words = name.split(/[\s.]+/).filter(Boolean)
  const shown = words.length > 1 ? [words[0], words[words.length - 1]] : words
  return shown.map(word => [...word][0].toUpperCase())
}
