// Run from the project directory with node --test tests/world.mjs.
// The rescue path starts with original supplies and uses actual world actions,
// terrain and timed updates. Only movement input is supplied by this harness.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three/webgpu'
import { createIsland, ground, lootSpots } from '../game/islands.js'
import {
  TILE,
  act,
  afford,
  aim,
  context,
  createWorld,
  day,
  distance,
  islands,
  names,
  objective,
  placement,
  player,
  preview,
  spot,
  step,
  surface,
  tileAt,
} from '../game/world.js'

function scene(seed = 414) {
  const random = Math.random
  Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const world = createWorld()
  const host = (world.players.HOST = player())
  const messages = []
  const dt = 1 / 30
  function advance(seconds) {
    for (let i = 0; i < Math.round(seconds / dt); i++) step(world, dt, (message) => messages.push(message))
  }
  // Feed controlled horizontal displacements one tick at a time so the world
  // sees water entry, shore arrival, and the trip back onto the deck.
  function moveTo(p, target) {
    let wet = 0
    p.walk = 1
    for (let i = 0; i < 900 && distance(p, target) > 0.01; i++) {
      const swimming = surface(world, p) < 0
      const speed = swimming ? 1.9 : 3.1
      const f = Math.min(1, (dt * speed) / distance(p, target))
      p.x += (target.x - p.x) * f
      p.z += (target.z - p.z) * f
      advance(dt)
      wet = Math.max(wet, p.swim)
    }
    p.walk = 0
    assert(distance(p, target) < 0.02)
    assert(p.hp > 0)
    return wet
  }
  return {
    world,
    host,
    messages,
    advance,
    moveTo,
    restore: () => {
      Math.random = random
    },
  }
}
function look(p, { x, z }, height) {
  p.yaw = Math.atan2(p.x - x, p.z - z)
  p.pitch = Math.atan2(height, Math.hypot(x - p.x, z - p.z))
}
function build(w, p, k, x, z) {
  p.tool = 'hammer'
  look(p, { x: x * TILE, z: z * TILE }, -1.6)
  const plan = preview(w, p, k)
  assert.deepEqual(plan, { x, z, k, err: '' })
  assert.equal(act(w, p, { ...plan, type: 'build' }), names[k] + ' built')
}
function interact(w, p, x, z) {
  look(p, { x: x * TILE, z: z * TILE }, -0.65)
  const choice = context(w, p)
  assert.deepEqual(choice?.a, { type: 'use', x, z })
  return act(w, p, choice.a)
}
function hook(w, p, id) {
  p.tool = 'hook'
  const o = w.items.find((row) => row.id === id)
  look(p, o, -1.83)
  assert.equal(aim(w, p)?.id, id)
  assert.match(act(w, p, { type: 'hook', id }), /^\+/)
}
function begin(t, seed) {
  const s = scene(seed)
  t.after(s.restore)
  return s
}

test('Three island meshes have walkable land at all 15 chests', () => {
  // Use the real geometry to populate the same height grids as the game.
  const models = JSON.parse(readFileSync(new URL('../public/media/meshes.json', import.meta.url)))
  const art = {
    mesh(id) {
      const m = models[id],
        geometry = new T.BufferGeometry()
      geometry.setAttribute('position', new T.Float32BufferAttribute(m.position, 3))
      geometry.setAttribute('uv', new T.Float32BufferAttribute(m.uv, 2))
      geometry.setIndex(m.index)
      return { geometry, material: { map: null } }
    },
  }
  for (let i = 0; i < islands.length; i++) {
    const island = createIsland(i, art)
    assert(island.children[0].geometry.boundingSphere.radius > 9)
    const locations = lootSpots(i)
    assert.equal(locations.length, 5)
    for (const { x, z } of locations) assert(ground(i, x, z) > 0)
    island.children[0].geometry.dispose()
    island.children[0].material.dispose()
  }
})

