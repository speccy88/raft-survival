import fr from './fr.json' with {type:'json'}
const pickup={'wood':'du bois','palm leaves':'des feuilles','scrap':'de la ferraille','barrel':'le baril','supply crate':'la caisse'}
const destinations={'Temple Island':'l’île du Temple','Shipwreck Bay':'la baie de l’Épave','Radio Point':'la pointe de la Radio'}
export function translate(s,lang){
 if(lang==='en'||!s)return s
 if(Object.hasOwn(fr,s))return fr[s]
 const t=x=>translate(x,lang)
 if(s.includes('   '))return s.split('   ').map(t).join('   ')
 if(s.includes(' · '))return s.split(' · ').map(t).join(' · ')
 if(s.startsWith('Pick up '))return 'Ramasser '+(pickup[s.slice(8)]||s.slice(8))
 if(s.endsWith(' built'))return 'Construction terminée · '+t(s.slice(0,-6))
 if(s.startsWith('Ready in '))return 'Disponible dans '+s.slice(9)
 if(s.startsWith('Unable to load '))return 'Chargement impossible · '+s.slice(15)
 if(s.startsWith('Missing model ')||s.startsWith('Missing prefab '))return 'Modèle manquant · '+s.split(' ').at(-1)
 if(s.startsWith('Day '))return 'Jour '+s.slice(4)
 if(s.endsWith(' deck sections'))return s.replace(' deck sections',' sections de plancher')
 if(s.endsWith(' radio parts'))return s.replace(' radio parts',' pièces de radio')
 const qty=s.match(/^(\+\d+ )(.+)$/)
 if(qty)return qty[1]+t(qty[2])
 for(const [key,verb] of [['Sail to ','Cap sur '],['Use the sail to reach ','Mets le cap sur '],['Sailing to ','En route vers '],['Arrived at ','Arrivée à ']]){
  if(s.startsWith(key))return verb+destinations[s.slice(key.length)]
 }
 return s
}
