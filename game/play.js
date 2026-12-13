import {translate} from './locale.js'
import {loadArt,audio} from './assets.js'
import {createView} from './view.js'
import {createHud} from './hud.js'
import {connect} from './net.js'
import {createWorld,player,surface,tileAt,distance,keys,aim,context,act,preview,step,day,clamp,TILE} from './world.js'
const clock=()=>performance.now()
function pose(p){return [p.x,p.z,p.yaw,p.pitch,p.walk,p.act,p.jump,keys.indexOf(p.tool)]}
function motion(q,d,max=1000){
 if(!q||!Array.isArray(d)||d.length!==8||!d.every(Number.isFinite))return
 const [x,z,yaw,pitch,walk,action,jump,tool]=d
 if(Math.hypot(x-q.x,z-q.z)>max||Math.abs(x)>120||Math.abs(z)>120)return
 Object.assign(q,{x,z,yaw:yaw%(2*Math.PI),pitch:clamp(pitch,-1.48,1.48),walk:clamp(walk,0,1),act:clamp(action,0,1),jump:clamp(jump,0,1),tool:keys[tool]||'hook'})
}
export async function play(options){
 const {container,ac,multiplayer,roomId,name,saved,save,onLoad,onClose,menu}=options
 let settings=options.settings,art,view,hud,fx,link,raf,disposed=false,begun=false,paused=true,canSave=false
 const events=new AbortController(),listen=(o,k,f,opts={})=>o.addEventListener(k,f,{...opts,signal:events.signal})
 const host=!roomId
 let w=saved?.v===3?saved:createWorld(),id='HOST',p=w.players.HOST||player()
 w.players={HOST:p}
 let action=0,jumpT=0,cast=null,build='',rotation=0,plan,hit,interact
 let stick={x:0,y:0},down={},look=null,dead=false,won=w.won,lastSave=0,worldTick=0,frameTime=0,lastHud=0,lastState=0
 const seen=new Map(),lastAction=new Map()
 function syncPlayers(roster){
   if(!host)return
   for(const key of Object.keys(w.players))if(!roster.some(s=>s.id===key))delete w.players[key]
   roster.forEach(({id},idx)=>{if(!w.players[id])w.players[id]=player([0,.96,-.96,0][idx],idx===3?-1:.82)})
   if(link)link.send({t:'world',w})
 }
 function broadcast(text,sound){
   hud.toast(text);if(sound)fx.play(sound)
   if(link&&host)link.send({t:'notice',text,sound},true)
 }
 function sendAction(a,uid=id){
   if(!host){link.send({t:'action',a,d:pose(p)},true);return}
   const q=w.players[uid]
   if(!q)return
   const text=act(w,q,a)
   if(!text)return
   const sound=text.startsWith('Shark driven')?'attack_hit_shark_01':text.endsWith('built')?'raft_creak_01':text.startsWith('Radio part')?'hook_out':null
   if(sound)fx.play(sound)
   if(uid===id)hud.toast(text)
   else link.send({t:'notice',text,sound,reset:['return','revive'].includes(a.type)?[q.x,q.z]:null},true,uid)
   if(link)link.send({t:'world',w})
 }
 let joined,firstWorld
 function receive(data,uid){
   if(!data||disposed)return
   if(host){
     const q=w.players[uid];if(!q)return
     const now=clock(),elapsed=(now-(seen.get(uid)??now))*.001
     if(data.t==='pose'||data.t==='action'){
       motion(q,data.d,Math.max(1.8,Math.min(12,elapsed*6+.8)));seen.set(uid,now)
     }
     if(data.t==='action'&&data.a&&now-(lastAction.get(uid)||0)>85){
       lastAction.set(uid,now);sendAction(data.a,uid)
     }
   }else if(uid==='HOST'){
     if(data.t==='world'&&data.w?.players?.[id]){
       const keep=pose(p);w=data.w;p=w.players[id]
       if(firstWorld)motion(p,keep)
       else {firstWorld=true;joined?.()}
       lastState=clock()
     }else if(data.t==='group'&&Array.isArray(data.d)){
       for(const [key,d] of data.d)if(key!==id)motion(w.players[key],d)
     }else if(data.t==='notice'){
       hud.toast(data.text);if(data.sound)fx.play(data.sound)
       if(data.reset){p.x=data.reset[0];p.z=data.reset[1]}
     }
   }
 }
 function target(){
   plan=build?preview(w,p,build):null
   hit=p.tool==='hook'?aim(w,p):null;interact=context(w,p)
 }
 function select(k){
   p.tool=k;cast=null;build='';hud.close();target()
   if(k==='hammer')hud.open('build',w,p,link)
 }
 function use(){
   if(cast||action>.65)return
   target();action=1
   if(build){
     if(plan.err){hud.toast(plan.err);return}
     sendAction({type:'build',k:build,x:plan.x,z:plan.z,rot:rotation})
     if(build!=='deck'&&build!=='repair'&&build!=='remove')select('hook')
     target();return
   }
   if(p.tool==='hook'||p.tool==='rod'){
     if(p.tool==='hook'&&interact&&!hit){sendAction(interact.a);return}
     const fishing=p.tool==='rod',d=clamp(2/Math.tan(Math.max(.05,-p.pitch)),3.5,18)
     cast={f:0,duration:fishing?3.6:hit?1.16:.92,id:fishing?null:hit?.id,x:p.x-Math.sin(p.yaw)*d,z:p.z-Math.cos(p.yaw)*d,fishing}
     fx.play('hook_throw')
   }else if(p.tool==='spear'){fx.play('attack_01');sendAction({type:'defend'})}
   else if(p.tool==='food'||p.tool==='water')sendAction({type:p.tool==='food'?'eat':'drink'})
   else select('hammer')
 }
 function clearInput(){down={};stick.x=stick.y=0;look=null;if(hud)hud.stick.firstChild.style.transform='';p.walk=0}
 function dispatch(cmd){
   if(paused)return
   if(cmd==='close'){hud.close();if(!build&&p.tool==='hammer')select('hook');return}
   if(cmd==='pause'){if(hud.panel)dispatch('close');else if(build)dispatch('cancel');else menu('pause');return}
   if(cmd==='bag'||cmd==='hammer'){clearInput();if(hud.panel===(cmd==='bag'?'bag':'build'))dispatch('close');else if(cmd==='bag')hud.open('bag',w,p,link);else select('hammer');return}
   if(cmd.startsWith('place-')){build=cmd.slice(6);rotation=0;hud.close();target();return}
   if(['eat','drink','return'].includes(cmd)){hud.close();sendAction({type:cmd});return}
   if(hud.panel)return
   if(cmd==='primary')use()
   if(cmd==='jump'&&!jumpT&&surface(w,p)>=0)jumpT=.63
   if(cmd==='cancel')select('hook')
   if(cmd==='rotate')rotation=(rotation+1)%4
   if(cmd==='interact'){target();if(interact){sendAction(interact.a);action=1}}
   if(keys.includes(cmd)){
     if(cmd==='food'||cmd==='water'){select(cmd);action=0;use()}
     else select(cmd)
   }
 }
 function input(){
   listen(window,'keydown',e=>{
     if(paused||e.ctrlKey||e.metaKey||e.altKey)return
     down[e.code]=true
     const cmd=({KeyE:'interact',KeyB:'hammer',KeyI:'bag',KeyR:'rotate',Escape:'pause',KeyP:'pause',Space:'jump',KeyF:'primary',Tab:'bag'})[e.code]||(/^Digit[1-6]$/.test(e.code)?keys[+e.code.at(-1)-1]:'')
     if(cmd){e.preventDefault();if(!e.repeat)dispatch(cmd)}
   })
   listen(window,'keyup',e=>{delete down[e.code]})
   listen(window,'blur',clearInput)
   listen(document,'visibilitychange',()=>{clearInput();if(document.hidden){saveNow();if(!paused&&!multiplayer)menu('pause')}})
   listen(window,'pagehide',saveNow)
   const canvas=view.canvas
   listen(canvas,'contextmenu',e=>e.preventDefault())
   listen(canvas,'pointerdown',e=>{
     if(paused||look||hud.panel)return
     if(ac?.state==='suspended')ac.resume().catch(()=>{})
     canvas.setPointerCapture(e.pointerId)
     look={id:e.pointerId,x:e.clientX,y:e.clientY,travel:0,button:e.button}
   })
   listen(canvas,'pointermove',e=>{
     if(!look||look.id!==e.pointerId||paused)return
     const dx=e.clientX-look.x,dy=e.clientY-look.y
     look.x=e.clientX;look.y=e.clientY;look.travel+=Math.abs(dx)+Math.abs(dy)
     const k=settings.sens*(e.pointerType==='touch'?.0055:.0039)
     p.yaw-=dx*k;p.pitch=clamp(p.pitch-dy*k,-1.44,1.35)
   })
   listen(canvas,'pointercancel',()=>look=null)
   listen(canvas,'pointerup',e=>{if(look?.id===e.pointerId){if(look.travel<9)dispatch(look.button===2?'interact':'primary');look=null}})
   const pad=hud.stick
   const move=e=>{
     if(!pad.hasPointerCapture(e.pointerId))return
     const b=pad.getBoundingClientRect(),r=b.width*.34
     const x=e.clientX-b.left-b.width/2,y=e.clientY-b.top-b.height/2,l=Math.max(r,Math.hypot(x,y))
     stick.x=x/l;stick.y=y/l;pad.firstChild.style.transform='translate('+stick.x*r+'px,'+stick.y*r+'px)'
   }
   listen(pad,'pointerdown',e=>{pad.setPointerCapture(e.pointerId);move(e)})
   listen(pad,'pointermove',move)
   listen(pad,'lostpointercapture',()=>{stick.x=stick.y=0;pad.firstChild.style.transform=''})
 }
 function free(x,z){
   if(Math.hypot(x,z)>110)return false
   const y=surface(w,{x,z}),cur=surface(w,p)
   if(y>Math.max(cur,.42)+.6+p.jump)return false
   const test=(a,b,t)=>{
     const dx=a-t.x*TILE,dz=b-t.z*TILE
     if(t.kind==='wall'){
       const r=t.rot*Math.PI*.5
       return Math.abs(dx*Math.sin(r)+dz*Math.cos(r)+.82)<.21&&Math.abs(dx*Math.cos(r)-dz*Math.sin(r))<1
     }
     return Math.hypot(dx,dz)<(t.kind==='lamp'||t.kind==='sail'?.32:.48)
   }
   return !w.tiles.some(t=>t.hp&&t.kind&&t.kind!=='net'&&test(x,z,t)&&!test(p.x,p.z,t))
 }
 function control(dt){
   const lr=stick.x+(down.KeyD||down.ArrowRight?1:0)-(down.KeyA||down.ArrowLeft?1:0)
   const f=-stick.y+(down.KeyW||down.ArrowUp?1:0)-(down.KeyS||down.ArrowDown?1:0)
   if(down.KeyQ)p.yaw+=dt*2.3
   p.walk=Math.min(1,Math.hypot(lr,f))
   const v=dt*(p.swim?2.85:down.ShiftLeft?5.35:3.75)/Math.max(1,Math.hypot(lr,f))
   const dx=(lr*Math.cos(p.yaw)-f*Math.sin(p.yaw))*v,dz=(-lr*Math.sin(p.yaw)-f*Math.cos(p.yaw))*v
   if(p.walk){if(free(p.x+dx,p.z))p.x+=dx;if(free(p.x,p.z+dz))p.z+=dz}
   jumpT=Math.max(0,jumpT-dt);p.jump=Math.sin(jumpT/.63*Math.PI)*.68
   action=Math.max(0,action-dt/.42);p.act=action
   if(cast){
     const last=cast.f;cast.f+=dt/cast.duration
     if(last<.48&&cast.f>=.48)fx.play(cast.fishing?'fish_splash_01':'hook_splash_01')
     if(cast.f>=1){
       if(cast.fishing)sendAction({type:'fish'})
       else if(cast.id)sendAction({type:'hook',id:cast.id})
       else hud.toast('Aim the circle at floating supplies')
       fx.play('hook_out');cast=null
     }
   }
 }
 function saveNow(){if(canSave&&!multiplayer&&!disposed)save(w)}
 function pause(v){paused=v;if(v)clearInput();else frameTime=clock();fx?.toggle(settings.sound&&(!v||multiplayer))}
 function dispose(){
   if(disposed)return
   saveNow();disposed=true
   cancelAnimationFrame(raf);events.abort();link?.close();hud?.dispose();view?.dispose();art?.dispose();fx?.dispose();if(ac&&ac.state!=='closed')ac.close().catch(()=>{})
 }
 let prevHP=100,netTimer=0,worldTimer=0
 function frame(now){
   if(disposed)return
   const dt=clamp((now-frameTime)/1000,0,.12);frameTime=now
   if((paused||hud.panel)&&!multiplayer){
     if(hud.panel&&!paused&&now-lastHud>90){hud.update(w,p,link,{plan,focus:interact,aim:hit,cast});lastHud=now}
     raf=requestAnimationFrame(frame);return
   }
   if(!paused&&!hud.panel&&p.hp>0)control(dt)
   if(host){
     let left=dt
     while(left>0){const h=Math.min(left,1/30);step(w,h,broadcast);left-=h}
   }else if(clock()-lastState<500){
     w.time+=dt
     for(const o of w.items)o.z+=dt*(w.sailing?1.88:!w.caught&&w.time<16&&!w.tiles.some(t=>t.kind==='net')?.12:.42)
     if(w.sailing)w.dist=Math.max(17,w.dist-2.2*dt)
     p.swim=surface(w,p)<0?p.swim+dt:0
   }
   if(link&&link.players.length>1){
     if(now-netTimer>=32){
       netTimer=now
       if(host)link.send({t:'group',d:Object.entries(w.players).map(([key,q])=>[key,pose(q)])})
       else link.send({t:'pose',d:pose(p)})
     }
     if(host&&now-worldTimer>=100){worldTimer=now;link.send({t:'world',w})}
   }
   if(p.hp<prevHP-.1)hud.hit()
   prevHP=p.hp
   if(!p.hp&&!dead){dead=true;cast=null;dispatch('close');menu('dead')}
   if(p.hp>0)dead=false
   if(w.won&&!won){won=true;hud.close();menu('win')}
   target()
   if(now-lastHud>48){hud.update(w,p,link,{plan,focus:interact,aim:hit,cast});lastHud=now}
   const onDeck=tileAt(w,p.x,p.z)?.hp>0
   fx.update(w.time,onDeck,p.walk>.1,w.tiles.some(t=>t.kind==='grill'&&t.ready>w.time&&Math.hypot(p.x-t.x*TILE,p.z-t.z*TILE)<3.5))
   view.draw(w,p,id,dt,cast,plan,rotation)
   if(now-lastSave>5000){saveNow();lastSave=now}
   raf=requestAnimationFrame(frame)
 }
 try{
   onLoad('Loading models and textures…');fx=audio(ac,settings.sound)
   art=await loadArt()
   onLoad('Preparing ocean and lighting…')
   view=await createView(container,art,settings.quality)
   hud=createHud(container,dispatch,settings.lang)
   const language=l=>view.canvas.setAttribute('aria-label',translate('Ocean and raft, drag to look around',l))
   language(settings.lang)
   if(multiplayer){
     onLoad(host?'Opening the room…':'Joining the crew…')
     link=await connect({roomId,name,onMessage:receive,onPlayers:syncPlayers,onClose:reason=>{if(!disposed)onClose(reason)}})
     id=link.id
     if(host)syncPlayers(link.players)
     else if(!firstWorld)await new Promise((resolve,reject)=>{
       const timeout=setTimeout(()=>reject(Error('The host is not responding. Try joining again.')),20000)
       joined=()=>{clearTimeout(timeout);resolve()}
     })
   }
   onLoad('Rendering the first frame…')
   target();view.draw(w,p,id,.016,null,null,0)
   input()
   return {dispose,pause,backend:view.backend,configure(s){if(settings.lang!==s.lang){hud.language(s.lang);language(s.lang)}settings=s;view.configure(s.quality);fx.toggle(s.sound&&(!paused||multiplayer))},
     begin(){if(begun)return;begun=true;canSave=true;frameTime=clock();raf=requestAnimationFrame(frame)},
     summary(){return link?link.players.map(q=>q.name).join(', ')+' · '+translate(link.status(),settings.lang)+' · '+translate('The game stays live.',settings.lang):'Day '+day(w)+' · '+w.tiles.length+' deck sections · '+w.parts.length+'/3 radio parts'},
     revive(){sendAction({type:'revive'});clearInput()}
   }
 }catch(e){dispose();throw e}
}
