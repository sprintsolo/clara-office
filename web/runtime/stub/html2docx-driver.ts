import { unavailable } from '../unavailable'

export class ElectronBrowserDriver {
  static create = async (): Promise<never> => unavailable('ElectronBrowserDriver.create')()
  isWindowDestroyed(): boolean {
    return true
  }
  destroyNow(): void {}
  async close(): Promise<void> {}
}
