export function buildFiles(out: string): Promise<unknown>
export function pack(
  folder: string,
  destination: string,
): { file: string; size: number; unpackedSize: number }
