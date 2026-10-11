import { readFile, writeFile } from 'node:fs/promises'
const value = process.argv[2]
try {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/' || ['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Use the public HTTPS backend origin, with no path, credentials or query.')
  const path = new URL('../vercel.json', import.meta.url)
  const config = JSON.parse(await readFile(path, 'utf8'))
  config.rewrites[0].destination = `${url.origin}/api/:path*`
  await writeFile(path, JSON.stringify(config, null, 2) + '\n')
  console.log(`Vercel API proxy configured for ${url.origin}. Set VITE_API_URL to an empty string in Vercel.`)
} catch (error) { console.error(error.message); process.exitCode = 1 }
