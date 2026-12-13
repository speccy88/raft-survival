// Return Fire Islands' peer topology: the host communicates directly with
// each guest. D1 coordinates ICE and supplies a fallback per-peer mailbox.
// Every logical stream has its own ordering across path changes.
const now = () => performance.now()
const ready = (p) => !p?.failure && p?.fast?.readyState === 'open' && p.safe?.readyState === 'open'
const natural = (n) => Number.isSafeInteger(n) && n >= 0
const kind = (data) => String(data?.t ?? data?.type ?? data?.k ?? 'state').slice(0, 32)
async function request(payload) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 6500)
  try {
    const r = await fetch(new URL('/api/room', location.href), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      keepalive: payload.op === 'leave',
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    })
    if (!r.headers.get('content-type')?.includes('application/json'))
      throw Error('Room service did not respond. Reload and retry.')
    const result = await r.json()
    if (!r.ok) throw Object.assign(Error(result.error || 'Connection failed'), { status: r.status })
    return result
  } finally {
    clearTimeout(timer)
  }
}

export async function listRooms() {
  return (await request({ op: 'list' })).rooms
}

export async function connect({ roomId, name, ...callbacks }) {
  const session = await request({ op: roomId ? 'join' : 'create', code: roomId || undefined, name })
  const link = new Link(session, callbacks)
  link.start()
  return link
}

