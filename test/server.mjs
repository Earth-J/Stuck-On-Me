import { spawn } from 'node:child_process'
import { once } from 'node:events'
export async function startServer(port) {
  const child = spawn(process.execPath, ['--import', './test/mock-discord.mjs', 'server/index.js'], {
    env: {
      ...process.env,
      PORT: String(port),
      DISCORD_CLIENT_ID: '111222333444555666',
      DISCORD_CLIENT_SECRET: 'local-only',
      DISCORD_BOT_TOKEN: 'mock',
      DISCORD_ONLY: 'false',
      DISCORD_VOICE_READ: 'true',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const ready = await Promise.race([once(child.stdout, 'data'), once(child, 'exit')])
  if (!String(ready[0]).includes('Listening')) throw Error('Test server unavailable')
  return { url: 'http://127.0.0.1:' + port, stop: () => child.kill() }
}
