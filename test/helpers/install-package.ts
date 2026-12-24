import { writeFile, copyFile, symlink, mkdtemp, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import path from 'node:path'
import os from 'node:os'

/**
 * Builds the package with its own configuration and installs it into a new
 * temporary project as `@mootant/plugin-react`, with Mootant linked next to it,
 * as a user's project gets them from npm.
 *
 * @returns Directory of the temporary project.
 */
export async function installPackage(): Promise<string> {
  let root = fileURLToPath(new URL('../..', import.meta.url))
  let require = createRequire(import.meta.url)
  let project = await mkdtemp(path.join(os.tmpdir(), 'mootant-react-'))
  let modules = path.join(project, 'node_modules')
  let installed = path.join(modules, '@mootant', 'plugin-react')
  await build({
    build: { outDir: path.join(installed, 'dist'), emptyOutDir: true },
    configFile: path.join(root, 'vite.config.ts'),
    logLevel: 'silent',
    root,
  })
  await copyFile(
    path.join(root, 'package.json'),
    path.join(installed, 'package.json'),
  )
  await mkdir(modules, { recursive: true })
  await symlink(
    path.dirname(require.resolve('mootant/package.json')),
    path.join(modules, 'mootant'),
    'dir',
  )
  await writeFile(path.join(project, 'package.json'), '{ "type": "module" }\n')
  return project
}
