import * as T from 'three/webgpu';
import {
  cameraPosition, positionGeometry, positionWorld, varying, float, vec2, vec3, uniform, texture,
  atan, abs, dot, normalize, length, reflect, sin, cos, smoothstep, mix, max, pow, clamp
} from 'three/tsl';

// Amplitude, horizontal wave vector and angular velocity. The same components are
// evaluated on the CPU for the hook, swimmers and every piece of floating debris.
const waves = [
  [.075,  .47,  .59, 2.20],
  [.046, -.86,  .51, 2.72],
  [.030,  .58, 1.72, 3.61],
  [.019, -2.40, 1.85, 4.97],
  [.010, 3.48,  2.62, 6.15]
];
const saturate = a => Math.min(1, Math.max(0, a));
const ease = (lo, hi, t) => {
  const w = saturate((t-lo)/(hi-lo));
  return w*w*(3-2*w);
};

export function wave(x, z, time) {
  let y = 0;
  for (const [amp, kx, kz, speed] of waves) y += amp*Math.sin(kx*x+kz*z-time*speed);
  return y;
}

const rgb = n => new T.Color(n);

export function daylight(day) {
  const angle = (day - .25)*Math.PI*2;
  const altitude = Math.sin(angle);
  const hour = Math.cos(angle);
  const strength = ease(-.13,.50,altitude);
  const dusk = ease(-.19,.055,altitude)*(1-ease(.055,.53,altitude));
  const sun = new T.Vector3(-.50-.88*hour, .62*altitude,-.72).normalize();
  const moon = new T.Vector3(.44+.93*hour,-.59*altitude,-.82).normalize();
  const horizon = rgb(0x294e79).lerp(rgb(0xa6e9fc),strength).lerp(rgb(0xffc493),dusk);
  return { sun, moon, strength, horizon, dusk };
}

// One repeatable 256 KiB, mipmapped data texture. XY contains a micro-facet
// slope field, B contains low frequency density and A the distant stars.
// Using a periodic lattice prevents seams or temporal noise in the reflections.
function weatherMap() {
  const n = 256;
  const cells = n*n, mask = n-1;
  const field = new Float32Array(cells);
  const bytes = new Uint8Array(cells*4);
  let seed = 1859068;
  const rand = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed>>>0)/4294967296;
  };
  let weight = .53;
  for(let scale=4; scale<=128; scale*=2, weight*=.59) {
    const noise = Float32Array.from({length: scale*scale}, () => rand()-.5);
    for(let y=0;y<n;y++) {
      const sy = y*scale/n, iy = Math.floor(sy);
      const j = iy*scale, k = ((iy+1)%scale)*scale;
      const b = ease(0,1,sy-iy);
      for(let x=0;x<n;x++) {
        const sx = x*scale/n, ix = Math.floor(sx), q = (ix+1)%scale;
        const a = ease(0,1,sx-ix);
        const u = noise[j+ix]*(1-a)+noise[j+q]*a;
        const v = noise[k+ix]*(1-a)+noise[k+q]*a;
        field[y*n+x] += (u*(1-b)+v*b)*weight;
      }
    }
  }
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const index = y*n+x, i = index*4;
    const dx = field[y*n+((x+1)&mask)]-field[y*n+((x-1)&mask)];
    const dz = field[((y+1)&mask)*n+x]-field[((y-1)&mask)*n+x];
    bytes[i] = saturate(.5+dx*6.8)*255;
    bytes[i+1] = saturate(.5+dz*6.8)*255;
    bytes[i+2] = saturate(field[index]+.5)*255;
    bytes[i+3] = rand()<.0023 ? 79+rand()*176 : 0;
  }
  const map = new T.DataTexture(bytes,n,n,T.RGBAFormat);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Non-uniform grid centred on the camera. Most vertices are within the first
// fifteen metres. The final rings merge into the sky well before the far plane.
function seaGrid() {
  const size = 184;
  const g = new T.PlaneGeometry(2,2,size,size).rotateX(-Math.PI/2);
  const p = g.getAttribute('position');
  const spread = x => x*(13+x*x*(15+265*x*x*x*x*x*x));
  for(let i=0;i<p.count;i++) p.setXYZ(i,spread(p.getX(i)),0,spread(p.getZ(i)));
  return g;
}

