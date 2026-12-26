/** Messages between the page (the renderer) and the worker (the main process). */
export type ToWorker =
  | {
      type: 'open'
      name: string
      bytes: ArrayBuffer | null
      language: string
      systemLocale?: string
    }
  | { type: 'invoke'; id: number; channel: string; args: unknown[] }
  | { type: 'send'; channel: string; args: unknown[] }
  | { type: 'file'; path: string; file: File }
  | { type: 'media'; id: number; url: string }
  | { type: 'answer'; id: number; value: unknown }
  | { type: 'agent'; id: number; command: string; payload?: unknown }

export interface OpenFailure {
  file: string
  title: string
  detail: string
}

/** What only a window can do for the main process. */
export type Question = 'message' | 'open' | 'save' | 'external'

export type ToPage =
  | { type: 'ready' }
  | { type: 'opened' }
  | { type: 'failed'; message: string }
  | ({ type: 'open-failed' } & OpenFailure)
  | { type: 'result'; id: number; value?: unknown; error?: string }
  | { type: 'event'; channel: string; args: unknown[] }
  | { type: 'media'; id: number; body: Uint8Array | null; mime: string }
  | { type: 'ask'; id: number; what: Question; options: unknown }
  | { type: 'saved'; name: string; bytes: Uint8Array }
  | { type: 'unsaved'; unsaved: boolean }
  | { type: 'agent-result'; id: number; value?: unknown; error?: string }
  | { type: 'spell-word'; word: string; known: boolean; persist?: boolean }

export type PageRole = 'cut' | 'copy' | 'selectAll' | 'togglefullscreen'
export type MenuAction = { role: PageRole } | { id: number }
export type MenuEntry =
  | { type: 'separator' }
  | { type: 'submenu'; label: string; enabled?: boolean; entries: MenuEntry[] }
  | {
      type: 'command'
      label: string
      enabled: boolean
      checked?: boolean
      accelerator?: string
      action: MenuAction
    }
