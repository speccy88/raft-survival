// Run with Node 24. Set TEST_WEBRTC=1 and make werift available through
// a dev install or NODE_PATH to exercise actual local data channels.
import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { createRequire } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'
import { room } from '../app/api/room/service.js'
import { listRooms, connect } from '../game/net.js'

const rtc = !!process.env.TEST_WEBRTC
if (rtc) {
  const { RTCPeerConnection } = createRequire(import.meta.url)('werift')
  globalThis.RTCPeerConnection = class extends RTCPeerConnection {
    constructor() {
      super({ iceServers: [], iceAdditionalHostAddresses: ['127.0.0.1'], iceUseIpv6: false })
    }
  }
}
const sql = new DatabaseSync(':memory:')
for (const f of readdirSync('drizzle')
  .filter((f) => f.endsWith('.sql'))
  .sort())
  sql.exec(readFileSync('drizzle/' + f, 'utf8'))
const db = {
  prepare(q) {
    return {
      bind(...params) {
        const stmt = sql.prepare(q)
        const all = () => ({ results: stmt.all(...params) })
        return {
          all,
          first: () => stmt.get(...params),
          run: () => (stmt.columns().length ? all() : { meta: stmt.run(...params) }),
        }
      },
    }
  },
  batch(a) {
    sql.exec('BEGIN')
    try {
      const r = a.map((s) => s.run())
      sql.exec('COMMIT')
      return r
    } catch (e) {
      sql.exec('ROLLBACK')
      throw e
    }
  },
}
globalThis.location = { href: 'https://raft.test/' }
let count = 0,
  relayExchanges = 0
const errors = []
globalThis.fetch = async (url, opts) => {
  count++
  const b = JSON.parse(opts.body)
  if (b.op === 'update') {
    relayExchanges++
    // Reorder and lose some responses independently of request order.
    if (relayExchanges % 17 === 0) throw Error('Connection interrupted')
    if (relayExchanges % 11 === 0) await wait(135)
  }
  await wait(20)
  try {
    const r = await room(new Request(url, opts), db)
    await wait(20)
    return r
  } catch (e) {
    errors.push(e)
    throw e
  }
}
const until = async (fn, limit = 15000) => {
  const t = performance.now()
  while (!fn()) {
    if (errors.length) throw errors[0]
    if (performance.now() - t > limit) throw Error('Timeout ' + fn)
    await wait(15)
  }
}
const messages = [],
  guestMessages = [],
  ended = []
const host = await connect({ name: 'Host', onMessage: (data, id) => messages.push([data, id]) })
const roomList = await listRooms()
assert.deepEqual(roomList, [{ id: host.roomId, name: 'Host', count: 1 }])
const guest = await connect({
  name: 'Guest',
  roomId: host.roomId,
  onMessage: (data, id) => guestMessages.push([data, id]),
  onClose: (m) => ended.push(m),
})
assert.deepEqual(
  guest.players.map((m) => m.id),
  ['HOST', guest.id],
)
assert.equal((await listRooms())[0].count, 2)
for (let i = 0; i < 16; i++) guest.send({ t: 'gather', i }, true)
await until(() => host.players.length === 2)
for (let i = 0; i < 16; i++) host.send({ t: 'build', i }, true, guest.id)
await until(() => messages.length >= 16 && guestMessages.length >= 16)
assert.deepEqual(
  messages.map(([a]) => a.i),
  Array.from({ length: 16 }, (_, n) => n),
)
assert.deepEqual(
  guestMessages.map(([a]) => a.i),
  Array.from({ length: 16 }, (_, n) => n),
)
if (rtc) await until(() => guest.status() === 'WebRTC' && host.status() === 'WebRTC', 25000)
const before = relayExchanges
let n = 0,
  w = 0
const traffic = setInterval(() => {
  guest.send({ t: 'position', n: ++n })
  host.send({ t: 'movement', n })
  if (n % 5 === 1) host.send({ t: 'build', i: 16 + Math.floor(n / 5) }, true)
}, 40)
const world = setInterval(() => host.send({ t: 'world', w: ++w, pad: 'x'.repeat(5120) }), 100)
await wait(1800)
clearInterval(traffic)
clearInterval(world)
await wait(400)
const collect = (t) => guestMessages.filter(([a]) => a.t === t).map(([a]) => a)
const builds = collect('build').map((a) => a.i)
assert.deepEqual(
  builds,
  Array.from({ length: 16 + Math.ceil(n / 5) }, (_, i) => i),
)
assert(collect('world').length >= 9)
assert(collect('movement').length >= 12)
assert(messages.filter(([m]) => m.t === 'position').length >= 12)
assert(guestMessages.every(([, id]) => id === 'HOST'))
assert(messages.every(([, id]) => id === guest.id))
if (rtc) assert(relayExchanges - before < 3)
console.log({
  transport: host.status(),
  requests: count,
  world: collect('world').length,
  movement: collect('movement').length,
  reliable: builds.length,
  relayDuringPlay: relayExchanges - before,
})
// Force a peer connection failure before new guests join. Outstanding
// reliable commands must survive the path change without replaying old ones.
if (rtc) {
  globalThis.RTCPeerConnection = undefined
  host.closePeer(guest.id)
  guest.closePeer('HOST')
  assert.equal(host.status(), 'HTTPS relay')
  for (let i = 0; i < 7; i++) guest.send({ t: 'recover', i }, true)
  await until(() => messages.filter(([m]) => m.t === 'recover').length === 7)
  assert.deepEqual(
    messages.filter(([m]) => m.t === 'recover').map(([m]) => m.i),
    [0, 1, 2, 3, 4, 5, 6],
  )
}
const late = []
const guest2 = await connect({ name: 'Guest 2', roomId: host.roomId, onMessage: (m, id) => late.push([m, id]) })
const guest3 = await connect({ name: 'Guest 3', roomId: host.roomId })
assert.deepEqual(await listRooms(), [])
await assert.rejects(connect({ name: 'Guest 4', roomId: host.roomId }), /full/)
await until(() => host.players.length === 4)
host.send({ t: 'welcome', name: 'Guest 2' }, true, guest2.id)
guest2.send({ t: 'acknowledge', name: 'Guest 2' }, true)
await until(() => late.length === 1 && messages.some(([m, id]) => m.t === 'acknowledge' && id === guest2.id))
assert.deepEqual(late, [[{ t: 'welcome', name: 'Guest 2' }, 'HOST']])
assert.equal(collect('welcome').length, 0)
const unauth = await fetch(new URL('/api/room', location.href), {
  body: JSON.stringify({ op: 'leave', id: 'HOST', code: host.roomId, token: 'x'.repeat(32) }),
  headers: { 'Content-Type': 'application/json' },
  method: 'POST',
})
assert.equal(unauth.status, 410)
guest2.close()
guest3.close()
await until(() => host.players.length === 2)
host.close()
await until(() => ended.length === 1)
assert.deepEqual(await listRooms(), [])
assert.deepEqual(errors, [])
console.log('Passed open-room listing, late joins, capacity, authorization, leave and host shutdown.')
if (rtc) process.exit(0)
