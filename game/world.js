import {ground,lootSpots} from './islands.js'
export const TILE=1.8, keys=['hook','hammer','rod','spear','food','water']
export const icons={hook:'hook_01',hammer:'hammer_01',rod:'rod_01',spear:'spear_01',food:'coconut_02',water:'bottle_02',wood:'wood',leaf:'cane',scrap:'scrap_metal',fish:'fish_01',deck:'wooden_base',grill:'bonfire',filter:'Water-Catcher',net:'net',sail:'sail',garden:'CropPlot_01',lamp:'lantern_01',radio:'radio',wall:'wooden_window',part:'radar_part_01',chest:'chest_02',repair:'hammer_03',remove:'axe_01'}
export const names={hook:'Hook',hammer:'Build',rod:'Fishing rod',spear:'Spear',food:'Food',water:'Water',wood:'Wood',leaf:'Palm leaves',scrap:'Scrap',fish:'Raw fish',deck:'Deck',grill:'Cooking fire',filter:'Water catcher',net:'Collection net',sail:'Sail',garden:'Planter',lamp:'Lantern',radio:'Radio',wall:'Window wall',part:'Radio parts',repair:'Repair',remove:'Dismantle',barrel:'Barrel',crate:'Supply crate'}
export const recipes={
 deck:[2,1,0,'Extend the raft along a free edge.'],
 filter:[2,2,1,'Collects fresh water every 24 seconds.'],
 sail:[4,5,2,'Sail to the next island.'],
 net:[2,3,0,'Automatically collects drifting supplies.'],
 garden:[3,2,1,'Grows food every 35 seconds.'],
 grill:[3,0,2,'Cooks a raw fish in 10 seconds.'],
 lamp:[1,1,1,'Lights the raft at night.'],
 wall:[3,1,0,'Add a window along a deck edge.'],
 radio:[3,1,4,'Use all three radio parts to call for rescue.'],
 repair:[1,0,0,'Repair a damaged section.'],
 remove:[0,0,0,'Remove a structure and recover materials.']
}
export const islands=['Shipwreck Bay','Temple Island','Radio Point']
const supplies=['wood','leaf','scrap']
export const clamp=(n,a,b)=>Math.min(b,Math.max(n,a))
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const idist=(p,o)=>Math.hypot(p.x-o.x*TILE,p.z-o.z*TILE)
export const tileAt=(w,x,z)=>w.tiles.find(t=>t.x===Math.round(x/TILE)&&t.z===Math.round(z/TILE))
export const islandX=w=>Math.min(1,Math.max(0,(w.dist-17)/40))*[15,-19,12][w.island]
export const ix=(w,p)=>({x:p.x-islandX(w),z:p.z+w.dist})
export function surface(w,p){
 const t=tileAt(w,p.x,p.z)
 return t?.hp>0?.42:ground(w.island,p.x-islandX(w),p.z+w.dist)
}
export const cycle=w=>.46+w.time/420,day=w=>Math.floor(cycle(w))+1
export function player(x=0,z=.92){return {x,z,yaw:0,pitch:-.233,hp:100,water:87,food:88,tool:'hook',walk:0,act:0,swim:0,jump:0}}
function debris(w,k,x,z){return {id:++w.uid,k,x,z}}
function spawn(w){
 const k=['wood','leaf','barrel','wood','leaf','scrap','crate','wood','leaf','barrel'][Math.floor(Math.random()*10)]
 return debris(w,k,(Math.random()-.5)*33,-26-9*Math.random())
}
export function createWorld(){
 const w={v:3,time:0,tiles:[],inv:{wood:4,leaf:3,scrap:1,food:2,water:2,fish:0},items:[],uid:0,island:0,dist:51,sailing:false,opened:[],parts:[],won:false,caught:0,players:{},shark:{x:6,z:-8,attack:0,away:0,next:85}}
 for(let z=-1;z<=1;z++)for(let x=-1;x<=1;x++)
   w.tiles.push({x,z,hp:100,kind:x===-1&&z===-1?'grill':x===1&&z===0?'lamp':'',rot:0,ready:0})
 for(const [k,x,z] of [['barrel',0,-6.7],['wood',-3.7,-5.1],['leaf',2.8,-4.8],['crate',-5.5,-10.4],['wood',6.8,-7.4],['barrel',4.6,-14],['leaf',-2.4,-12],['scrap',1.6,-9.4],['crate',-6,1],['barrel',5,3.8],['wood',-.9,6],['leaf',-6,5.1]])w.items.push(debris(w,k,x,z))
 while(w.items.length<38){const d=spawn(w);d.z=-16-Math.random()*19;w.items.push(d)}
 return w
}
export function afford(w,k){
 const recipe=recipes[k]
 return !!recipe&&supplies.every((r,i)=>w.inv[r]>=recipe[i])&&(k!=='radio'||w.parts.length===3)
}
const neighbors=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.z-b.z)===1
export function placement(w,p,k,x,z){
 if(!Number.isInteger(x)||!Number.isInteger(z)||Math.abs(x)>6||Math.abs(z)>6||!Object.hasOwn(recipes,k))return 'Outside the building area'
 const t=tileAt(w,x*TILE,z*TILE)
 if(idist(p,{x,z})>5.8)return 'Move closer'
 if(k==='deck'){
   if(t)return t.hp?'Choose an open edge':'Repair this section'
   if(!w.tiles.some(t=>t.hp&&neighbors({x,z},t)))return 'Choose an open edge'
   if(w.tiles.length>=64)return 'Raft limit reached'
 }else{
   if(!t)return 'Choose a deck section'
   if(k==='repair'&&t.hp===100)return 'Choose a damaged section'
   if(k==='remove'&&!t.kind)return 'Choose a structure'
   if(k!=='repair'&&!t.hp)return 'Repair this section'
   if(k!=='repair'&&k!=='remove'&&t.kind)return 'Choose an empty section'
   if(k==='sail'&&w.tiles.some(t=>t.kind===k))return 'A sail is already installed'
   if(k==='remove'&&t.kind==='sail'&&w.sailing)return 'Stop sailing first'
   if(k!=='repair'&&k!=='remove'&&k!=='net'&&idist(p,t)<.65)return 'Step back'
 }
 if(!afford(w,k))return k==='radio'&&w.parts.length<3?'Find all three radio parts':'More supplies needed'
 return ''
}
export function preview(w,p,k){
 const r=clamp((1.6+p.jump)/Math.tan(Math.max(.12,-p.pitch)),.75,5.1)
 const dx=-Math.sin(p.yaw),dz=-Math.cos(p.yaw),x=p.x+dx*r,z=p.z+dz*r
 let spots=w.tiles
 if(k==='deck')spots=w.tiles.flatMap(t=>t.hp?[[1,0],[-1,0],[0,1],[0,-1]].map(([x,z])=>({x:t.x+x,z:t.z+z})):[]).filter(t=>!tileAt(w,t.x*TILE,t.z*TILE))
 let best,score=Infinity
 for(const t of spots){
   const d=Math.hypot(t.x*TILE-x,t.z*TILE-z),f=(t.x*TILE-p.x)*dx+(t.z*TILE-p.z)*dz
   const cost=d+(f<.05?4:0)+(idist(p,t)>5.8?6:0)+(k==='repair'&&t.hp===100||k==='remove'&&!t.kind||!['repair','remove','deck'].includes(k)&&t.kind?2:0)
   if(cost<score){score=cost;best=t}
 }
 const tx=best?.x??0,tz=best?.z??0
 return {x:tx,z:tz,err:placement(w,p,k,tx,tz),k}
}
export function spot(w,i){const o=lootSpots(w.island)[i];return {x:o.x+islandX(w),z:o.z-w.dist}}
export function itemVisible(w,o){
 return !w.tiles.some(tile=>tile.hp&&Math.abs(o.x-tile.x*TILE)<1.02&&Math.abs(o.z-tile.z*TILE)<1.02)&&ground(w.island,o.x-islandX(w),o.z+w.dist)<0
}
export function context(w,p){
 let best=null,score=100
 const consider=(o,r,label,a,high=.6)=>{
   const d=distance(p,o);if(d>r)return
   const dot=(-(o.x-p.x)*Math.sin(p.yaw)-(o.z-p.z)*Math.cos(p.yaw))/(d||1)
   const pitch=Math.atan2(high-(p.swim?.55:1.95),d)
   if(d>1.25&&(dot<.90||Math.abs(pitch-p.pitch)>.98))return
   const n=d*.2+1-dot+Math.abs(pitch-p.pitch)*.35
   if(n<score){best={label,a};score=n}
 }
 w.items.forEach(o=>itemVisible(w,o)&&consider(o,2.6,'Pick up '+names[o.k].toLowerCase(),{type:'take',id:o.id},.1))
 if(!w.sailing)lootSpots(w.island).forEach((s,i)=>{if(!w.opened.includes(i))consider(spot(w,i),3.25,'Search chest',{type:'chest',i},ground(w.island,s.x,s.z)+.42)})
 for(const t of w.tiles)if(t.hp&&t.kind){
   const left=t.ready?Math.ceil(t.ready-w.time):0
   const label={grill:t.ready?(left>0?'Cooking · '+left+' s':'Take cooked fish'):'Cook fish',filter:left>0?'Collecting water · '+left+' s':'Collect water',sail:w.sailing?'Lower sail':w.dist<=17?'Sail to '+islands[(w.island+1)%3]:'Sail to '+islands[w.island],garden:left>0?'Growing · '+left+' s':'Harvest food',radio:w.won?'Signal sent':'Send rescue signal',lamp:t.off?'Light lantern':'Extinguish lantern'}[t.kind]
   if(label)consider({x:t.x*TILE,z:t.z*TILE},3.6,label,{type:'use',x:t.x,z:t.z},1.3)
 }
 return best
}
export function aim(w,p){
 let best,score=999
 for(const o of w.items){
   const d=distance(p,o)
   if(d>22||!itemVisible(w,o))continue
   const h=-(o.x-p.x)*Math.sin(p.yaw)-(o.z-p.z)*Math.cos(p.yaw)
   if(h<0)continue
   const a=Math.acos(Math.min(1,h/d)),b=Math.abs(p.pitch-Math.atan2((p.swim?-.45:-1.83),d))
   const n=Math.hypot(a,b)
   if(a<.16+.5/d&&b<.24+.6/d&&n<score){score=n;best=o}
 }
 return best
}
function collect(w,o){
 const list={wood:[3,0,0],leaf:[0,3,0],scrap:[0,0,3],barrel:[2,2,1],crate:[3,1,2]}[o.k]
 const result=[]
 supplies.forEach((r,i)=>{if(list[i]){w.inv[r]+=list[i];result.push('+'+list[i]+' '+names[r])}})
 if(o.k==='barrel'){w.inv.water++;result.push('+1 Water')}
 if(o.k==='crate'){w.inv.food++;result.push('+1 Food')}
 w.items.splice(w.items.indexOf(o),1);w.caught++
 return result.join('   ')
}
export function act(w,p,a){
 const bag=w.inv
 if(!a||p.hp<=0&&a.type!=='revive')return null
 switch(a.type){
 case 'take':case 'hook':{
   const o=w.items.find(o=>o.id===a.id)
   if(!o||distance(p,o)>(a.type==='take'?3.2:27))return 'Out of reach'
   return collect(w,o)
 }
 case 'eat':case 'drink':{
   const k=a.type==='eat'?'food':'water'
   if(p[k]>96)return k==='food'?'Already full':'Already hydrated'
   if(!bag[k])return k==='food'?'Catch fish and cook it on the fire':'Build a water catcher or hook a barrel'
   bag[k]--;p[k]=Math.min(100,p[k]+42);p.hp=Math.min(100,p.hp+5);return k==='food'?'Ate a meal':'Drank fresh water'
 }
 case 'fish':if(w.time<(p.nextFish||0))return 'Wait for the next bite'
   bag.fish++;p.nextFish=w.time+2.5;return '+1 Raw fish'
 case 'defend':{
   const s=w.shark
   if(distance(p,s)>5.5||s.away>w.time)return 'Move closer to the shark'
   s.away=w.time+17;s.attack=0;s.next=w.time+85;s.target=null;p.swim=0;bag.fish++;return 'Shark driven off   +1 Raw fish'
 }
 case 'build':{
   const {x,z,k}=a,err=placement(w,p,k,x,z)
   if(err)return err
   supplies.forEach((r,i)=>bag[r]-=recipes[k][i])
   const t=tileAt(w,x*TILE,z*TILE)
   if(k==='deck')w.tiles.push({x,z,hp:100,kind:'',rot:0,ready:0})
   else if(k==='repair'){t.hp=100;return 'Deck repaired'}
   else if(k==='remove'){supplies.forEach((r,i)=>bag[r]+=Math.floor(recipes[t.kind][i]/2));t.kind='';t.ready=0;return 'Structure removed'}
   else {t.kind=k;t.rot=(a.rot|0)&3;t.off=false;t.ready=k==='filter'?w.time+12:k==='garden'?w.time+24:0}
   return names[k]+' built'
 }
 case 'chest':{
   if(!Number.isInteger(a.i)||a.i<0||a.i>=5||w.opened.includes(a.i)||w.sailing||distance(p,spot(w,a.i))>4)return 'Chest unavailable'
   w.opened.push(a.i);bag.scrap+=2;bag.wood+=3;bag.food++;bag.water++
   if(!w.parts.includes(w.island)){w.parts.push(w.island);return 'Radio part found · '+w.parts.length+' / 3'}
   return '+3 Wood   +2 Scrap   +1 Food   +1 Water'
 }
 case 'use':{
   const t=w.tiles.find(t=>t.x===a.x&&t.z===a.z)
   if(!t||!t.hp||idist(p,t)>4)return 'Move closer'
   if(t.ready>w.time)return 'Ready in '+Math.ceil(t.ready-w.time)+' s'
   switch(t.kind){
    case 'sail':
      if(w.sailing){w.sailing=false;return 'Sail lowered'}
      if(Object.values(w.players).some(q=>!tileAt(w,q.x,q.z)?.hp))return 'Bring everyone aboard before sailing'
      if(w.dist<=17){w.island=(w.island+1)%3;w.dist=65;w.opened=[]}
      w.sailing=true;return 'Sailing to '+islands[w.island]
    case 'grill':
      if(t.ready){bag.food+=2;t.ready=0;return '+2 Cooked meals'}
      if(!bag.fish)return 'Use your fishing rod to catch a fish'
      bag.fish--;t.ready=w.time+10;return 'Cooking fish'
    case 'filter':bag.water+=2;t.ready=w.time+24;return '+2 Fresh water'
    case 'garden':bag.food+=2;t.ready=w.time+35;return '+2 Food'
    case 'lamp':t.off=!t.off;return t.off?'Lantern off':'Lantern lit'
    case 'radio':w.won=true;return 'Rescue signal sent'
   }break
 }
 case 'return':case 'revive':
   if(a.type==='revive'&&p.hp>0)return null
   if(a.type==='return'&&distance(p,{x:0,z:0})<7)return 'You are close to the raft'
   if(a.type==='revive'){for(const r of supplies)bag[r]=Math.max(0,bag[r]-1);Object.assign(p,player())}
   else {p.food=Math.max(0,p.food-8);p.water=Math.max(0,p.water-8);p.x=0;p.z=0;p.swim=0}
   return 'Back on the raft'
 }
 return null
}
export function step(w,dt,notify){
 w.time+=dt
 if(w.sailing){
   if(Object.values(w.players).some(p=>!tileAt(w,p.x,p.z)?.hp)){w.sailing=false;notify('Sail lowered · swimmer in water')}
   else {w.dist=Math.max(17,w.dist-dt*2.2)
    if(w.dist<=17){w.sailing=false;notify('Arrived at '+islands[w.island])}}
 }
 const speed=w.sailing?1.88:!w.caught&&w.time<16&&!w.tiles.some(t=>t.kind==='net')?.12:.42, nets=w.tiles.filter(t=>t.kind==='net'&&t.hp>0)
 for(let i=w.items.length-1;i>=0;i--){
   const o=w.items[i];o.z+=speed*dt;o.x+=Math.sin(o.id*11+w.time*.4)*dt*.094
   if(o.z>16){w.items.splice(i,1);continue}
   if(nets.some(t=>idist(o,t)<1.48)){const msg=collect(w,o);notify('Net   '+msg)}
 }
 while(w.items.length<38)w.items.push(spawn(w))
 const s=w.shark
 let tx=8.3*Math.sin(w.time*.23+2.23),tz=7.2*Math.cos(w.time*.23+2.23)
 const swimmer=Object.values(w.players).find(p=>p.swim>4&&p.hp>0&&Math.hypot(p.x,p.z)<42)
 if(s.away>w.time){tx*=2.3;tz*=2.3}
 else if(s.attack){
   tx=s.target.x*TILE;tz=s.target.z*TILE
   if(w.time>s.attack){
     const t=tileAt(w,tx,tz);t.hp=Math.max(0,t.hp-50)
     if(!t.hp&&t.kind==='sail')w.sailing=false
     notify(t.hp?'The shark damaged the deck':'Deck broken · repair with the hammer','attack_shark_hit_raft_03')
     s.attack=0;s.next=w.time+84;s.away=w.time+9
   }
 }else if(swimmer){
   tx=swimmer.x;tz=swimmer.z
   if(distance(swimmer,s)<1.65&&w.time>(s.bite||0)){swimmer.hp=Math.max(0,swimmer.hp-14);s.bite=w.time+3.8;s.away=w.time+2;notify('Shark bite · swim to safety','shar_attack_user')}
 }else if(w.time>=s.next){
   const edge=w.tiles.filter(t=>t.hp&&(t.x||t.z)&&w.tiles.filter(u=>neighbors(u,t)).length<4)
   const t=edge.sort((a,b)=>idist(s,a)-idist(s,b))[0]
   if(t){s.target={x:t.x,z:t.z};s.attack=w.time+11;notify('Shark at the raft · use your spear','attack_shark_hit_raft_03')}
   else s.next=w.time+60
 }
 const d=Math.hypot(tx-s.x,tz-s.z)
 if(d>.05){s.dx=(tx-s.x)/d;s.dz=(tz-s.z)/d;const v=Math.min(d,dt*(swimmer||s.attack?3.7:2.25));s.x+=s.dx*v;s.z+=s.dz*v}
 for(const p of Object.values(w.players)){
   if(!p.hp)continue
   p.swim=surface(w,p)<0?p.swim+dt:0
   p.food=Math.max(0,p.food-dt*(.177+p.walk*.043))
   p.water=Math.max(0,p.water-dt*(.237+p.walk*.059))
   if(!p.water||!p.food)p.hp=Math.max(0,p.hp-dt*1.6)
   else if(p.food>55&&p.water>55)p.hp=Math.min(100,p.hp+dt*.25)
 }
}
export function objective(w){
 if(w.won)return 'Rescue signal sent'
 if(w.shark.attack)return 'Repel the shark with your spear'
 if(w.caught===0)return 'Hook floating supplies'
 const has=k=>w.tiles.some(t=>t.kind===k&&t.hp)
 if(!has('filter'))return 'Build a water catcher'
 if(!has('sail'))return 'Build a sail'
 if(w.parts.length===3)return has('radio')?'Send a rescue signal':'Build the radio'
 if(w.sailing)return islands[w.island]+' · '+Math.ceil(w.dist-17)+' m'
 if(w.dist>17)return 'Use the sail to reach '+islands[w.island]
 if(!w.parts.includes(w.island))return 'Search an island chest'
 return 'Sail to '+islands[(w.island+1)%3]
}
