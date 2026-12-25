globalThis.fetch = async () => {
  throw new TypeError('clara-office makes no network request')
}
const NETWORK = ['WebSocket', 'EventSource']
// Node 26 prints a warning when GenOffice's jsdom setup looks at them.
const STORAGE = ['localStorage', 'sessionStorage']
for (const name of [...NETWORK, ...STORAGE]) Reflect.deleteProperty(globalThis, name)
