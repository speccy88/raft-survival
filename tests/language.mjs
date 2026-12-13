import {strict as assert} from 'node:assert'
import {translate as t} from '../game/locale.js'
import {recipes,names,islands} from '../game/world.js'
for(const phrase of [...Object.values(names),...Object.values(recipes).map(r=>r[3]),...islands]){
  assert.equal(t(phrase,'en'),phrase)
  if(phrase!=='Radio')assert.notEqual(t(phrase,'fr'),phrase)
}
assert.equal(t('Day 3 · 9 deck sections · 2/3 radio parts','fr'),'Jour 3 · 9 sections de plancher · 2/3 pièces de radio')
assert.equal(t('Sail to Temple Island','fr'),'Cap sur l’île du Temple')
assert.equal(t('Net   +2 Wood   +1 Water','fr'),'Filet   +2 Bois   +1 Eau')
assert.equal(t('Deck built','fr'),'Construction terminée · Plancher')
