declare module 'spelling:en.aff' {
  const url: string
  export default url
}

declare module 'spelling:en.dic' {
  const url: string
  export default url
}

declare module 'spelling:ko.aff' {
  const url: string
  export default url
}

declare module 'spelling:ko.dic' {
  const url: string
  export default url
}

declare module 'hunspell-wasm/wasm/hunspell.js' {
  export interface HunspellWasmModule {
    HEAPU8: Uint8Array
    HEAPU32: Uint32Array
    FS: {
      writeFile(path: string, data: string | Uint8Array): void
      unlink(path: string): void
    }
    _malloc(size: number): number
    _free(ptr: number): void
    _Hunspell_create(affPath: number, dicPath: number): number
    _Hunspell_spell(handle: number, word: number): number
    _Hunspell_suggest(handle: number, listPtr: number, word: number): number
    _Hunspell_free_list(handle: number, listPtr: number, count: number): void
    _Hunspell_add(handle: number, word: number): number
  }
  export interface HunspellModuleOptions {
    locateFile?: (path: string) => string
    wasmBinary?: Uint8Array
    instantiateWasm?: (
      imports: WebAssembly.Imports,
      receiveInstance: (instance: WebAssembly.Instance) => void,
    ) => WebAssembly.Exports
  }
  export default function createHunspellModule(
    options?: HunspellModuleOptions,
  ): Promise<HunspellWasmModule>
}