function makeSky(u) {
  const {clock, map, day, dusk, horizon, sun, moon, upper, low, cloudBase, cloudTop} = u;
  const ray = normalize(positionWorld.sub(cameraPosition));
  const h = max(ray.y,0);
  const solar = clamp(dot(ray,sun),0,1);
  const lunar = clamp(dot(ray,moon),0,1);
  const viewSun = smoothstep(-.085,.035,sun.y);
  const viewMoon = smoothstep(-.055,.11,moon.y);
  const gradient = mix(low,upper,pow(h,.66));
  let sky = mix(horizon,gradient,smoothstep(-.015,.235,h));
  const stars = texture(map,ray.xz.mul(2.55).div(h.add(1))).a;
  const starVisibility = smoothstep(.04,.34,h).mul(day.oneMinus()).mul(dusk.oneMinus());
  sky = sky.add(stars.mul(starVisibility).mul(vec3(1.05,1.21,1.65)));

  // A low cumulus deck and a higher, thinner layer moving across the wind.
  const cloudUv = ray.xz.div(h.add(.142)).mul(.194).add(clock.mul(vec2(.0019,-.00106))).add(vec2(.28,-.069));
  const lowCloud = texture(map,cloudUv).b;
  const midCloud = texture(map,cloudUv.mul(2.93).add(clock.mul(vec2(-.0018,.0013)))).b;
  const wisps = texture(map,cloudUv.mul(vec2(4.31,9.64))).b;
  const mass = lowCloud.mul(.62).add(midCloud.mul(.27)).add(wisps.mul(.11));
  const coverage = smoothstep(.525,.591,mass).mul(smoothstep(.010,.091,h))
    .mul(mix(1,.36,smoothstep(.43,.90,h)));
  const lightSample = texture(map,cloudUv.add(sun.xz.mul(.019))).b;
  const bright = clamp(lowCloud.sub(lightSample).mul(4.0).add(.45).add(h.mul(.36)),0,1);
  const rim = smoothstep(.53,.576,mass).mul(smoothstep(.58,.641,mass).oneMinus());
  const clouds = mix(cloudBase,cloudTop,bright).add(cloudTop.mul(rim).mul(.18));
  sky = mix(sky,cloudTop,smoothstep(.54,.85,wisps).mul(.16).mul(smoothstep(.02,.42,h)));
  sky = mix(sky,clouds,coverage.mul(.94));

  // Broad aureole, narrow bloom and a sharp disk, all attenuated by clouds.
  const sunTint = mix(vec3(1,1,.86),vec3(1,.43,.135),dusk);
  const halo = pow(solar,7).mul(.22).add(pow(solar,75).mul(.43)).add(pow(solar,560).mul(1.3));
  const disk = smoothstep(.99934,.99954,solar).mul(3.5);
  const obscured = float(1).sub(coverage.mul(.70));
  sky = sky.add(sunTint.mul(halo.add(disk)).mul(viewSun).mul(obscured));
  const moonGlow = pow(lunar,50).mul(.074).add(pow(lunar,390).mul(.19))
    .add(smoothstep(.99936,.99956,lunar).mul(1.15));
  sky = sky.add(vec3(.60,.83,1).mul(moonGlow).mul(viewMoon).mul(obscured));
  const mat = new T.MeshBasicNodeMaterial({ side:T.BackSide, depthWrite:false, toneMapped:false, fog:false });
  mat.colorNode = mix(u.deep,sky,smoothstep(-.028,.0,ray.y));
  const mesh = new T.Mesh(new T.SphereGeometry(452,36,22),mat);
  mesh.name = 'Sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return mesh;
}