class Link {
  constructor({ code, id, token, players }, callbacks) {
    this.session = { code, id, token }
    this.id = id
    this.roomId = code
    this.host = id === 'HOST'
    this.callbacks = callbacks
    this.players = players
    this.peers = new Map()
    this.boxes = new Map()
    this.seq = this.inFlight = 0
    this.started = this.lastSync = now()
    this.lastPost = -Infinity
    this.leave = (e) => {
      if (!e.persisted) this.close()
    }
    this.members(players)
  }
  post(op, extra) {
    return request({ ...this.session, op, ...extra })
  }
  start() {
    globalThis.addEventListener?.('pagehide', this.leave)
    this.wake()
    this.timer = setInterval(() => this.tick(), 25)
  }
  wake() {
    if (this.closed || this.busy) return
    clearTimeout(this.pollTimer)
    this.pollTimer = setTimeout(() => this.poll(), 42)
  }
  status() {
    if (this.closed) return 'Disconnected'
    if (!this.boxes.size) return 'Waiting for players'
    const direct = [...this.peers.values()].filter(ready).length
    return !direct ? 'HTTPS relay' : direct === this.boxes.size ? 'WebRTC' : 'WebRTC + HTTPS'
  }
  members(members) {
    const players = members.map(({ id, name }) => ({ id, name }))
    const changed = JSON.stringify(players) !== JSON.stringify(this.players)
    this.players = players
    for (const id of this.boxes.keys()) {
      if (!members.some((m) => m.id === id)) {
        this.closePeer(id)
        this.boxes.delete(id)
      }
    }
    for (const m of members) {
      if (m.id === this.id || (!this.host && m.id !== 'HOST')) continue
      if (!this.boxes.has(m.id))
        this.boxes.set(m.id, {
          number: 0,
          sent: 0,
          ack: 0,
          out: [],
          fast: new Map(),
          seen: new Map(),
          lastHeard: now(),
        })
      this.boxes.get(m.id).direct = !!m.direct
    }
    if (changed) this.callbacks.onPlayers?.(players)
  }
  async poll() {
    if (this.closed || this.busy) return
    this.busy = true
    try {
      const known = {}
      for (const [id, p] of this.peers) if (p.remoteRev != null && !p.failure) known[id] = p.gen + '.' + p.remoteRev
      const { members } = await this.post('sync', { known, direct: this.status() === 'WebRTC' })
      if (this.closed) return
      this.lastSync = now()
      this.members(members)
      for (const m of members) {
        if (this.host && m.id !== this.id) this.signal(m.id, m.signal)
        if (!this.host && m.id === this.id && m.signal) this.signal('HOST', m.signal)
      }
      if (!this.host && members[0].age > 30000 && now() - this.boxes.get('HOST').lastHeard > 30000) {
        this.end('The host has disconnected.')
      }
    } catch (e) {
      if (this.closed) return
      if (e.status === 410) this.end(e.message)
      else if (now() - this.lastSync > 45000 && this.status() !== 'WebRTC')
        this.end('Lost contact with the room service.')
    } finally {
      this.busy = false
      const negotiating =
        (!this.host && !this.peers.size && now() - this.started < 2800) ||
        [...this.peers.values()].some((p) => !ready(p) && now() - p.born < 4200)
      if (!this.closed) this.pollTimer = setTimeout(() => this.poll(), negotiating ? 200 : this.host ? 1100 : 1600)
    }
  }
  closePeer(id) {
    const p = this.peers.get(id)
    if (!p) return
    this.peers.delete(id)
    clearTimeout(p.iceTimer)
    p.pc.close()
  }
  write(ch, packet) {
    if (ch?.readyState !== 'open' || ch.bufferedAmount > (ch.label === 'fast' ? 24576 : 98304)) return false
    try {
      ch.send(JSON.stringify(packet))
      return true
    } catch {
      return false
    }
  }
  send(data, reliable = false, toId = null) {
    if (this.closed || !this.boxes.size) return false
    const wire = JSON.stringify(data)
    if (!wire || wire.length > (this.host ? 58000 : 8000)) return false
    // Snapshot now: the simulation may mutate data before the next HTTP poll.
    const value = JSON.parse(wire)
    let sent = false
    for (const [id, box] of this.boxes) {
      if (toId && toId !== id) continue
      const p = this.peers.get(id)
      if (reliable) {
        if (box.out.length >= 256) continue
        const row = [++box.sent, value]
        box.out.push({ row, length: wire.length })
        if (ready(p)) this.write(p.safe, { a: box.ack, r: [row] })
      } else {
        const row = [++box.number, value],
          key = kind(value)
        if (box.fast.size >= 8 && !box.fast.has(key)) box.fast.delete(box.fast.keys().next().value)
        box.fast.set(key, { row, length: wire.length })
        if (ready(p)) this.write(p.fast, { a: box.ack, f: [row] })
      }
      sent = true
    }
    if (reliable) this.pump()
    return sent
  }
  receive(id, packet) {
    const box = this.boxes.get(id)
    if (!box || this.closed || !packet || !natural(packet.a) || packet.a > box.sent) return
    if (packet.r && (!Array.isArray(packet.r) || packet.r.length > 32)) return
    if (packet.f && (!Array.isArray(packet.f) || packet.f.length > 8)) return
    while (box.out.length && box.out[0].row[0] <= packet.a) box.out.shift()
    for (const row of packet.r || []) {
      if (!Array.isArray(row) || row[0] !== box.ack + 1) continue
      box.ack++
      this.callbacks.onMessage?.(row[1], id)
    }
    if (packet.r?.length && ready(this.peers.get(id))) this.write(this.peers.get(id).safe, { a: box.ack })
    for (const row of packet.f || []) {
      if (!Array.isArray(row) || !natural(row[0])) continue
      const type = kind(row[1])
      if (row[0] <= (box.seen.get(type) || 0) || (!box.seen.has(type) && box.seen.size >= 8)) continue
      box.seen.set(type, row[0])
      this.callbacks.onMessage?.(row[1], id)
    }
  }
  bundle(box, safeOnly = false) {
    const r = [],
      f = []
    let budget = this.host ? 82000 : 15000
    for (const item of box.out) {
      if (r.length >= 32 || item.length + 32 > budget) break
      budget -= item.length + 32
      r.push(item.row)
    }
    if (!safeOnly)
      for (const item of box.fast.values()) {
        if (item.length + 32 > budget) continue
        budget -= item.length + 32
        f.push(item.row)
      }
    return { a: box.ack, r, f }
  }
  tick() {
    const t = now(),
      status = this.status()
    if (this.lastStatus !== status) {
      this.lastStatus = status
      this.callbacks.onStatus?.(status)
    }
    for (const [id, box] of this.boxes) {
      const p = this.peers.get(id)
      if (!ready(p)) continue
      if (t - Math.max(p.opened, box.lastHeard) > 4200) {
        this.closePeer(id)
        this.wake()
        continue
      }
      if (t - (box.lastSafe || 0) > (box.out.length ? 300 : 1250)) {
        this.write(p.safe, this.bundle(box, true))
        box.lastSafe = t
      }
    }
    this.pump()
  }
  // A bounded number of overlapping requests, with replaceable snapshots
  // and a cumulative reliable queue shared between both transport paths.
  pump() {
    if (this.closed || this.inFlight >= 3 || now() - this.lastPost < 45) return
    const data = []
    for (const [id, box] of this.boxes) {
      if (ready(this.peers.get(id)) && (!this.host || box.direct)) continue
      data.push({ id, packet: this.bundle(box) })
    }
    if (!data.length) return
    this.lastPost = now()
    this.inFlight++
    this.post('update', { seq: ++this.seq, data })
      .then(({ messages }) => {
        if (this.closed) return
        for (const m of messages) this.receive(m.id, m.packet)
      })
      .catch((e) => {
        if (e.status === 410) this.wake()
        if (e.status === 429) this.lastPost = now() + 250
      })
      .finally(() => this.inFlight--)
  }
  end(reason) {
    this.close()
    this.callbacks.onClose?.(reason)
  }
  close() {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.pollTimer)
    clearInterval(this.timer)
    globalThis.removeEventListener?.('pagehide', this.leave)
    for (const id of this.peers.keys()) this.closePeer(id)
    this.post('leave').catch(() => {})
  }
  async publishIce(id, p) {
    if (this.peers.get(id) !== p || this.closed || !p.pc.localDescription || p.rev >= 48) return
    const { type, sdp } = p.pc.localDescription
    if (sdp === p.published) return
    p.published = sdp
    try {
      await this.post('signal', { peer: id, signal: { type, sdp, gen: p.gen, rev: ++p.rev } })
    } catch {
      if (p.published !== sdp || this.peers.get(id) !== p) return
      p.published = null
      clearTimeout(p.iceTimer)
      p.iceTimer = setTimeout(() => this.publishIce(id, p), 600)
    }
  }
  async receiveIce(p, s) {
    const rev = s.rev || 0
    if (p.remoteRev != null && rev <= p.remoteRev) return
    const lines = s.sdp.match(/^a=candidate:.*$/gm) || []
    if (!p.pc.remoteDescription) {
      await p.pc.setRemoteDescription({ type: s.type, sdp: s.sdp })
      p.remoteCandidates = new Set(lines)
    } else {
      const mid = s.sdp.match(/^a=mid:([^\r\n]+)/m)?.[1] || '0'
      for (const line of lines)
        if (!p.remoteCandidates.has(line)) {
          await p.pc.addIceCandidate({ candidate: line.slice(2), sdpMid: mid, sdpMLineIndex: 0 })
          p.remoteCandidates.add(line)
        }
    }
    p.remoteRev = rev
  }
  async signal(id, s) {
    if (typeof RTCPeerConnection === 'undefined' || this.closed) return
    let p = this.peers.get(id)
    if (p?.busy) return
    try {
      if (p && !p.failure && s?.gen === p.gen) {
        p.busy = true
        await this.receiveIce(p, s)
        return
      }
      if (ready(p) && (this.host || s?.gen === p.gen)) return
      if (this.host && p && now() - p.born < 12000) return
      if (!this.host && (!s || s.gen === p?.gen || (p && s.gen < p.gen))) return
      if (p) {
        this.closePeer(id)
      }
      const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] })
      p = {
        pc,
        born: now(),
        busy: true,
        gen: this.host ? Math.max(Date.now(), (p?.gen || 0) + 1) : s.gen,
        rev: 0,
      }
      this.peers.set(id, p)
      // Trickle cumulative candidates. A later revision is sufficient even
      // if the offer, answer or first host candidate was missed or delayed.
      pc.onicecandidate = () => {
        clearTimeout(p.iceTimer)
        p.iceTimer = setTimeout(() => this.publishIce(id, p), 24)
      }
      const failed = () => {
        if (this.peers.get(id) !== p || this.closed) return
        p.failure = 'disconnected'
        p.born = -Infinity
        this.pump()
        this.wake()
      }
      const channel = (ch) => {
        if (!['fast', 'safe'].includes(ch.label) || p[ch.label]) return ch.close()
        p[ch.label] = ch
        ch.onopen = () => {
          if (ready(p)) {
            p.opened = now()
            // Immediately resend authoritative state and unacknowledged
            // events on takeover. Duplicate sequence numbers are harmless.
            const box = this.boxes.get(id)
            if (box) this.write(p.safe, this.bundle(box))
            this.wake()
          }
        }
        ch.onclose = failed
        ch.onmessage = (e) => {
          if (
            this.peers.get(id) !== p ||
            p.failure ||
            typeof e.data !== 'string' ||
            e.data.length > (this.host ? 16500 : 90000)
          )
            return
          const t = now()
          if (!p.window || t - p.window >= 1000) {
            p.window = t
            p.count = 0
          }
          if (++p.count > 150) return

          try {
            const packet = JSON.parse(e.data)
            this.boxes.get(id).lastHeard = t
            this.receive(id, packet)
          } catch {}
        }
      }
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') failed()
      }
      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed') failed()
      }
      if (this.host) {
        channel(pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }))
        channel(pc.createDataChannel('safe', { ordered: true }))
        await pc.setLocalDescription(await pc.createOffer())
      } else {
        pc.ondatachannel = (e) => channel(e.channel)
        await this.receiveIce(p, s)
        await pc.setLocalDescription(await pc.createAnswer())
      }
      await this.publishIce(id, p)
    } catch (e) {
      if (p) {
        p.failure = e.message
        p.born = now() - 9500
      }
    } finally {
      if (p) p.busy = false
    }
  }
}
