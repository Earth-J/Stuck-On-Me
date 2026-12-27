const params = new URLSearchParams(location.search)
export const embedded = params.has('frame_id') || location.hostname.endsWith('.discordsays.com')
let sdk
let ticket
let session
export const workshopUrl = 'https://steamcommunity.com/app/5589670/workshop/'
export async function openSteam() {
  if (embedded) {
    const { opened } = await sdk.commands.openExternalLink({ url: workshopUrl })
    return opened !== false
  }
  window.open(workshopUrl, '_blank', 'noopener,noreferrer')
  return true
}
export async function workshopRequest(path, method = 'GET', body, signal) {
  const headers = session ? { Authorization: 'Bearer ' + session } : {}
  if (body) headers['Content-Type'] = 'application/zip'
  const res = await fetch('/api/' + path, { method, body, signal, headers })
  if (res.status === 204) return
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw Error(data?.error || 'โหลดข้อมูลไม่ได้ ลองใหม่อีกครั้ง')
  return data
}
// Keep speaking events in the iframe. No microphone, audio stream or voice
// history is sent to the game server.
export const speakers = new Set()
async function subscribeVoice(Events, notify) {
  const args = { channel_id: sdk.channelId }
  let ready = false
  const listen =
    (start) =>
    ({ channel_id, user_id }) => {
      if (!ready || (channel_id && channel_id !== sdk.channelId)) return
      if (start) speakers.add(user_id)
      else speakers.delete(user_id)
      if (user_id === localId) document.body.classList.toggle('self-speaking', start)
    }
  try {
    await sdk.subscribe(Events.SPEAKING_STOP, listen(false), args)
    await sdk.subscribe(Events.SPEAKING_START, listen(true), args)
    ready = true
  } catch {
    notify('Discord ไม่ส่งสถานะพูดให้เกม รอบนี้จะไม่มีการขยับปากตามเสียง')
  }
}
let localId
export async function identify(notify) {
  const [{ DiscordSDK, Events }, config] = await Promise.all([
    import('@discord/embedded-app-sdk'),
    fetch('/api/config').then((r) => r.json()),
  ])
  if (!config.configured)
    throw Error('ยังไม่ได้ตั้งค่า DISCORD_CLIENT_ID และ DISCORD_CLIENT_SECRET บนเซิร์ฟเวอร์')
  sdk = new DiscordSDK(config.clientId)
  await sdk.ready()
  const authorize = (scope) =>
    sdk.commands.authorize({
      client_id: config.clientId,
      response_type: 'code',
      prompt: 'none',
      scope,
    })
  const voice = config.voiceRead && !!sdk.channelId
  const { code } = voice
    ? await authorize(['identify', 'rpc.voice.read']).catch(() => authorize(['identify']))
    : await authorize(['identify'])
  const response = await fetch('/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, instance: sdk.instanceId }),
  })
  if (!response.ok) throw Error('ยืนยันบัญชี Discord ไม่สำเร็จ ลองเปิด Activity ใหม่')
  const auth = await response.json()
  const data = await sdk.commands.authenticate({ access_token: auth.access_token })
  if (!data?.user) throw Error('กรุณาอนุญาตให้เกมอ่านชื่อ Discord')
  ticket = auth.ticket
  localId = data.user.id
  if (voice && data.scopes?.includes('rpc.voice.read')) void subscribeVoice(Events, notify)
  else if (voice) notify('ยังไม่ได้สิทธิ์อ่านสถานะพูด เล่นต่อได้ตามปกติ')
  return data.user.global_name || data.user.username
}
export async function invite() {
  if (!sdk?.guildId) throw Error('ให้เพื่อนกดเข้าร่วม Activity ในช่องที่กำลังคุยกัน')
  await sdk.commands.openInviteDialog()
}
export function connect(handle, notify) {
  let socket,
    pending,
    delay = 500,
    timer
  const remember = (value) => {
    try {
      if (!embedded) sessionStorage.setItem('table', value || '')
    } catch {}
  }
  const open = () => {
    clearTimeout(timer)
    const ws = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws',
    )
    socket = ws
    ws.onopen = () => {
      delay = 500
      if (session) ws.send(JSON.stringify({ type: 'resume', value: session }))
      else if (pending) ws.send(JSON.stringify({ ...pending, ticket }))
    }
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data)
      if (msg.type === 'session') {
        session = msg.value
        remember(session)
        pending = null
      }
      if (msg.type === 'left' || msg.type === 'error') {
        session = pending = null
        remember(null)
      }
      handle(msg)
    }
    ws.onclose = (e) => {
      if (e.code === 4001) {
        session = pending = null
        remember(null)
        handle({ type: 'error', text: 'เปิดเกมจากหน้าต่างอื่นแล้ว' })
      } else if (pending || session) {
        notify('กำลังเชื่อมต่อใหม่…')
        timer = setTimeout(open, delay)
        delay = Math.min(6000, delay * 1.7)
      }
    }
  }
  if (!embedded && performance.getEntriesByType('navigation')[0]?.type === 'reload') {
    try {
      session = sessionStorage.getItem('table')
    } catch {}
    if (session) open()
  }
  return (msg) => {
    if (msg.type === 'pose' && (!session || socket?.readyState !== 1)) return
    if (!session) {
      pending = msg
      if (!socket || socket.readyState >= 2) {
        open()
        return
      }
    }
    if (socket.readyState === 1)
      socket.send(JSON.stringify({ ...msg, ticket: session ? undefined : ticket }))
    else if (session) notify('กำลังเชื่อมต่อใหม่…')
  }
}
