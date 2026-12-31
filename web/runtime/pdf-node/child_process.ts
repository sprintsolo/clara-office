export * from '../node/child_process'
export { default } from '../node/child_process'

export const spawnSync = (command: string) => ({
  error: Object.assign(new Error(`spawnSync ${command} ENOENT`), { code: 'ENOENT' }),
  status: null,
  stdout: null,
  stderr: null,
})