test('Fresh game through three voyages, swims, chest searches and rescue', (t) => {
  const { world: w, host: p, advance, moveTo, messages } = begin(t)
  assert.equal(objective(w), 'Hook floating supplies')
  assert.equal(aim(w, p)?.k, 'barrel')
  assert.equal(context(w, p), null)
  for (const id of [1, 4, 3, 2]) {
    hook(w, p, id)
    advance(0.6)
  }
  assert.equal(w.caught, 4)
  assert.deepEqual(w.inv, { wood: 12, leaf: 9, scrap: 4, food: 3, water: 3, fish: 0 })
  assert.equal(objective(w), 'Build a water catcher')
  build(w, p, 'filter', -1, 0)
  assert.equal(objective(w), 'Build a sail')
  build(w, p, 'sail', 1, 1)
  build(w, p, 'deck', 2, 0)
  assert.equal(w.tiles.length, 10)
  assert.equal(placement(w, p, 'radio', 1, -1), 'Find all three radio parts')
  assert.equal(afford(w, 'radio'), false)

  for (const [i, island] of islands.entries()) {
    assert.equal(interact(w, p, 1, 1), 'Sailing to ' + island)
    assert.equal(w.island, i)
    assert.equal(w.sailing, true)
    assert.equal(placement(w, p, 'remove', 1, 1), 'Stop sailing first')
    assert.equal(act(w, p, { type: 'chest', i: 0 }), 'Chest unavailable')
    for (let seconds = 0; seconds < 25 && w.sailing; seconds++) advance(1)
    assert.equal(w.sailing, false)
    assert.equal(w.dist, 17)
    assert(messages.includes('Arrived at ' + island))
    assert.equal(w.opened.length, 0)
    const chest = spot(w, 0)
    const approach = { x: chest.x, z: chest.z + 1.4 }
    assert(moveTo(p, approach) > 0)
    assert.equal(p.swim, 0)
    assert(surface(w, p) > 0)
    look(p, chest, surface(w, chest) + 0.42 - 1.95)
    const choice = context(w, p)
    assert.equal(choice?.label, 'Search chest')
    assert.deepEqual(choice.a, { type: 'chest', i: 0 })
    assert.match(act(w, p, choice.a), /Radio part found/)
    assert.equal(act(w, p, choice.a), 'Chest unavailable')
    assert.equal(w.parts.length, i + 1)
    assert(moveTo(p, { x: 0, z: 0.92 }) > 0)
    assert.equal(p.swim, 0)
    assert.equal(surface(w, p), 0.42)
    // The last crossing overlaps the first scheduled shark visit.
    if (w.shark.attack && distance(p, w.shark) < 5.5) {
      p.tool = 'spear'
      assert.match(act(w, p, { type: 'defend' }), /driven off/)
    }
  }
  assert.deepEqual(w.parts, [0, 1, 2])
  assert.equal(afford(w, 'radio'), true)
  build(w, p, 'radio', 1, -1)
  assert.equal(interact(w, p, 1, -1), 'Rescue signal sent')
  assert.equal(w.won, true)
  assert.equal(objective(w), 'Rescue signal sent')
  assert(w.time > 75 && w.time < 150)
  assert(p.food < 88 && p.water < 87)
  assert(Object.values(w.inv).every((n) => n >= 0))
})

test('Fishing, cooking, drinking, harvesting and collection cooldowns', (t) => {
  const { world: w, host: p, advance } = begin(t)
  hook(w, p, 1)
  hook(w, p, 3)
  build(w, p, 'filter', -1, 0)
  build(w, p, 'garden', 1, -1)
  assert.match(act(w, p, { type: 'fish' }), /Raw fish/)
  assert.match(act(w, p, { type: 'fish' }), /Wait/)
  assert.equal(interact(w, p, -1, -1), 'Cooking fish')
  assert.equal(w.inv.fish, 0)
  assert.match(interact(w, p, -1, -1), /Ready in/)
  advance(10.1)
  assert.match(interact(w, p, -1, -1), /Cooked meals/)
  assert.equal(w.inv.food, 4)
  assert.match(interact(w, p, -1, 0), /Ready in/)
  advance(2)
  assert.match(interact(w, p, -1, 0), /Fresh water/)
  assert.match(interact(w, p, -1, 0), /Ready in/)
  assert.equal(w.inv.water, 5)
  advance(12)
  assert.match(interact(w, p, 1, -1), /Food/)
  assert.equal(w.inv.food, 6)
  assert.equal(act(w, p, { type: 'eat' }), 'Ate a meal')
  assert.equal(act(w, p, { type: 'drink' }), 'Drank fresh water')
  assert.equal(p.food, 100)
  assert.equal(p.water, 100)
  assert.equal(act(w, p, { type: 'eat' }), 'Already full')
  assert.equal(act(w, p, { type: 'drink' }), 'Already hydrated')
  assert.equal(w.inv.food, 5)
  assert.equal(w.inv.water, 4)
})

