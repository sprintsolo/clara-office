declare module 'interface-text:files' {
  import type { Lang } from '@genoffice/i18n'
  const files: Partial<Record<Lang, () => Promise<{ default: unknown[] }>>>
  export default files
}
