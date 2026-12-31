# Raft Survival

[Play solo on GitHub Pages](https://speccy88.github.io/raft-survival/) · [Play with friends on ChatGPT Sites](https://raft-survival-passage.nice-goose-5646.chatgpt.site/) · [Portfolio](https://speccy88.github.io/#raft-survival)

First-person ocean survival for one to four players. The 3D scene uses Three.js with its WebGPU renderer, a WebGL 2 fallback, procedural ocean and sky materials, and textured meshes from the supplied iOS game package. The music track is the stereo mix from the supplied trailer. Gameplay uses the separate sound effects.

## Play

Use WASD to move, drag to turn, click to cast, E to interact, Space to jump, 1 to 6 to select a tool, B to build, R to rotate, I to open supplies, and Escape for the menu. On a touchscreen, use the left thumbstick, drag on the scene, and tap the action button or prompt.

Hook barrels and other supplies. Equip the hammer to build a water catcher and sail. Look at the sail and use it when all players are on deck. Swim to shore and check the island chests. Find a radio part on each island and build a radio to signal for help. Playing can continue afterwards. The solo game saves on the device.

Select Multiplayer and Open a room on the host. Up to three others can join through the room list. Keep the hosting tab visible. Movement is immediate on each player's screen. The host processes shared world actions and publishes state, while the clients interpolate remote players. Direct WebRTC uses separate replaceable and reliable data channels. A same-origin HTTPS relay handles restricted networks. There is no TURN service or host migration. Closing a host ends the session.

## GitHub Pages

Run `npm ci` and `npm run build:pages` to build the static client in `dist/pages/`. Serve that directory over HTTP for a local preview. Publish its contents, including `.nojekyll`, at the root of the `gh-pages` branch.

The Pages build runs the solo simulation in the browser. Saves and settings belong to the site where you play. For multiplayer, follow the menu link to the original game and select **Multiplayer** there. The hosted version handles room discovery, WebRTC signalling and the HTTPS relay using its D1 database.

## Development

Use Node 24. Run npm ci and npm run game after changing game sources. The latter bundles the engine as public/raft.js. Run npm run build before applying the D1 schema to a new local database.

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_third_ultragirl.sql
npm run dev
```

Run node --test tests/world.mjs and node tests/network.mjs from this directory. To exercise direct peer connections in Node, install werift 0.29.4 separately and set NODE_PATH to its node_modules directory and TEST_WEBRTC=1. These tests do not measure GPU performance.
