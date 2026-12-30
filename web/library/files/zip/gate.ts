import {
  assertZipInflatesWithinLimits as assertWithinLimits,
  DEFAULT_ZIP_LIMITS,
  type ZipLimits,
} from '../../../../packages/zip-gate/src/index'

export * from '../../../../packages/zip-gate/src/index'

const passed = new WeakMap<Uint8Array, ZipLimits>()

/** GenOffice looks at a file again for each thing that it reads there. Once is enough. */
export async function assertZipInflatesWithinLimits(
  bytes: Uint8Array,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Promise<void> {
  if (passed.get(bytes) === limits) return
  await assertWithinLimits(bytes, limits)
  passed.set(bytes, limits)
}
