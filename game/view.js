import * as T from 'three/webgpu'
import {software} from './software.js'
import {createSea,daylight,wave} from './sea.js'
import {createIsland,ground,lootSpots} from './islands.js'
import {makePiece} from './raftart.js'
import {createHands,createSurvivor} from './hands.js'
import {itemVisible,surface,cycle,islandX,clamp,TILE,distance} from './world.js'
const PI=Math.PI,V=T.Vector3,sin=Math.sin,cos=Math.cos
const angle=(from,to,k)=>from+Math.atan2(sin(to-from),cos(to-from))*k
const tileKey=t=>t.x+','+t.z
function centered(o){
 const box=new T.Box3().setFromObject(o),p=box.getCenter(new V())
 o.position.sub(p)
 const g=new T.Group();g.add(o);return g
}
function ghost(piece,col){
 const o=piece.clone(true)
 const mat=new T.MeshBasicMaterial({color:col,transparent:true,opacity:.54,depthWrite:false})
 o.traverse(m=>{if(m.isMesh){m.material=mat;m.castShadow=m.receiveShadow=false;m.renderOrder=15}})
 o.userData.tint=mat
 return o
}
export async function createView(container,art,quality){
 const touch=navigator.maxTouchPoints>0
 let renderer
 try{
   renderer=new T.WebGPURenderer({antialias:quality!=='Performance',powerPreference:'high-performance'})
   await renderer.init()
 }catch{renderer=software()}
 const gpu=renderer.backend.isWebGPUBackend, cpu=renderer.backend.cpu,backend=gpu?'WebGPU':cpu?'Software 3D':'WebGL 2'
 const canvas=renderer.domElement
 canvas.setAttribute('aria-label','Ocean and raft, drag to look around')
 container.prepend(canvas)
 const scene=new T.Scene(),cam=new T.PerspectiveCamera(68,1,.035,520)
 scene.add(cam)
 let scale=1,auto=1,frames=0,acc=0
 function resize(){
   const width=innerWidth,height=innerHeight
   cam.aspect=width/height;cam.fov=cam.aspect<.82?76:68;cam.updateProjectionMatrix()
   const ceiling=cpu?(quality==='High'?1000000:quality==='Performance'?185000:465000):quality==='High'?3950000:quality==='Performance'?740000:quality==='Balanced'?1380000:(touch?1550000:2200000)
   scale=Math.min(devicePixelRatio,Math.sqrt(ceiling/(width*height)))*(quality==='Auto'?auto:1)
   renderer.setSize(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)),false)
 }
 resize();window.addEventListener('resize',resize)
 scene.background=new T.Color(0x6ad6f7);scene.fog=new T.FogExp2(0xa6e9fc,.0105)
 const hemi=new T.HemisphereLight(0xfffeff,0x71c5dd,1.8),sun=new T.DirectionalLight(0xffefd9,2.1)
 sun.target.position.set(0,0,0);scene.add(hemi,sun,sun.target)
 renderer.shadowMap.enabled=quality!=='Performance'
 renderer.shadowMap.type=T.PCFShadowMap
 sun.castShadow=true
 sun.shadow.mapSize.setScalar(quality==='High'?2048:1024)
 Object.assign(sun.shadow.camera,{left:-9,right:9,top:9,bottom:-9,near:1,far:68})
 sun.shadow.camera.updateProjectionMatrix()
 sun.shadow.normalBias=.022;sun.shadow.bias=-.00023;sun.shadow.radius=1.55
 const lights=Array.from({length:2},()=>new T.PointLight(0xffa552,0,6,1.65))
 scene.add(...lights)
 const sea=cpu?{update(){},dispose(){}}:createSea(scene),hands=createHands(cam,art)
 const raft=new T.Group();scene.add(raft)
 const decks=new Map(),objects=new Map(),items=new Map(),avatars=new Map()
 const islands=[0,1,2].map(type=>{
   const model=createIsland(type,art)
   scene.add(model)
   const chests=lootSpots(type).map(s=>{
     const c=art.prefab('Chest2');const b=new T.Box3().setFromObject(c)
     c.position.set(s.x-(b.min.x+b.max.x)*.5,ground(type,s.x,s.z)-b.min.y+.02,s.z-(b.min.z+b.max.z)*.5);model.add(c);return c
   })
   return {model,chests}
 })
 const shark=art.mesh(77);shark.geometry=shark.geometry.clone().rotateX(-PI/2).scale(151,151,151)
 const sharkPos=shark.geometry.attributes.position,bones=sharkPos.array.slice()
 shark.castShadow=false;scene.add(shark)
 const salvage={wood:91,barrel:66,leaf:68,crate:69,scrap:115}
 const assets=Object.fromEntries(Object.entries(salvage).map(([k,id])=>{
   const m=art.mesh(id)
   m.castShadow=false;m.material=m.material.clone();m.material.color.multiplyScalar(1.23)
   return [k,centered(m)]
 }))
 const ropeGeo=new T.BufferGeometry(),ropePts=new T.BufferAttribute(new Float32Array(63),3)
 ropeGeo.setAttribute('position',ropePts)
 const rope=new T.Line(ropeGeo,new T.LineBasicMaterial({color:0xffdb92}))
 rope.frustumCulled=false
 const hook=centered(art.mesh(60));hook.scale.setScalar(.7)
 const ring=new T.Mesh(new T.RingGeometry(.92,1,44),new T.MeshBasicMaterial({side:T.DoubleSide,color:0xe4ffff,transparent:true,opacity:.7,depthWrite:false}))
 ring.rotation.x=-PI/2;ring.renderOrder=20
 scene.add(rope,hook,ring)
 let ghostObj,ghostKind,yy=2,initialized=false
 const a=new V(),end=new V()
 function place(obj,t){
   const yaw=(t.rot||0)*PI/2,r=t.kind==='wall'?-.82:0
   obj.rotation.y=yaw
   obj.position.set(t.x*TILE+sin(yaw)*r,0,t.z*TILE+cos(yaw)*r)
 }
 function draw(w,p,id,dt,cast,plan,rot){
   const t=w.time,light=daylight(cycle(w)%1),power=light.strength,night=power<.12
   const ease=1-Math.exp(-dt*16)
   const y=surface(w,p),bob=wave(0,0,t)*.43
   raft.position.y=.42+bob
   raft.rotation.set(sin(t*1.85)*.009,0,cos(t*1.23)*.012)
   const afloat=y===.42
   const eye=y<0?.55+wave(p.x,p.z,t)*.82:1.57+y+(afloat?bob:0)
   yy=initialized?T.MathUtils.lerp(yy,eye,ease):eye;initialized=true
   cam.position.set(p.x,yy+p.jump+sin(t*9)*.027*p.walk,p.z)
   cam.rotation.set(p.pitch,p.yaw,sin(t*4)*.004*p.walk,'YXZ')
   sea.update(t,cycle(w)%1,p.x,p.z,w,islandX(w))
   scene.fog.color.copy(light.horizon)
   hemi.intensity=.76+power*.96
   hemi.color.setHex(0x749bd3).lerp(new T.Color(0xfff9ee),power)
   hemi.groundColor.setHex(0x3267a1).lerp(new T.Color(0x69bdd1),power)
   sun.color.setHex(night?0x89baff:0xffebca).lerp(new T.Color(0xff9856),light.dusk)
   sun.intensity=.74+power*2.12
   sun.target.position.set(Math.round(p.x/3)*3,0,Math.round(p.z/3)*3)
   sun.position.copy(night?light.moon:light.sun);sun.position.y=Math.max(.23,sun.position.y)
   sun.position.multiplyScalar(30).add(sun.target.position)
   islands.forEach(({model,chests},i)=>{
     if(w.island===i){model.position.set(islandX(w),0,-w.dist);chests.forEach((c,index)=>c.visible=!w.opened.includes(index))}
     else {model.position.set(i===(w.island+1)%3?-85:97,0,i===(w.island+1)%3?-54:30);chests.forEach(c=>c.visible=false)}
   })
   let n=0
   for(const tile of w.tiles){
     const key=tileKey(tile)
     let d=decks.get(key)
     if(!d){
       d=makePiece('deck',art,(tile.x+tile.z*3+48)%4)
       d.position.set(tile.x*TILE,0,tile.z*TILE)
       raft.add(d);decks.set(key,d)
     }
     if(d.userData.hp!==tile.hp){
       const m=d.children[0]
       if(!d.userData.unique){m.material=m.material.clone();d.userData.unique=true}
       m.material.color.setHex(tile.hp===100?0xffffff:tile.hp?0xc49379:0x735b50)
       d.position.y=tile.hp?0:-.35;d.rotation.x=tile.hp?0:-.155;d.userData.hp=tile.hp
     }
     let o=objects.get(key)
     if(o&&(!tile.kind||o.name!==tile.kind)){raft.remove(o);objects.delete(key);o=null}
     if(!tile.kind)continue
     if(!o){o=makePiece(tile.kind,art);place(o,tile);objects.set(key,o);raft.add(o)}
     o.visible=!!tile.hp
     const burning=tile.kind==='grill'?tile.ready>t:tile.kind==='lamp'&&!tile.off
     const active=tile.kind==='sail'?w.sailing:tile.kind==='radio'?w.won:tile.kind==='lamp'||tile.kind==='grill'?burning:tile.ready<=t
     o.userData.update?.(t,active)
     if(o.visible&&burning&&n<lights.length){
       const l=lights[n++];l.position.copy(o.position);l.position.y=raft.position.y+(tile.kind==='lamp'?1.58:.5)
       l.intensity=(3.9+sin(12*t)*.23)*(1.6-power)
     }
   }
   while(n<lights.length)lights[n++].intensity=0
   if(ghostObj)ghostObj.visible=false
   if(plan){
     const kind=['repair','remove'].includes(plan.k)?'deck':plan.k
     if(kind!==ghostKind){if(ghostObj){raft.remove(ghostObj);ghostObj.userData.tint.dispose()}
       ghostKind=kind;ghostObj=ghost(makePiece(kind,art),0x68ffbd);raft.add(ghostObj)}
     ghostObj.visible=true;place(ghostObj,{...plan,kind,rot});ghostObj.position.y+=.06;ghostObj.userData.tint.color.setHex(plan.err?0xff6553:0x40ffc1)
   }
   for(const [k,m] of items)if(!w.items.some(it=>it.id===k)){scene.remove(m);items.delete(k)}
   for(const it of w.items){
     let o=items.get(it.id)
     if(!o){o=assets[it.k].clone();o.scale.setScalar(it.k==='crate'?.72:it.k==='leaf'?1.38:1);scene.add(o);items.set(it.id,o)}
     const x=it.x,z=it.z
     o.visible=itemVisible(w,it)
     o.position.set(x,wave(x,z,t)+(it.k==='crate'?.11:it.k==='leaf'?.047:it.k==='wood'?.08:it.k==='scrap'?.16:.08),z)
     o.rotation.set(.12*sin(t*1.8+x),it.id*1.37+.22*sin(t*.7+z),.12*cos(t*2-z)+(it.k==='barrel'?.27:0))
   }
   const s=w.shark
   shark.position.lerp(a.set(s.x,wave(s.x,s.z,t)*.8-(s.away>t?1.24:s.attack?.12:.33),s.z),initialized&&shark.position.lengthSq()?ease:1)
   shark.rotation.y=angle(shark.rotation.y,Math.atan2(-s.dz||0,s.dx||.01),ease*.7)
   for(let i=0;i<sharkPos.count;i++){const x=bones[3*i];sharkPos.setZ(i,bones[3*i+2]+sin(t*5+x*1.5)*(.05+Math.max(0,-x)**2*.11))}
   sharkPos.needsUpdate=true
   for(const [uid,o] of avatars)if(!w.players[uid]){scene.remove(o);avatars.delete(uid)}
   for(const [uid,q] of Object.entries(w.players)){
     if(uid===id)continue
     let o=avatars.get(uid),init=!o
     if(!o){o=createSurvivor(art,Object.keys(w.players).indexOf(uid));avatars.set(uid,o);scene.add(o)}
     const sy=surface(w,q)
     o.position.lerp(a.set(q.x,(sy<0?-.95+wave(q.x,q.z,t):sy===.42?.42+bob:sy)+q.jump,q.z),init?1:1-Math.exp(-dt*13))
     o.rotation.y=angle(o.rotation.y,q.yaw,ease)
     o.userData.update(t,q.walk,q.tool,q.act)
   }
   hands.update({time:t,tool:p.tool,walk:p.walk,action:p.act,casting:!!cast})
   hook.visible=rope.visible=ring.visible=!!cast
   if(cast){
     const o=items.get(cast.id),pull=clamp((cast.f-.53)/.47,0,1),fly=clamp(cast.f/.48,0,1)
     const x=o?.position.x??cast.x,z=o?.position.z??cast.z
     hands.tip.getWorldPosition(a)
     end.set(x,wave(x,z,t)+.13,z).lerp(a,1-fly+pull)
     end.y+=sin(fly*PI)*1.85+sin(pull*PI)*.21
     hook.position.copy(end);hook.rotation.set(.5,t*6,.45);hook.visible=!cast.fishing
     if(o&&pull>0){o.visible=true;o.position.copy(end)}
     ring.visible=fly>.94&&pull<.48;ring.position.set(end.x,wave(end.x,end.z,t)+.055,end.z)
     ring.scale.setScalar(.32+.72*((cast.f*7)%1))
     for(let k=0;k<=20;k++){const r=k/20;ropePts.setXYZ(k,a.x+(end.x-a.x)*r,a.y+(end.y-a.y)*r-sin(PI*r)*.25,a.z+(end.z-a.z)*r)}
     ropePts.needsUpdate=true
   }
   if(cpu)renderer.render(scene,cam,t,cycle(w)%1)
   else renderer.render(scene,cam)
   if(quality==='Auto'&&dt>0){
     frames++;acc+=dt
     if(acc>2.5){const fps=frames/acc;const prev=auto
       if(fps<(cpu?16:42))auto=Math.max(cpu?.80:.60,auto-.1)
       if(fps>57)auto=Math.min(1,auto+.05)
       if(prev!==auto)resize()
       frames=0;acc=0
     }
   }
 }
 function dispose(){
   window.removeEventListener('resize',resize)
   sea.dispose();sun.shadow.dispose()
   const seen=new Set()
   scene.traverse(o=>{for(const v of [o.geometry,o.material,o.material?.map])if(v&&!seen.has(v)){seen.add(v);v.dispose?.()}})
   renderer.dispose();canvas.remove()
 }
 return {canvas,backend,draw,dispose,configure(q){if(q!==quality){quality=q;resize()}}}
}
