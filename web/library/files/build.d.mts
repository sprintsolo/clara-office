import type { Plugin } from 'esbuild'

export function buildFiles(out: string): Promise<unknown>
export function pack(
  folder: string,
  destination: string,
): { file: string; size: number; unpackedSize: number }
export function inThePlaceOf(
  name: string,
  importers: RegExp,
  modules: ReadonlyMap<string, string>,
): Plugin