function makeOcean(u) {
  const {clock, map, dusk, sun, moon, center, shoal, deep, scattering,
    horizon, upper, low, cloudBase, froth} = u;
  const p = positionGeometry.xz.add(center);
  let y = float(0), slope = vec2(0);
  for(const [amp,kx,kz,speed] of waves) {
    const axis = vec2(kx,kz);
    const theta = dot(p,axis).sub(clock.mul(speed));
    y = y.add(sin(theta).mul(amp));
    slope = slope.add(axis.mul(cos(theta).mul(amp)));
  }

  const mat = new T.MeshBasicNodeMaterial({
    fog:false, toneMapped:false, transparent:true, depthWrite:true
  });
  mat.positionNode = vec3(p.x,y,p.y);
  // Evaluate the same shoreline harmonics as islands.js on the vertex grid.
  const local=p.sub(u.island.xy);
  const a=atan(local.y,local.x.add(.00001));
  const radius=float(10).add(sin(a.mul(3).add(u.island.z.mul(1.7))).mul(.85))
    .add(cos(a.mul(5).sub(u.island.z)).mul(.45))
    .add(sin(a.mul(8).add(.3)).mul(.27)).add(cos(a.mul(13)).mul(.16));
  const coast=varying(length(local).sub(radius));
  const geometrySlope = varying(slope);
  const xy = positionWorld.xz;
  const eyeVector = cameraPosition.sub(positionWorld);
  const dist = length(eyeVector);
  const eye = normalize(eyeVector);
  const far = smoothstep(10,58,dist);
  const deepness = smoothstep(1,22,dist);
  const uvA = xy.mul(vec2(.049,.086)).add(vec2(.013,-.024).mul(clock));
  const uvB = vec2(xy.x.add(xy.y.mul(.71)),xy.y.sub(xy.x.mul(.71))).mul(.183)
    .add(vec2(-.025,-.041).mul(clock));
  const ripple = texture(map,uvA);
  const fine = texture(map,uvB.add(ripple.rg.mul(.011)));
  const textureSlope = ripple.rg.sub(.5).mul(.37).add(fine.rg.sub(.5).mul(.278));
  const gradient = geometrySlope.mul(mix(1,.18,far)).add(textureSlope.mul(mix(1,.38,far)));
  const n = normalize(vec3(gradient.x.negate(),1,gradient.y.negate()));
  const ray = reflect(eye.negate(),n);
  const grazing = pow(clamp(dot(eye,n),0,1).oneMinus(),3.65);
  const crest = smoothstep(-.145,.158,positionWorld.y);
  const scatter = clamp(crest.mul(.64).add(gradient.y.mul(1.38)).add(ripple.b.mul(.31)),0,1);

  // Blue absorption at distance with backlit green crests in the foreground.
  let water = mix(shoal,deep,deepness);
  water = water.mul(mix(.42,1.13,scatter));
  water = mix(water,scattering,pow(scatter,3).mul(mix(.55,.14,deepness)));

  // Reflect a softened version of the sky. The high frequency normal field
  // breaks the bright path up into moving pinpoints on individual wavelets.
  const reflectionY = clamp(ray.y,0,1);
  const skyColor = mix(low,upper,pow(reflectionY,.57));
  const reflectedClouds = texture(map,ray.xz.mul(.194).div(reflectionY.add(.142))
    .add(clock.mul(vec2(.0019,-.00106))).add(vec2(.28,-.069))).b;
  const reflected = mix(skyColor,cloudBase,smoothstep(.495,.75,reflectedClouds).mul(.75));
  water = mix(water,reflected,grazing.mul(.54).add(.014));
  const sunDot = clamp(dot(ray,sun),0,1);
  const moonDot = clamp(dot(ray,moon),0,1);
  const sunTint = mix(vec3(1,.99,.84),vec3(1,.40,.105),dusk);
  const glitter = pow(sunDot,62).mul(.21).add(pow(sunDot,450).mul(.91))
    .add(pow(sunDot,1800).mul(3.15));
  const moonlight = pow(moonDot,89).mul(.096).add(pow(moonDot,860).mul(.94));
  water = water.add(glitter.mul(sunTint).mul(smoothstep(-.065,.095,sun.y)));
  water = water.add(moonlight.mul(vec3(.47,.75,1)).mul(smoothstep(-.03,.14,moon.y)));

  const density = ripple.b.mul(.48).add(fine.b.mul(.52));
  const crestBand = positionWorld.y.add(density.sub(.5).mul(.28));
  const line = smoothstep(.044,.116,crestBand).mul(smoothstep(.135,.185,crestBand).oneMinus());
  const fleck = smoothstep(.545,.72,density.add(fine.g.sub(.5).mul(.57)).add(ripple.r.sub(.5).mul(.24)));
  // Shallow reef colour, moving caustics and a broken swash line.
  const shallow=smoothstep(.2,8,coast).oneMinus();
  const caustic=smoothstep(.008,.065,abs(fine.b.sub(ripple.b))).oneMinus();
  const lagoon=scattering.mul(float(.74).add(caustic.mul(.35)).add(crest.mul(.17)));
  water=mix(water,lagoon,shallow.mul(grazing.oneMinus()).mul(.74));
  const wash=coast.add(positionWorld.y.mul(2.6)).add(density.sub(.5).mul(1.8));
  const breaker=smoothstep(.08,.56,abs(wash.sub(.36))).oneMinus()
    .mul(smoothstep(.27,.63,density.add(fine.r.mul(.16))));
  const surge=sin(wash.mul(3.6).add(clock.mul(2.25))).mul(.5).add(.5);
  const surf=smoothstep(.87,1,surge).mul(fleck).mul(smoothstep(.3,3.2,coast).oneMinus());
  // Filter the deck occupancy map to anchor each raft shape in the water.
  const hull=texture(u.deck,xy.div(27).add(.5)).r;
  const contact=hull.mul(hull.oneMinus()).mul(4);
  water=water.mul(float(1).sub(hull.mul(.56)));
  const eddy=contact.mul(fleck).mul(mix(.38,1.15,u.sailing));
  const foam = clamp(line.mul(fleck).mul(far.oneMinus()).add(breaker).add(surf).add(eddy),0,1);
  water = mix(water,froth,foam.mul(.80));
  water = mix(water,horizon,smoothstep(54,206,dist).mul(.97));
  mat.colorNode = water;
  mat.opacityNode = clamp(mix(.72,1,deepness).add(grazing.mul(.24)).add(foam),0,1);
  const mesh = new T.Mesh(seaGrid(),mat);
  mesh.name = 'Ocean';
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  return mesh;
}

