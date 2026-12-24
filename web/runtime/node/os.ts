export const tmpdir = (): string => '/tmp'
export const homedir = (): string => '/home'
export const platform = (): string => 'linux'
export const userInfo = () => ({ username: '', homedir: '/home', uid: 0, gid: 0, shell: null })
export const cpus = () => Array.from({ length: navigator.hardwareConcurrency || 1 }, () => ({}))
export const EOL = '\n'
export default { tmpdir, homedir, platform, userInfo, cpus, EOL }
