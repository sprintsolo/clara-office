/** Node's globals that reach the network, and the storage that newer versions warn about when jsdom is set up. */
globalThis.fetch = async () => {
  throw new TypeError('clara-office makes no network request')
}
for (const name of ['WebSocket', 'EventSource', 'localStorage', 'sessionStorage'])
  Reflect.deleteProperty(globalThis, name)
