import * as T from 'three/webgpu';

async function data(name) {
  const res = await fetch('./media/' + name + '.json');
  if (!res.ok) throw new Error(`Unable to load ${name} (${res.status})`);
  return res.json();
}

// Keep each atlas and indexed geometry resident once, even when a section
// of deck or a piece of flotsam is instanced at many different positions.
export async function loadArt() {
  const geometry = new Map(), materials = new Map();
  const loader = new T.TextureLoader();
  const [models, groups] = await Promise.all([data('meshes'), data('prefabs')]);

  function dispose() {
    for (const {geo} of geometry.values()) geo.dispose();
    for (const mat of materials.values()) {
      mat.map.dispose();
      mat.dispose();
    }
    geometry.clear();
    materials.clear();
  }

  const paths = new Set(Object.values(models).map(m => m.texture));
  const results = await Promise.allSettled([...paths].map(async url => {
    // Mesh texture names in the original export start with a slash.
    const map = await loader.loadAsync(url.replace(/^\//, ''));
    map.name = url;
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new T.MeshLambertMaterial({map, side:T.DoubleSide});
    materials.set(url, material);
  }));
  if (results.some(r => r.status === 'rejected')) {
    dispose();
    throw new Error('Unable to load the game textures. Please retry.');
  }

  for (const [id,m] of Object.entries(models)) {
    const geo = new T.BufferGeometry();
    geo.name = m.name;
    geo.setAttribute('position', new T.Float32BufferAttribute(m.position,3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(m.normal,3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(m.uv,2));
    geo.setIndex(m.index);
    geo.computeBoundingSphere();
    geometry.set(Number(id), {geo,mat:materials.get(m.texture)});
  }

  function mesh(id) {
    const asset = geometry.get(Number(id));
    if (!asset) throw new Error(`Missing model ${id}`);
    const item = new T.Mesh(asset.geo, asset.mat);
    item.name = asset.geo.name;
    item.castShadow = item.receiveShadow = true;
    return item;
  }

  function prefab(name) {
    const parts = groups[name];
    if (!Array.isArray(parts)) throw new Error(`Missing prefab ${name}`);
    const group = new T.Group(), transform = new T.Matrix4();
    group.name = name;
    for (const {id,matrix} of parts) {
      const part = mesh(id);
      part.applyMatrix4(transform.fromArray(matrix));
      group.add(part);
    }
    return group;
  }

  return {mesh,prefab,dispose};
}

const loopNames = new Set(['water','campfire_01']);
// Overlap the last fraction of a second with the intro of the same recording.
// The players then loop from the end back to the end of that intro.
function smoothLoop(buffer) {
  const frames = Math.min(Math.floor(.25 * buffer.sampleRate), Math.floor(buffer.length / 4));
  for (let ch=0; ch<buffer.numberOfChannels; ++ch) {
    const pcm = buffer.getChannelData(ch);
    for (let i=0; i<frames; ++i) {
      const j = pcm.length - frames + i;
      const x = Math.PI * .5 * i / frames;
      pcm[j] = pcm[j] * Math.cos(x) + pcm[i] * Math.sin(x);
    }
  }
  return frames / buffer.sampleRate;
}

export function audio(ac, enabled) {
  if (!ac || ac.state === 'closed') {
    const noop = () => {};
    return {toggle:noop,play:noop,update:noop,dispose:noop};
  }
  const master = ac.createGain();
  master.gain.value = 0;
  master.connect(ac.destination);
  const clips = new Map(), pending = new Map(), failed = new Map();
  const active = new Set(), loops = new Map(), cancel = new AbortController();
  let muted = true, disposed = false, primed = false;
  let lastTime = -1, step = 0, wave = 0, creak = 0, fire = false;

  function clip(name) {
    if (clips.has(name)) return Promise.resolve(clips.get(name));
    if (pending.has(name)) return pending.get(name);
    if (disposed || performance.now() < failed.get(name)) return Promise.resolve(null);
    const task = fetch('./media/sfx/' + encodeURIComponent(name) + '.mp3', {signal:cancel.signal})
      .then(response => {
        if (!response.ok) throw new Error('Audio unavailable');
        return response.arrayBuffer();
      })
      .then(bytes => ac.decodeAudioData(bytes))
      .then(buffer => {
        if (disposed) return null;
        const value = {buffer, start:loopNames.has(name) ? smoothLoop(buffer) : 0};
        clips.set(name,value);
        return value;
      })
      .catch(() => {
        // A failed effect must not interrupt an active game.
        failed.set(name, performance.now() + 15000);
        return null;
      })
      .finally(() => pending.delete(name));
    pending.set(name,task);
    return task;
  }

  function prime() {
    if (primed) return;
    primed = true;
    const queue = ['water','hook_throw','footstep_raft_01','hook_splash_01','hook_out',
      'footstep_raft_02','footstep_raft_03','footstep_water_01','footstep_water_02',
      'waves_01','raft_creak_01','campfire_01','fish_splash_01','attack_shark_hit_raft_03',
      'attack_hit_shark_01','shar_attack_user','waves_03','waves_07','waves_10','waves_14',
      'raft_creak_03','raft_creak_04','raft_creak_06','footstep_water_04'];
    async function worker() {
      while (!disposed && queue.length) await clip(queue.shift());
    }
    for (let i=0; i<3; ++i) worker();
  }

  function start(item, volume, rate, looping) {
    if (disposed || muted || !item || ac.state !== 'running') return;
    const node = ac.createBufferSource(), gain = ac.createGain();
    node.buffer = item.buffer;
    node.playbackRate.value = rate;
    node.loop = looping;
    if (looping) node.loopStart = item.start;
    gain.gain.value = volume;
    node.connect(gain);
    gain.connect(master);
    active.add(node);
    node.onended = () => {
      active.delete(node);
      node.disconnect();
      gain.disconnect();
    };
    node.start();
    return gain;
  }

  function play(name, volume=1, rate=1) {
    if (disposed || muted || ac.state !== 'running' || active.size >= 16 || !name) return;
    const level = Math.min(1,Math.max(0,volume));
    if (clips.has(name)) {
      start(clips.get(name),level,rate,false);
    } else {
      const at = performance.now();
      clip(name).then(item => {
        if (performance.now()-at < 380) start(item,level,rate,false);
      });
    }
  }

  // iOS can suspend or interrupt a context after a tab switch. Resume only
  // from user gestures, without suspending the caller's shared music context.
  function unlock() {
    if (!muted && !disposed && ac.state !== 'running' && ac.state !== 'closed') {
      ac.resume().catch(()=>{});
    }
  }
  const gestures = ['pointerdown','touchend','keydown'];
  if (typeof document !== 'undefined') {
    for (const event of gestures) document.addEventListener(event,unlock,{passive:true,capture:true});
  }
  function toggle(value) {
    if (disposed) return;
    muted = !value;
    master.gain.setTargetAtTime(muted ? 0 : .84, ac.currentTime,.025);
    if (!muted) {
      unlock();
      prime();
    }
  }

  function ambient(name, level) {
    if (loops.has(name)) return;
    const item = clips.get(name);
    if (!item) {
      if (failed.has(name) && performance.now()>=failed.get(name)) clip(name);
      return;
    }
    const gain = start(item,0,1,true);
    if (gain) {
      gain.gain.setTargetAtTime(level, ac.currentTime,.32);
      loops.set(name,gain);
    }
  }
  const samples = {
    raft:['footstep_raft_01','footstep_raft_02','footstep_raft_03'],
    water:['footstep_water_01','footstep_water_02','footstep_water_04'],
    waves:['waves_01','waves_03','waves_07','waves_10','waves_14'],
    creak:['raft_creak_01','raft_creak_03','raft_creak_04','raft_creak_06']
  };
  const random = arr => arr[Math.floor(Math.random()*arr.length)];
  function update(time, onDeck, moving, nearFire) {
    if (disposed || muted || ac.state !== 'running') return;
    if (lastTime < 0 || time < lastTime) {
      step = time;
      wave = time + 1.8;
      creak = time + 5;
    }
    lastTime = time;
    ambient('water',.145);
    if (nearFire) ambient('campfire_01',.92);
    if (fire !== !!nearFire) {
      fire = !!nearFire;
      loops.get('campfire_01')?.gain.setTargetAtTime(fire ? .92 : 0,ac.currentTime,.3);
    }
    if (moving && time >= step) {
      play(random(onDeck ? samples.raft : samples.water),onDeck ? .47 : .34,.94+Math.random()*.12);
      step = time + (onDeck ? .39 : .63);
    }
    if (time >= wave) {
      play(random(samples.waves),.19+Math.random()*.10,.94+Math.random()*.1);
      wave = time + 4.7 + Math.random()*4;
    }
    if (time >= creak && onDeck) {
      play(random(samples.creak),.23+Math.random()*.11,.93+Math.random()*.12);
      creak = time + 8 + Math.random()*12;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancel.abort();
    if (typeof document !== 'undefined') {
      for (const event of gestures) document.removeEventListener(event,unlock,true);
    }
    for (const source of active) source.stop();
    master.disconnect();
    loops.clear();
    active.clear();
    clips.clear();
  }
  toggle(enabled);
  return {toggle,play,update,dispose};
}
