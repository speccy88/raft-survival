import {icons,names,keys,recipes,afford,objective,day,cycle,distance} from './world.js'
const ic=k=>'<img alt="" src="./media/icons/'+icons[k]+'.webp" draggable="false">'
const svg=i=>document.getElementById('hud-icons').children[i].outerHTML
import {translate} from './locale.js'
export function createHud(container,dispatch,lang){
const t=s=>translate(s,lang)
const btn=(action,label,content,cls='circle')=>'<button data-do="'+action+'" class="'+cls+'" aria-label="'+t(label)+'" title="'+t(label)+'">'+content+'</button>'

 const div=document.createElement('div')
 div.className='hud'
 const touch=matchMedia('(pointer:coarse)').matches||navigator.maxTouchPoints>0
 div.classList.toggle('touch',touch)
 const stats=['hp','food','water']
 div.innerHTML='<div class="vitals">'+stats.map((k,i)=>'<div class="vital '+k+'" title="'+t(['Health','Hunger','Hydration'][i])+'">'+svg([2,4,3][i])+'<div><i></i></div><b></b></div>').join('')+'</div>'+
 '<div class="goal"><div class="date"></div><div class="task"></div></div>'+
 '<div class="tools">'+btn('bag','Supplies',svg(5))+btn('pause','Game menu',svg(0))+'</div><div class="peers"></div>'+
 '<div class="ret"></div><div class="target"></div><div class="feed"></div>'+
 '<button data-do="interact" class="interact" hidden></button>'+
 '<div class="dock">'+keys.map((k,i)=>btn(k,names[k],ic(k)+'<small>'+(i+1)+'</small><strong></strong>','slot')).join('')+'</div>'+
 '<div class="hint"></div><div class="stick"><div></div></div><div class="mobile">'+btn('primary','Use tool',ic('hook'))+btn('jump','Jump',svg(8))+'</div>'+
 '<div class="edit">'+btn('rotate','Rotate',svg(18))+btn('cancel','Cancel',svg(14))+'</div>'+
 '<div class="veil" hidden><section class="sheet"></section></div><div class="hurt"></div>'
 container.append(div)
 const el=(s)=>div.querySelector('.'+s),bar=[...div.querySelectorAll('.vital')],slots=[...div.querySelectorAll('.slot')],veil=el('veil'),sheet=el('sheet'),primary=el('mobile').firstChild
 let panel='',toastTimer=0,hit=0,first=true,previous='',lastKey='',opened=0,activeRecipe='deck',cache,redraw=true
 function set(node,value){if(node.textContent!==value)node.textContent=value}
 function toast(text){
   if(!text)return
   set(el('feed'),t(text));toastTimer=performance.now()+2500
 }
 function close(){panel='';veil.hidden=true;sheet.innerHTML='';cache=''}
 const cost=(w,k)=>['wood','leaf','scrap','part'].map((m,i)=>{
   const need=i===3?(k==='radio'?3:0):recipes[k][i],have=i===3?w.parts.length:w.inv[m]
   return !need?'':'<span class="'+(have<need?'short':'')+'">'+ic(m)+have+'/'+need+'</span>'
 }).join('')
 function panelUI(w,p,link){
   const state=panel+JSON.stringify(w.inv)+w.parts.length+activeRecipe+(link?link.status()+link.players.length:'')
   if(cache===state)return
   cache=state
   const header='<header><h2>'+t(panel==='bag'?'Supplies':'Build')+'</h2>'+btn('close','Close',svg(14),'bare')+'</header>'
   const stock='<div class="stock">'+['wood','leaf','scrap','fish','food','water','part'].map(k=>'<div>'+ic(k)+'<b>'+t(names[k])+'</b><span>'+(k==='part'?w.parts.length+'/3':w.inv[k])+'</span></div>').join('')+'</div>'
   if(panel==='bag'){
     sheet.innerHTML=header+stock+'<div class="twin"><button class="action" data-do="eat">' + t('Eat') + '</button><button class="action" data-do="drink">' + t('Drink') + '</button></div>'+
     (distance(p,{x:0,z:0})>=7?'<button class="action" data-do="return">' + t('Return to raft (−8 food and water)') + '</button>':'')+
     '<button class="action gold" data-do="hammer">'+svg(6)+t('Build')+'</button>'+
     (link?'<p class="note">'+t('Shared with')+' '+link.players.map(v=>v.name).join(', ')+' · '+t(link.status())+'</p>':'')
   }else{
     const k=activeRecipe
     sheet.innerHTML=header+'<div class="patterns">'+Object.keys(recipes).map(key=>btn('pick-'+key,names[key],ic(key)+'<span>'+t(names[key])+'</span>','recipe '+(k===key?'chosen ':'')+(afford(w,key)?'':'lacking'))).join('')+'</div>'+
     '<div class="detail"><p>'+t(recipes[k][3])+'</p><div class="cost">'+cost(w,k)+'</div></div><button class="action gold" data-do="place" '+(!afford(w,k)?'disabled':'')+'>'+(afford(w,k)?(k==='repair'||k==='remove'?t(names[k]):lang==='fr'?'Placer · '+t(names[k]):'Place '+names[k].toLowerCase()):t('More supplies needed'))+'</button>'
   }
 }
 div.addEventListener('click',ev=>{
   if(ev.target===veil)return dispatch('close')
   const key=ev.target.closest('button')?.dataset.do
   if(!key)return
   if(key.startsWith('pick-')){activeRecipe=key.slice(5);cache='';redraw=true;return}
   dispatch(key==='place'?'place-'+activeRecipe:key)
 })
 function open(k,w,p,link){panel=k;cache='';veil.hidden=false;panelUI(w,p,link);sheet.scrollTop=0}
 function update(w,p,link,options){
   const {plan,focus,aim,cast}=options
   const now=performance.now()
   if(first){opened=now;first=false}
   stats.forEach((k,i)=>{
     const value=Math.ceil(p[k]),line=bar[i]
     if(line.dataset.n!==''+value){line.dataset.n=value;line.querySelector('i').style.width=value+'%';set(line.lastChild,value);line.classList.toggle('low',value<25)}
   })
   if(panel)panelUI(w,p,link)
   if(link){set(el('peers'),link.players.length+'/4 · '+t(link.status()))}
   const time=cycle(w)%1
   set(el('date'),t('Day')+' '+day(w)+'  ·  '+t(time<.24||time>.76?'Night':time<.42?'Morning':time<.70?'Daylight':'Dusk'))
   set(el('task'),t(objective(w)))
   const key=p.tool
   if(previous!==key){
     previous=key;slots.forEach((n,i)=>n.classList.toggle('active',keys[i]===key))
     primary.innerHTML=ic(key)
   }
   for(let i=4;i<=5;i++)set(slots[i].lastChild,w.inv[keys[i]]+'')
   el('edit').hidden=!plan
   el('ret').classList.toggle('catch',!!aim&&key==='hook')
   const describe=plan?(plan.err||names[plan.k]+(touch?' · Tap to place':' · Click to place')):cast?(cast.fishing?'Fishing…':'Reeling in…'):key==='hook'&&aim?names[aim.k]+' · '+Math.round(distance(p,aim))+' m':''
   set(el('target'),t(describe))
   el('target').classList.toggle('warning',!!plan?.err)
   el('interact').hidden=!focus||!!plan||!!cast
   if(focus)set(el('interact'),(touch?'':'E   ')+t(focus.label))
   el('feed').hidden=now>toastTimer
   let hint=''
   if(now-opened<10500&&!w.caught)hint=touch?'Drag to look · Tap to cast':'WASD to move · Drag to look · Click to cast'
   else if(p.swim>0)hint=distance(p,{x:0,z:0})>7?'Open supplies to return to the raft':'Swim to the edge to climb aboard'
   else if(key==='rod')hint=touch?'Tap to fish':'Click to fish'
   else if(key==='spear')hint=touch?'Tap near the shark to repel it':'Click near the shark to repel it'
   else if(plan)hint=touch?'Aim at a section · Tap to confirm':'R to rotate · Esc to cancel'
   else if(!touch)hint='B  Build      I  Supplies      Esc  Menu'
   set(el('hint'),t(hint))
   const danger=p.hp<30?.45:0;el('hurt').style.opacity=Math.max(danger,(hit-now)/600,0)
 }
 return {update,toast,open,close,language(v){
   lang=v;cache=''
   const labels=['Health','Hunger','Hydration']
   bar.forEach((e,i)=>e.title=t(labels[i]))
   const actions={bag:'Supplies',pause:'Game menu',primary:'Use tool',jump:'Jump',rotate:'Rotate',cancel:'Cancel'}
   div.querySelectorAll('button[data-do]').forEach(e=>{
    const k=e.dataset.do,label=actions[k]||names[k]
    if(label){e.title=t(label);e.setAttribute('aria-label',t(label))}
   })
   toastTimer=0
 },hit(){hit=performance.now()+590},dispose:()=>div.remove(),get panel(){return panel},stick:el('stick'),touch}
}