test('Host and guest share inventory, unique loot and construction, and can interrupt a voyage', (t) => {
  const { world: w, host: p, advance, moveTo } = begin(t)
  const guest = (w.players.guest = player(-0.2, 0.8))
  hook(w, p, 1)
  const after = { ...w.inv }
  assert.equal(act(w, guest, { type: 'hook', id: 1 }), 'Out of reach')
  assert.deepEqual(w.inv, after)
  assert.equal(act(w, guest, { type: 'take', id: 4 }), 'Out of reach')
  build(w, guest, 'sail', 1, 1)
  assert.match(placement(w, p, 'sail', -1, 0), /already installed/)
  assert.match(interact(w, p, 1, 1), /Sailing/)
  moveTo(guest, { x: 0, z: -3.7 })
  assert.equal(w.sailing, false)
  assert(guest.swim > 0)
  const before = w.dist
  advance(1)
  assert.equal(w.dist, before)
  assert.match(interact(w, p, 1, 1), /everyone aboard/)
  moveTo(guest, { x: 0, z: -1 })
  assert.match(interact(w, guest, 1, 1), /Sailing/)
  assert.equal(interact(w, p, 1, 1), 'Sail lowered')
  // A submerged deck underneath another player counts as open water.
  assert.match(interact(w, p, 1, 1), /Sailing/)
  const section = tileAt(w, guest.x, guest.z)
  section.hp = 0
  advance(0.1)
  assert(guest.swim > 0)
  assert.equal(w.sailing, false)
  assert.match(interact(w, p, 1, 1), /everyone aboard/)
  assert.equal(act(w, p, { type: 'build', k: 'repair', x: section.x, z: section.z }), 'Deck repaired')
  advance(0.1)
  assert.equal(guest.swim, 0)
  assert.equal(act(w, guest, { type: 'build', k: 'remove', x: 1, z: 1 }), 'Structure removed')
  assert.equal(tileAt(w, TILE, TILE).kind, '')
  assert.deepEqual([w.inv.wood, w.inv.leaf, w.inv.scrap], [3, 2, 1])
  assert.equal(placement(w, p, 'deck', 3, 0), 'Choose an open edge')
  assert.equal(placement(w, p, 'deck', 7, 0), 'Outside the building area')
  assert.equal(placement(w, p, 'deck', 5, 1), 'Move closer')
  assert.equal(placement(w, p, 'deck', 0, 0), 'Choose an open edge')
  assert.equal(placement(w, p, 'deck', 1.25, 0), 'Outside the building area')
})

test('Passive collection, shark deck damage, repairs and repelling a second encounter', (t) => {
  const { world: w, host: p, advance, messages } = begin(t)
  build(w, p, 'net', 0, -1)
  advance(12)
  assert(w.caught > 0)
  assert(messages.some((m) => m.startsWith('Net')))
  assert.equal(w.items.length, 38)
  advance(75)
  assert(w.shark.attack > 0)
  const { x, z } = w.shark.target
  advance(10)
  const tile = tileAt(w, x * TILE, z * TILE)
  assert.equal(tile.hp, 50)
  assert.equal(act(w, p, { type: 'build', x, z, k: 'repair' }), 'Deck repaired')
  assert.equal(tile.hp, 100)
  assert.match(placement(w, p, 'repair', x, z), /damaged/)
  advance(89)
  assert(w.shark.attack > w.time)
  assert.match(act(w, p, { type: 'defend' }), /driven off/)
  assert.equal(w.shark.attack, 0)
  assert(w.shark.away > w.time)
  assert.equal(w.inv.fish, 1)
  advance(10)
  assert(w.tiles.every((t) => t.hp === 100))
})

