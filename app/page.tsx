"use client"
import {useEffect,useState,useRef} from 'react'
import {UsersRound, UserRound, BookOpen, Settings, X, Maximize, Minimize, Volume2, VolumeX, RefreshCw, Play, RotateCcw, Pause, Sun, Heart, Droplet, Fish, PackageOpen, Hammer, Hand, ArrowBigUp, Anchor, Check, Navigation, Waves, LifeBuoy, House, Crosshair, MoveUp, Undo2, MousePointer2} from 'lucide-react'
import {translate} from '../game/locale.js'
import {listRooms} from '../game/net.js'
const titles:any={guide:'How to play',prefs:'Settings',multi:'Multiplayer',saved:'Solo game',reset:'Start over?',pause:'Game menu',error:'Game unavailable',loading:'Loading ocean',dead:'Lost at sea',win:'Rescue signal received',build:'Build',bag:'Supplies'}
const read=(k:string,init:string)=>{try{return localStorage.getItem(k)||init}catch{return init}}
const remember=(k:string,v:string)=>{try{localStorage.setItem(k,v)}catch{}}
const saveKey='raft.save3'
type Dialog=string
export default function Home(){
  const multiplayerSite = typeof document !== 'undefined' && document.documentElement.dataset.multiplayer
  const [lang,setLang]=useState('fr')
  const t=(s:string)=>translate(s,lang)
  function language(v:string){remember('raft.lang',v);setLang(v)}
  useEffect(()=>{
    function blockGameGesture(event: Event) {
      const target = event.target
      if (!(target instanceof Element) || !event.cancelable) return
      if (target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return
      if (event.type === 'touchstart' && (!target.closest('.stick') || target.closest('button,a,label,[data-action]'))) return
      event.preventDefault()
    }
    const gestures = ['selectstart','contextmenu','dragstart','touchstart']
    for (const type of gestures) document.addEventListener(type, blockGameGesture, {capture:true, passive:false})
    return ()=>{ for (const type of gestures) document.removeEventListener(type, blockGameGesture, true) }
  },[])
  useEffect(()=>{document.documentElement.lang=lang==='fr'?'fr-CA':'en'},[lang])
  const game=useRef<any>(null), menuAudio=useRef<HTMLAudioElement>(null), screen=useRef<HTMLDivElement>(null)
  const [panel,setPanel]=useState<Dialog>(''), [playing,setPlaying]=useState(false),[message,setMessage]=useState(''), [name,setName]=useState(''), [rooms,setRooms]=useState<any[]>([]), [sound,setSound]=useState(true), [music,setMusic]=useState(true),[quality,setQuality]=useState('Auto'),[sens,setSens]=useState(1), [full,setFull]=useState(false), [fullscreen,setFullscreen]=useState(false),[save,setSave]=useState<any>(null), [backend,setBackend]=useState(''),[mode,setMode]=useState(''),[refresh,setRefresh]=useState(0)
  const current=useRef<Dialog>(''),waiting=useRef(false),session=useRef(0)
  function saved(){try{setSave(JSON.parse(read(saveKey,'null')))}catch{setSave(null)}}
  useEffect(()=>{
    setLang(read('raft.lang','fr')==='en'?'en':'fr')
    setSound(read('raft.fx','on')==='on'); setMusic(read('raft.music','on')==='on'); setQuality(read('raft.quality','Auto'));setSens(+read('raft.sens','1'));setName(read('raft.name',read('raft.lang','fr')==='en'?'Sailor':'Marin'));saved()
    const update=()=>setFull(!!document.fullscreenElement)
    setFullscreen(!!document.fullscreenEnabled)
    document.addEventListener('fullscreenchange',update)
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&current.current&& !['dead','loading','win'].includes(String(current.current))){e.stopPropagation();back()}}
    window.addEventListener('keydown',key,true)
    return ()=>{window.removeEventListener('keydown',key,true);document.removeEventListener('fullscreenchange',update)}
  },[])
  function titleMusic(enable=music){
    const audio=menuAudio.current
    if(!audio)return
    audio.volume=.23
    if(!enable || game.current || waiting.current)audio.pause()
    else if(audio.paused)audio.play().catch(()=>{})
  }
  useEffect(()=>{
    if(panel!=='multi'||multiplayerSite)return
    let alive=true,timer:any
    const list=()=>listRooms().then((r:any)=>{if(alive){setRooms(r);setMessage(r.length?'':'No open rooms yet.')}}).catch(()=>{if(alive)setMessage('Unable to load rooms. Retrying…')}).finally(()=>{if(alive)timer=setTimeout(list,2800)})
    setMessage('Looking for open rooms…');list()
    return ()=>{alive=false;clearTimeout(timer)}
  },[panel,refresh,multiplayerSite])
  useEffect(()=>{game.current?.configure({sound,quality,sens,lang})},[sound,quality,sens,lang])
  function show(p:Dialog){
    current.current=p;setPanel(p)
    game.current?.pause(!!p)
    if(p==='pause')setMessage(game.current?.summary()||'')
  }
  function back(){
    if(current.current==='reset')show('saved')
    else if(game.current&&['guide','prefs'].includes(String(current.current)))show('pause')
    else show('')
  }
  function leave(msg=''){
    ++session.current;waiting.current=false
    game.current?.dispose()
    game.current=null; setPlaying(false);saved();setRooms([]);setMessage(msg);show(msg?'error':'');titleMusic()
  }
  async function start(kind:string,roomId?:string){
    if(waiting.current)return
    const multiplayer=kind==='host'||kind==='join'
    const user=name.trim().replace(/[^a-zA-ZÀ-ž0-9 _'.-]/g,'').slice(0,16)||t('Sailor')
    setName(user);remember('raft.name',user)
    const job=++session.current
    waiting.current=true
    titleMusic(false);setMode(kind);setMessage('Preparing the raft…');show('loading')
    const AC=window.AudioContext||(window as any).webkitAudioContext
    const ac=AC?new AC():null;ac?.resume().catch(()=>{})
    let app:any
    try{
      if(!(window as any).RaftGame){
        await new Promise<void>((resolve,reject)=>{
          const script=document.createElement('script')
          script.src='./raft.js?v=4'
          script.onload=()=>resolve()
          script.onerror=()=>reject(Error('The game could not download. Check your connection and try again.'))
          document.head.appendChild(script)
        })
      }
      const module=(window as any).RaftGame
      if(job!==session.current){ac?.close();return}
      app=await module.play({container:screen.current,ac,multiplayer,roomId,name:user,saved:kind==='load'?save:null,
        save:(s:any)=>remember(saveKey,JSON.stringify(s)),settings:{sound,quality,sens,lang},
        onLoad:(text:string)=>{if(job===session.current)setMessage(text)},onClose:(text:string)=>{if(job===session.current)leave(text)},
        menu:(p:string)=>{if(job===session.current)show(p)}})
      if(job!==session.current){app.dispose();return}
      game.current=app;waiting.current=false;setPlaying(true);setBackend(app.backend);show('');app.begin()
    } catch(e:any){
      console.error(e);app?.dispose();ac?.close().catch(()=>{})
      if(job===session.current)leave(e?.message||'Unable to load the game. Please try again.')
    }
  }
  const disabled=!name.trim()
  return <main onPointerDown={()=>{if(!playing&&!waiting.current)titleMusic()}}>
    <audio ref={menuAudio} loop preload="none" src="./media/music.m4a"/>
    <div id="screen" ref={screen} hidden={!playing}/>
    {!playing&&<div className="cover">
      <h1 className="sr">Raft Survival</h1>
      <nav aria-label={t('Main menu')} hidden={!!panel}>
        <button className="mainbutton gold" onClick={()=>save?show('saved'):start('new')}><UserRound strokeWidth={2.6}/>{t("Solo game")}</button>
        <button className="mainbutton" onClick={()=>show('multi')}><UsersRound strokeWidth={2.6}/>{t("Multiplayer")}</button>
        <button className="mainbutton" onClick={()=>show('guide')}><BookOpen strokeWidth={2.5}/>{t("How to play")}</button>
      </nav>
      <aside className="utility" hidden={!!panel}>
        <button className="circle language" aria-label="Français / English" onClick={()=>language(lang==='fr'?'en':'fr')}>{lang==='fr'?'EN':'FR'}</button>
        <button aria-label={t(music?'Mute music':'Play music')} className="circle" onClick={()=>{remember('raft.music',music?'off':'on');setMusic(!music);titleMusic(!music)}}>{music?<Volume2/>:<VolumeX/>}</button>
        <button aria-label={t('Settings')} className="circle" onClick={()=>show('prefs')}><Settings/></button>
        {fullscreen&&<button className="circle" aria-label={t('Fullscreen')} onClick={()=>full?document.exitFullscreen():document.documentElement.requestFullscreen().catch(()=>{})}>{full?<Minimize/>:<Maximize/>}</button>}
      </aside>
    </div>}
    {!!panel&&<div className="shade" onClick={e=>{if(e.target===e.currentTarget&&!['loading','dead','win'].includes(String(panel)))back()}}>
      <section role="dialog" aria-modal="true" aria-label={t(titles[panel])} className={'modal '+panel}>
      <header><h2>{t(titles[panel])}</h2>{!['dead','win'].includes(String(panel))&&<button aria-label={t('Close')} className="bare" onClick={()=>panel==='loading'?leave():back()}><X/></button>}</header>
      {panel==='loading'&&<><div className="loader"/><p>{t(message)}</p></>}
      {panel==='multi'&&multiplayerSite&&<>
        <p>{t('To play with up to four players, open the hosted game and choose Multiplayer to create or join a room.')}</p>
        <a className="action gold multiplayer-link" href={multiplayerSite}><UsersRound/>{t('Open on ChatGPT Sites')}</a>
      </>}
      {panel==='multi'&&!multiplayerSite&&<>
        <label className="field">{t("Player name")}<input value={name} autoComplete="off" maxLength={16} onChange={e=>setName(e.target.value)} placeholder={t('Enter a name')} onFocus={e=>e.target.select()}/></label>
        <button className="action gold" disabled={disabled} onClick={()=>start('host')}><UsersRound/>{t("Open a room")}</button>
        <div className="field"><h3>{t("Open rooms")}</h3><button className="bare" aria-label={t('Refresh rooms')} onClick={()=>setRefresh(refresh+1)}><RefreshCw size={19}/></button></div>
        {rooms.map(r=><div className="room" key={r.id}><strong>{r.name}</strong><span>{r.count}/4</span><button disabled={disabled} onClick={()=>start('join',r.id)}>{t("Join")}</button></div>)}
        {message&&<p>{t(message)}</p>}<p className="note">{t("Up to four players share one raft. Keep the host’s game open. A direct WebRTC connection can reveal your IP address to other players.")}</p></>}
      {panel==='saved'&&save&&<>
        <p>{t('Day '+(Math.floor(save.time/420+.46)+1)+' · '+save.tiles.length+' deck sections · '+save.parts.length+'/3 radio parts')}</p>
        <button className="action gold" onClick={()=>start('load')}><Play/>{t("Continue")}</button><button className="action" onClick={()=>show('reset')}>{t("New game")}</button>
      </>}
      {panel==='reset'&&<><p>{t("Starting a new game replaces the solo game saved on this device.")}</p><button className="action gold" onClick={()=>start('new')}>{t("Start new game")}</button><button className="action" onClick={back}>{t("Cancel")}</button></>}
      {panel==='guide'&&<div className="guidebody">
        <p><Navigation/>{t("Find one radio part on each of the three islands. Build a radio on the raft and send a rescue signal.")}</p>
        <p><MousePointer2/>{t("Move with WASD or the left thumbstick. Drag to look around. Click or tap to use the selected tool. Press Space to jump.")}</p>
        <p><Anchor/>{t("Aim at a barrel or floating supplies and cast the hook. It reels in automatically. Choose the rod to catch fish.")}</p>
        <p><Hammer/>{t("Select the hammer to build. Aim at a highlighted spot and tap to place the item. Use a sail to reach islands.")}</p>
        <p><Hand/>{t("Look at objects and press E or tap the prompt to use them. Cook fish on the fire, collect water and search island chests.")}</p>
        <p><LifeBuoy/>{t("Use the spear when the shark bites the raft. Swim to the edge to climb aboard. Check your supplies with I, build with B and pause with Esc.")}</p>
      </div>}
      {panel==='prefs'&&<>
        <label className="field">{t('Language')}<select value={lang} onChange={e=>language(e.target.value)}><option value="fr">Français</option><option value="en">English</option></select></label>
        <label className="field">{t("Graphics")}<select value={quality} onChange={e=>{remember('raft.quality',e.target.value);setQuality(e.target.value)}}>{['Auto','High','Balanced','Performance'].map(v=><option key={v} value={v}>{t(v)}</option>)}</select></label>
        <label className="field">{t("Look sensitivity")}<input type="range" min=".3" max="2.2" step=".1" value={sens} onChange={e=>{remember('raft.sens',e.target.value);setSens(+e.target.value)}}/></label>
        <label className="field">{t("Game sounds")}<input type="checkbox" checked={sound} onChange={()=>{remember('raft.fx',sound?'off':'on');setSound(!sound)}}/></label>
        <label className="field">{t("Menu music")}<input type="checkbox" checked={music} onChange={()=>{remember('raft.music',music?'off':'on');setMusic(!music);titleMusic(!music)}}/></label>
        {playing&&<p className="note">{t(backend)} · {t('Resolution changes now. Shadow and antialiasing settings apply when you reload the game.')}</p>}
        <button className="action gold" onClick={back}>{t("Done")}</button></>}
      {panel==='pause'&&<>
        <p>{mode==="host"||mode==="join"?message:t(message)}</p><button className="action gold" onClick={back}><Play/>{t("Resume")}</button>
        <div className="twin"><button className="action" onClick={()=>show('guide')}><BookOpen/>{t("How to play")}</button><button className="action" onClick={()=>show('prefs')}><Settings/>{t("Settings")}</button></div>
        <button className="action" onClick={()=>leave()}><House/>{t(mode==='host'?'Close room':mode==='join'?'Leave room':'Save and quit')}</button>
      </>}
      {panel==='dead'&&<><p>{t("You can return to the raft with reduced supplies.")}</p><button className="action gold" onClick={()=>{game.current?.revive();back()}}>{t("Return to raft")}</button><button className="action" onClick={()=>leave()}>{t("Main menu")}</button></>}
      {panel==='win'&&<><p>{t("Your crew recovered all three parts and sent a rescue signal. You can keep exploring with your raft.")}</p><button className="action gold" onClick={back}>{t("Keep playing")}</button><button className="action" onClick={()=>leave()}>{t("Main menu")}</button></>}
      {panel==='error'&&<><p>{t(message)}</p><button className="action gold" onClick={back}>{t("Main menu")}</button></>}
      </section>
    </div>}
    <div hidden id="hud-icons">{[Pause,Sun,Heart,Droplet,Fish,PackageOpen,Hammer,Hand,ArrowBigUp,Check,Crosshair,MoveUp,Waves,Undo2,X,UsersRound,Settings,LifeBuoy,RotateCcw].map((Icon,i)=><Icon key={i}/>)}</div>
  </main>
}
