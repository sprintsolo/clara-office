/** `network.ts` takes this away from the worker, so the entry of the worker imports this module first. */
export const SiteRequest = globalThis.XMLHttpRequest
