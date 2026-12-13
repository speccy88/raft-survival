// D1 is a rendezvous and latest-value mailbox. World authority stays on
// the host. No intervals, process-local rooms or shared-isolate assumptions.
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const key = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (v) => alphabet[v & 31]).join('')
const hash = async (s) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
const reply = (o, status = 200) =>
  Response.json(o, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
const fail = (error, status = 400) => reply({ error }, status)
const validName = (s) => typeof s === 'string' && /^[\p{L}\p{N} ._'’-]{1,16}$/u.test(s) && s.trim()
const validId = (s) => typeof s === 'string' && /^(HOST|[A-Z2-9]{10})$/.test(s)
const life = 8 * 60 * 60 * 1000
const validRoom = (c) => typeof c === 'string' && /^(?:[A-Z2-9]{8}|[A-Z2-9]{16})$/.test(c)
const staleHost = 12000,
  staleSeat = 30000
export async function room(req, db) {
  const now = Date.now(),
    sql = (s, ...args) => db.prepare(s).bind(...args)
  if (req.method !== 'POST' || !req.headers.get('content-type')?.startsWith('application/json'))
    return fail('JSON POST required', 405)
  const origin = req.headers.get('origin')
  if (origin && new URL(req.url).origin !== origin) return fail('Wrong origin', 403)
  if (Number(req.headers.get('content-length') || 0) > 310000) return fail('Message too large', 413)
  let b
  try {
    const stream = req.body.getReader(),
      decoder = new TextDecoder()
    let n = 0,
      t = ''
    while (true) {
      const { done, value } = await stream.read()
      if (done) break
      if ((n += value.length) > 310000) {
        await stream.cancel()
        return fail('Message too large', 413)
      }
      t += decoder.decode(value, { stream: true })
    }
    b = JSON.parse(t + decoder.decode())
  } catch {
    return fail('Invalid request')
  }
  if (!b || typeof b !== 'object') return fail('Invalid request')
  const { op, code, id, token } = b

  if (op === 'list') {
    const q = sql(
      `SELECT r.code AS id,h.name,
    (SELECT count(*) FROM seats s WHERE s.code=r.code AND s.seen>?) AS count
    FROM rooms r JOIN seats h ON h.code=r.code AND h.id='HOST'
    WHERE r.expires>? AND h.seen>? AND count<4
    ORDER BY r.expires DESC LIMIT 50`,
      now - staleSeat,
      now,
      now - staleHost,
    )
    return reply({ rooms: (await q.all()).results })
  }
  if (op === 'create' || op === 'join') {
    const ip = await hash((req.headers.get('cf-connecting-ip') || 'local') + Math.floor(now / 60000))
    const limit = await sql(
      'INSERT INTO limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET hits=hits+1 RETURNING hits',
      ip,
      now + 120000,
    ).first()
    if (limit.hits > 45) return fail('Try again in one minute', 429)
    if (!validName(b.name)) return fail('Use a name of 1–16 letters or numbers')
    const secret = key(32),
      auth = await hash(secret),
      name = b.name.trim()
    if (op === 'create') {
      const c = key(16)
      await db.batch([
        sql('DELETE FROM rooms WHERE expires<?', now),
        sql('DELETE FROM limits WHERE expires<?', now),
        sql('INSERT INTO rooms(code,expires) VALUES(?,?)', c, now + life),
        sql('INSERT INTO seats(code,id,auth,name,seen) VALUES(?,?,?,?,?)', c, 'HOST', auth, name, now),
      ])
      return reply({ code: c, id: 'HOST', token: secret, players: [{ id: 'HOST', name }] })
    }
    if (!validRoom(code)) return fail('Invalid room')
    // A join must acquire a seat atomically even when two people pick the
    // same last space from a slightly stale list of open rooms.
    const seat = key(10)
    const [, added, found] = await db.batch([
      sql("DELETE FROM seats WHERE code=? AND id!='HOST' AND seen<=?", code, now - staleSeat),
      sql(
        `INSERT INTO seats(code,id,auth,name,seen) SELECT code,?,?,?,? FROM rooms
      WHERE code=? AND expires>? AND (SELECT count(*) FROM seats WHERE code=?)<4
      AND EXISTS(SELECT 1 FROM seats WHERE code=? AND id='HOST' AND seen>?)`,
        seat,
        auth,
        name,
        now,
        code,
        now,
        code,
        code,
        now - staleHost,
      ),
      sql("SELECT id,name FROM seats WHERE code=? ORDER BY (id='HOST') DESC,id", code),
    ])
    if (!added.meta.changes) return fail('The room is full or closed. Select another room.', 409)
    return reply({ code, id: seat, token: secret, players: found.results })
  }
  if (!validId(id) || !validRoom(code) || typeof token !== 'string' || token.length !== 32)
    return fail('Invalid room credentials', 403)
  const host = id === 'HOST',
    auth = await hash(token)
  if (op === 'update') {
    const seq = b.seq
    if (!Number.isSafeInteger(seq) || seq <= 0 || !Array.isArray(b.data) || b.data.length > (host ? 3 : 1))
      return fail('Invalid update')
    // Validate the seat and update rate in the same transaction. Out-of-order
    // HTTP exchanges may never replace newer data in either mailbox.
    const quota = sql(
      `INSERT INTO limits(key,hits,expires) SELECT auth,1,? FROM seats JOIN rooms USING(code)
    WHERE code=? AND id=? AND auth=? AND expires>? ON CONFLICT(key) DO UPDATE SET
    hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END,
    expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING hits`,
      now + 1000,
      code,
      id,
      auth,
      now,
      now,
      now,
    )
    const commands = [quota]
    const member = `EXISTS(SELECT 1 FROM seats JOIN rooms USING(code) JOIN limits ON limits.key=seats.auth
    WHERE seats.code=? AND seats.id=? AND seats.auth=? AND rooms.expires>? AND limits.hits<=32)`
    for (const item of b.data) {
      if (!item || !validId(item.id) || (host ? item.id === 'HOST' : item.id !== 'HOST') || !item.packet)
        return fail('Invalid message')
      const payload = JSON.stringify(item.packet)
      if (payload.length > (host ? 85000 : 16000)) return fail('Message too large', 413)
      commands.push(
        host
          ? sql(
              `UPDATE seats SET down_seq=?,down=? WHERE code=? AND id=? AND down_seq<? AND ${member}`,
              seq,
              payload,
              code,
              item.id,
              seq,
              code,
              id,
              auth,
              now,
            )
          : sql(
              `UPDATE seats SET up_seq=?,up=? WHERE code=? AND id=? AND up_seq<? AND ${member}`,
              seq,
              payload,
              code,
              id,
              seq,
              code,
              id,
              auth,
              now,
            ),
      )
    }
    commands.push(
      host
        ? sql(
            `SELECT id,up AS body FROM seats WHERE code=? AND up IS NOT NULL AND ${member}`,
            code,
            code,
            id,
            auth,
            now,
          )
        : sql(
            `SELECT 'HOST' AS id,down AS body FROM seats WHERE code=? AND id=? AND down IS NOT NULL AND ${member}`,
            code,
            id,
            code,
            id,
            auth,
            now,
          ),
    )
    const r = await db.batch(commands)
    if (!r[0].results.length) return fail('Room closed', 410)
    if (r[0].results[0].hits > 32) return fail('Slow down', 429)
    return reply({ messages: r.at(-1).results.map((a) => ({ id: a.id, packet: JSON.parse(a.body) })) })
  }
  const user = await sql(
    'SELECT seen,expires FROM seats JOIN rooms USING(code) WHERE code=? AND id=? AND auth=?',
    code,
    id,
    auth,
  ).first()
  if (!user || user.expires <= now) return fail('This room has closed or expired.', 410)
  if (op === 'leave') {
    await (
      host ? sql('DELETE FROM rooms WHERE code=?', code) : sql('DELETE FROM seats WHERE code=? AND id=?', code, id)
    ).run()
    return reply({ ok: true })
  }
  if (op === 'signal') {
    const s = b.signal
    if (
      !s ||
      !validId(b.peer) ||
      typeof s.sdp !== 'string' ||
      s.sdp.length > 16000 ||
      s.type !== (host ? 'offer' : 'answer') ||
      !Number.isSafeInteger(s.gen)
    )
      return fail('Invalid handshake')
    const rev = s.rev ?? 0
    if (!Number.isSafeInteger(rev) || rev < 0 || rev > 48 || s.gen < 1 || s.sdp.length < 4)
      return fail('Invalid handshake')
    const wire = JSON.stringify({ gen: s.gen, rev, type: s.type, sdp: s.sdp })
    if (host)
      await sql(
        `UPDATE seats SET answer=CASE WHEN json_extract(offer,'$.gen')=? THEN answer ELSE NULL END,offer=?
   WHERE code=? AND id=? AND id!='HOST' AND (offer IS NULL OR json_extract(offer,'$.gen')<? OR
   (json_extract(offer,'$.gen')=? AND coalesce(json_extract(offer,'$.rev'),-1)<?))`,
        s.gen,
        wire,
        code,
        b.peer,
        s.gen,
        s.gen,
        rev,
      ).run()
    else
      await sql(
        `UPDATE seats SET answer=? WHERE code=? AND id=? AND json_extract(offer,'$.gen')=?
   AND (answer IS NULL OR coalesce(json_extract(answer,'$.rev'),-1)<?)`,
        wire,
        code,
        id,
        s.gen,
        rev,
      ).run()
    return reply({ ok: true })
  }

  if (op !== 'sync') return fail('Invalid operation')
  if (now - user.seen < 28 && now >= user.seen) return fail('Slow down', 429)
  const commands = [sql('UPDATE seats SET seen=?,direct=? WHERE code=? AND id=?', now, +!!b.direct, code, id)]
  if (host) commands.push(sql("DELETE FROM seats WHERE code=? AND id!='HOST' AND seen<=?", code, now - staleSeat))
  commands.push(
    sql(
      'SELECT id,name,seen,direct,' +
        (host ? 'answer' : 'CASE WHEN id=? THEN offer END AS offer') +
        " FROM seats WHERE code=? ORDER BY (id='HOST') DESC,id",
      ...(host ? [code] : [id, code]),
    ),
  )
  const records = (await db.batch(commands)).at(-1).results
  if (!records.some((a) => a.id === id)) return fail('Room closed', 410)
  const members = records.map((a) => {
    const signal = JSON.parse(a.offer || a.answer || 'null')
    const known = b.known?.[host ? a.id : 'HOST']
    return {
      id: a.id,
      name: a.name,
      direct: !!a.direct,
      age: Math.max(0, now - a.seen),
      signal: signal && signal.gen + '.' + (signal.rev || 0) !== known ? signal : undefined,
    }
  })
  return reply({ members })
}
