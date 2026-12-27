// Loaded only by test subprocesses. No external calls or real credentials.
const nativeFetch = global.fetch
global.fetch = async (url, options) => {
  if (!String(url).startsWith('https://discord.com/api/')) return nativeFetch(url, options)
  if (url.endsWith('/oauth2/token')) {
    return Response.json({ access_token: 'local-' + options.body.get('code') })
  }
  if (url.endsWith('/users/@me')) {
    const id = options.headers.Authorization.split('-').at(-1)
    return Response.json({ id, username: 'Player' + id })
  }
  if (url.includes('activity-instances/')) return Response.json({ users: ['100', '101'] })
  return new Response(null, { status: 404 })
}
