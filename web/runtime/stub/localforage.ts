/** Univer keeps number formats that a person typed in a database of its own. Here they end with the tab. */
const values = new Map<string, unknown>()

export default {
  getItem: async (key: string) => values.get(key) ?? null,
  async setItem(key: string, value: unknown) {
    values.set(key, value)
    return value
  },
  removeItem: async (key: string) => void values.delete(key),
  clear: async () => values.clear(),
  key: async (index: number) => [...values.keys()][index] ?? null,
  keys: async () => [...values.keys()],
  async iterate(visit: (value: unknown, key: string, position: number) => unknown) {
    let position = 0
    for (const [key, value] of values) visit(value, key, ++position)
  },
}