test('Swimmer injury, return costs, thirst, starvation, day progression, death and revival', (t) => {
  const { world: w, host: p, advance, moveTo, messages } = begin(t)
  moveTo(p, { x: 8, z: 0 })
  advance(12)
  assert(messages.some((m) => m.includes('Shark bite')))
  assert(p.hp > 0 && p.hp < 100)
  const water = p.water,
    food = p.food
  assert.equal(act(w, p, { type: 'return' }), 'Back on the raft')
  assert.equal(p.water, water - 8)
  assert.equal(p.food, food - 8)
  assert.equal(surface(w, p), 0.42)
  advance(335)
  assert.equal(day(w), 2)
  assert.equal(p.water, 0)
  assert(p.hp > 0 && p.hp < 100)
  advance(130)
  assert.equal(p.hp, 0)
  const inventory = { ...w.inv }
  assert.equal(act(w, p, { type: 'drink' }), null)
  assert.deepEqual(w.inv, inventory)
  assert.equal(act(w, p, { type: 'revive' }), 'Back on the raft')
  assert.equal(p.hp, 100)
  assert.equal(p.water, 87)
  assert.equal(p.food, 88)
  assert.equal(act(w, p, { type: 'revive' }), null)
  assert.deepEqual([w.inv.wood, w.inv.leaf, w.inv.scrap], [3, 2, 0])
  assert(Object.values(w.inv).every((n) => n >= 0))
})

test('Pickup at close range and invalid guest actions preserve shared state', (t) => {
  const { world: w, host: p, moveTo } = begin(t)
  const far = w.items.find((o) => distance(o, p) > 28)
  assert(far)
  assert.equal(act(w, p, { type: 'hook', id: far.id }), 'Out of reach')
  const guest = (w.players.guest = player(0.2, 0.92))
  const snapshot = JSON.stringify(w)
  for (const action of [
    { type: 'build', k: 'deck', x: 2, z: 1.4 },
    { type: 'build', k: 'deck', x: 12, z: 0 },
    { type: 'build', k: 'sail', x: 1, z: 1 },
    { type: 'build', k: 'unknown', x: 0, z: 0 },
    { type: 'build', k: 'radio', x: 0, z: 0 },
    { type: 'use', x: 7, z: 0 },
    { type: 'take', id: far.id },
    { type: 'chest', i: 0 },
    { type: 'chest', i: 5 },
    { type: 'chest', i: 2.5 },
    { type: 'chest', i: -1 },
    { type: 'unknown' },
  ]) {
    act(w, guest, action)
    assert.equal(JSON.stringify(w), snapshot)
  }
  moveTo(guest, { x: -4.15, z: 1 })
  const crate = w.items.find((o) => o.id === 9)
  look(guest, crate, -0.45)
  const { a } = context(w, guest)
  assert.deepEqual(a, { type: 'take', id: crate.id })
  assert.match(act(w, guest, a), /Food/)
  assert.equal(w.caught, 1)
  assert.equal(w.inv.food, 3)
  assert.equal(act(w, p, a), 'Out of reach')
})

test('Unique radio parts and chest ownership persist across a world snapshot', (t) => {
  const { world: w, host: p, advance, moveTo } = begin(t)
  const guest = (w.players.guest = player(0.2, 0.92))
  hook(w, guest, 1)
  build(w, p, 'sail', 1, 1)
  assert.match(interact(w, p, 1, 1), /Sailing/)
  advance(16)
  assert.equal(w.sailing, false)
  const first = spot(w, 0)
  moveTo(guest, { x: first.x, z: first.z + 1.25 })
  assert.match(act(w, guest, { type: 'chest', i: 0 }), /Radio part/)
  moveTo(p, { x: first.x, z: first.z + 1.55 })
  const resumed = JSON.parse(JSON.stringify(w))
  assert.equal(act(resumed, resumed.players.HOST, { type: 'chest', i: 0 }), 'Chest unavailable')
  const second = spot(w, 1)
  moveTo(p, { x: second.x, z: second.z + 0.8 })
  assert.match(act(w, p, { type: 'chest', i: 1 }), /Wood/)
  assert.deepEqual(w.opened, [0, 1])
  assert.deepEqual(w.parts, [0])
  assert.equal(afford(w, 'radio'), false)
})
