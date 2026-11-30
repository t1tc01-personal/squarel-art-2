import { join } from 'node:path'

export interface AppPaths {
  stateFile: string
  userIntegrations: string
  defaultInstall: string
  toolsDir(id: string): string
}

const PROFILE = /^[a-z0-9-]{1,20}$/

/**
 * Pure path computation from the given environment; never touches the filesystem.
 * SQUAREL_LAUNCHER_PROFILE (a short lowercase name, e.g. `dev`) gives a second launcher its own state, logs
 * and fresh-install folder, so a test build runs beside the installed one; installed tools stay shared.
 */
export function appPaths(env: NodeJS.ProcessEnv): AppPaths {
  const appData = env.APPDATA
  const localAppData = env.LOCALAPPDATA
  if (!appData) throw new Error('APPDATA is not set; cannot locate the launcher data folder')
  if (!localAppData) throw new Error('LOCALAPPDATA is not set; cannot locate the install folder')
  const profile = PROFILE.test(env.SQUAREL_LAUNCHER_PROFILE ?? '') ? env.SQUAREL_LAUNCHER_PROFILE : undefined
  const roaming = join(appData, profile ? `SquarelArt Launcher (${profile})` : 'SquarelArt Launcher')
  const local = join(localAppData, 'SquarelArt')
  return {
    stateFile: join(roaming, 'state.json'),
    userIntegrations: join(roaming, 'integrations'),
    defaultInstall: join(local, profile ? `app-${profile}` : 'app'),
    toolsDir: (id) => join(local, 'tools', id),
  }
}
