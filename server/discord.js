import { randomBytes } from 'node:crypto'
import { clean } from './game.js'
const {
  DISCORD_CLIENT_ID: clientId,
  DISCORD_CLIENT_SECRET: secret,
  DISCORD_BOT_TOKEN: bot,
} = process.env
const tickets = new Map()
const api = 'https://discord.com/api/v10'
export function getTicket(key) {
  const pass = tickets.get(key)
  if (pass?.until > Date.now()) return pass
}
export function installAuth(app) {
  app.get('/api/config', (_req, res) =>
    res.json({
      clientId: clientId || null,
      configured: !!(secret && clientId),
      voiceRead: process.env.DISCORD_VOICE_READ === 'true',
    }),
  )
  app.post('/api/token', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (!clientId || !secret) return res.sendStatus(503)
    const { code, instance } = req.body || {}
    if (
      typeof code !== 'string' ||
      !code.length ||
      code.length > 512 ||
      typeof instance !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,180}$/.test(instance)
    )
      return res.sendStatus(400)
    try {
      const response = await fetch(api + '/oauth2/token', {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: secret,
          grant_type: 'authorization_code',
          code,
        }),
      })
      if (!response.ok) return res.sendStatus(401)
      const { access_token } = await response.json()
      const profile = await fetch(api + '/users/@me', {
        headers: { Authorization: 'Bearer ' + access_token },
        signal: AbortSignal.timeout(8000),
      })
      if (!profile.ok) return res.sendStatus(401)
      const user = await profile.json()
      if (bot) {
        const check = await fetch(
          api + '/applications/' + clientId + '/activity-instances/' + instance,
          { headers: { Authorization: 'Bot ' + bot }, signal: AbortSignal.timeout(8000) },
        )
        if (!check.ok || !(await check.json()).users?.includes(user.id)) return res.sendStatus(403)
      }
      const ticket = randomBytes(32).toString('hex')
      tickets.set(ticket, {
        identity: 'discord:' + user.id,
        name: clean(user.global_name || user.username, 22),
        instance,
        until: Date.now() + 6 * 3600000,
      })
      res.json({ access_token, ticket })
    } catch {
      res.sendStatus(502)
    }
  })
  setInterval(() => {
    for (const [k, v] of tickets) if (v.until < Date.now()) tickets.delete(k)
  }, 60000).unref()
}