const palette = {
  upper:[0x06122e, 0x0e69cc, 0x594c94],
  low:[0x264576, 0x47c9fa, 0xfc9178],
  cloudBase:[0x122b50, 0x91c8ec, 0xa56480],
  cloudTop:[0x4c688c, 0xfffef4, 0xffdcaa],
  shoal:[0x03283b, 0x009ba9, 0x217284],
  deep:[0x031329, 0x003675, 0x243f70],
  scattering:[0x0c4557, 0x4bf1ce, 0x6cabb5],
  froth:[0x4a8297, 0xc4faf9, 0xffdaad]
};
const tones = Object.entries(palette).map(([name,colors]) => [name,...colors.map(rgb)]);

export function createSea(scene) {
  const deck=new T.DataTexture(new Uint8Array(225),15,15,T.RedFormat);
  deck.minFilter=deck.magFilter=T.LinearFilter;
  deck.needsUpdate=true;
  const occupancy=new Uint8Array(225);
  const u = {
    deck, island:uniform(new T.Vector3(0,-51,0)), sailing:uniform(0),
    clock:uniform(0), center:uniform(new T.Vector2()), map:weatherMap(),
    sun:uniform(new T.Vector3()), moon:uniform(new T.Vector3()),
    horizon:uniform(new T.Color()), day:uniform(1), dusk:uniform(0)
  };
  for(const [name] of tones) u[name] = uniform(new T.Color());
  const sky = makeSky(u);
  const ocean = makeOcean(u);
  scene.add(sky,ocean);

  function update(time, day, camX = 0, camZ = 0, world, islandX) {
    if(world){
      u.island.value.set(islandX,-world.dist,world.island);
      u.sailing.value=world.sailing?1:0;
      occupancy.fill(0);
      for(const tile of world.tiles)if(tile.hp)occupancy[(tile.z+7)*15+tile.x+7]=255;
      for(let i=0;i<225;i++)if(occupancy[i]!==deck.image.data[i]){
        deck.image.data.set(occupancy);
        deck.needsUpdate=true;break;
      }
      // Upload the map only when the footprint changes.
    }
    const light = daylight(day);
    u.clock.value = time;
    u.center.value.set(camX, camZ);
    sky.position.set(camX,0,camZ);
    u.day.value = light.strength;
    u.dusk.value = light.dusk;
    u.sun.value.copy(light.sun);
    u.moon.value.copy(light.moon);
    u.horizon.value.copy(light.horizon);
    for(const [name,nightColor,noonColor,duskColor] of tones) {
      u[name].value.copy(nightColor).lerp(noonColor,light.strength).lerp(duskColor,light.dusk);
    }
  }

  function dispose() {
    for (const mesh of [sky,ocean]) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    u.map.dispose();deck.dispose();
  }
  update(0,.5);
  return {update, dispose};
}
