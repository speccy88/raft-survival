import { build } from 'esbuild'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'

// The static client shares the game's menu and local simulation with the Sites build.
// Room creation and WebRTC signalling stay on the server with the D1 binding.
const out = 'dist/pages'
await mkdir(out, { recursive: true })
const common = {
  bundle: true,
  minify: true,
  target: ['safari17', 'chrome120'],
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
}
await build({
  ...common,
  entryPoints: ['game/play.js'],
  globalName: 'RaftGame',
  outfile: out + '/raft.js',
})
await build({
  ...common,
  stdin: {
    contents: `import {createRoot} from 'react-dom/client'
      import Home from './app/page'
      createRoot(document.getElementById('root')).render(<Home />)`,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  jsx: 'automatic',
  outfile: out + '/menu.js',
})
for (const name of ['media', 'ocean.webp', 'portrait.webp']) {
  await cp('public/' + name, out + '/' + name, { recursive: true })
}
const styles = await readFile('app/globals.css', 'utf8')
await writeFile(out + '/game.css', styles.replaceAll("url('/", "url('./"))
await writeFile(out + '/.nojekyll', '')
await writeFile(out + '/index.html', `<!doctype html>
<html lang="fr-CA" data-multiplayer="https://raft-survival-passage.nice-goose-5646.chatgpt.site/">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#06304d">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <title>Raft Survival</title>
  <meta name="description" content="Construis ton radeau et explore trois îles pour assembler une radio et appeler les secours.">
  <link rel="icon" type="image/webp" href="./media/icons/sail.webp">
  <link rel="apple-touch-icon" href="./media/icons/sail.webp">
  <link rel="stylesheet" href="./game.css">
  <script defer src="./menu.js"></script>
</head>
<body>
  <div id="root"></div>
  <noscript>Active JavaScript pour jouer à Raft Survival.</noscript>
</body>
</html>
`)
