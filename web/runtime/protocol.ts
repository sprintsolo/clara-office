import type { EmbedErrorCode, SavedFile } from '../embed/embed'

export type { SavedFile }

export const SET = 'embedded:set'
export const RENAME = 'embedded:rename'
export const KEPT_ELSEWHERE = 'kept:elsewhere'
export const OPEN_RECENT = 'embedded:open-recent'
export const FORGET = 'application-menu:forget'

/** Messages between the page (the renderer) and the worker (the main process). */
export type ToWorker =
  | {
      type: 'open'
      name: string
      bytes: ArrayBuffer | null
      language: string
      systemLocale?: string
      embedded?: boolean
      /** By name. What is not kept is `null`. */
      kept?: Record<string, string | null>
      recentFiles?: string[]
    }
  | { type: 'invoke'; id: number; channel: string; args: unknown[] }
  | { type: 'send'; channel: string; args: unknown[] }
  | { type: 'file'; path: string; file: File }
  | { type: 'media'; id: number; url: string }
  | { type: 'answer'; id: number; value: unknown }
  | { type: 'agent'; id: number; command: string; payload?: unknown }
  | { type: 'window-open-result'; id: number; ok: boolean; port?: MessagePort }
  | { type: 'window-closed'; id: number }

export type Refusal = Extract<
  EmbedErrorCode,
  'unsupported-type' | 'damaged' | 'too-large' | 'password-protected' | 'canceled'
>

export interface OpenFailure {
  reason?: Refusal
  file: string
  title: string
  detail: string
}

/** What only a window can do for the main process. */
export type Question =
  'message' | 'open' | 'save' | 'external' | 'video-poster' | 'keep' | 'kept-files'

export type ToPage =
  | { type: 'ready' }
  | { type: 'opened' }
  | { type: 'given-document-read' }
  | { type: 'failed'; message: string }
  | ({ type: 'open-failed' } & OpenFailure)
  | { type: 'result'; id: number; value?: unknown; error?: string }
  | { type: 'event'; channel: string; args: unknown[] }
  | { type: 'media'; id: number; body: Uint8Array | null; mime: string }
  | { type: 'ask'; id: number; what: Question; options: unknown }
  | ({ type: 'saved'; id: number } & SavedFile)
  | { type: 'unsaved'; unsaved: boolean }
  | { type: 'agent-result'; id: number; value?: unknown; error?: string }
  | { type: 'spell-word'; word: string; known: boolean; persist?: boolean }
  | { type: 'open-window'; id: number; url: string; width?: number; height?: number }
  | { type: 'close-window'; id: number }
  | { type: 'focus-window'; id?: number }

export type PageRole = 'cut' | 'copy' | 'paste' | 'selectAll' | 'togglefullscreen'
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
