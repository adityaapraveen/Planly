import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('.', import.meta.url))
const run = (...args) => execFileSync('node_modules/.bin/prisma', args, { cwd, stdio: 'inherit' })
run('generate', '--config', 'prisma.build.config.ts')
const connected = Boolean(process.env.DATABASE_URL)
if (connected) {
  for (const key of [
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'ASSET_SIGNING_SECRET',
    'OPENROUTER_API_KEY',
    'OPENROUTER_MODEL',
  ]) {
    if (!process.env[key]?.trim()) throw new Error('Missing server setting ' + key)
  }
  if (process.env.VERCEL_ENV === 'production') run('migrate', 'deploy')
}
execFileSync('npm', ['--prefix', 'client', 'run', 'build'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_API_URL: '',
    VITE_BACKEND_AVAILABLE: String(connected),
    VITE_VERCEL_HOSTED: 'true',
  },
})
