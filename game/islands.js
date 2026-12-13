import * as T from 'three/webgpu';

// Local coordinates with the beach facing +Z. The same coastline is used by
// swimmers, the sand mesh and the deterministic placement of plants and loot.
const PI = Math.PI, TAU = 2 * PI;
const { sin, cos, hypot, max, min, floor } = Math;
const clamp = x => max(0, min(1, x));
function fade(x) { x = clamp(x); return x * x * (3 - 2 * x); }
function radius(type, a) {
  return 10 + .85*sin(3*a + type*1.7) + .45*cos(5*a - type) + .27*sin(8*a + .3) + .16*cos(13*a);
}
function profile(type, x, z) {
  const r = hypot(x,z);
  const d = radius(type, Math.atan2(z,x)) - r;
  if (d < 0) return .45*d;
  const ridge = max(0, 1 - hypot(x*.13, (z+3)*.19));
  const coast = .19*min(d,3) + .048*max(0,d-3);
  const variation = .055*sin(x*1.85+z*.55) + .072*cos(z*1.62-x*.68) + .096*cos(x*.92+z*1.1);
  return coast + fade(d*.45) * (variation + [1.15,.9,1.8][type]*fade(ridge));
}

const sites = [
  [[-3.7,6.2],[5.9,3.7],[-6.4,-2.4],[-.2,-7.5],[5.9,-.8]],
  [[-1.1,6.3],[-5.2,1.8],[6.3,-1.7],[-6.2,-4.5],[4.4,4.1]],
  [[.7,6.4],[-5.3,3.7],[5.6,1.7],[-6.4,-4.65],[-2.95,-6.9]]
];
// Keep each chest on a level patch of ground. The blend into the natural
// terrain extends a little past the footprint to prevent floating corners.
const pads=sites.map((list,type)=>list.map(([x,z])=>[x,z,profile(type,x,z)]));
function terrain(type,x,z) {
  const h=profile(type,x,z);
  if(h<=0)return h;
  for(const [a,b,y] of pads[type]) {
    const d2=(x-a)**2+(z-b)**2;
    if(d2<2.4)return y+(h-y)*fade((d2-.5)/1.9);
  }
  return h;
}
export function lootSpots(type) {
  return sites[type].map(([x,z]) => ({x,z}));
}

// A small CPU height grid stores the highest walkable surface of the imported
// cliffs and ruins. The radio antenna, rigging and palm crowns are not floors.
const extent=12, step=10, side=extent*2*step+1;
const surfaces=[];
export function ground(type,x,z) {
  if (x*x+z*z>144) return -1;
  const h=terrain(type,x,z);
  if (h<0) return -1;
  const field=surfaces[type];
  if (!field) return h;
  const u=(x+extent)*step, v=(z+extent)*step, i=floor(u), j=floor(v);
  const p=i+side*j, fx=u-i, fz=v-j;
  const s=field[p]*(1-fx)+field[p+1]*fx;
  const n=field[p+side]*(1-fx)+field[p+side+1]*fx;
  return max(h,s*(1-fz)+n*fz);
}
function bakeSurface(geometry, field, ceiling) {
  const p=geometry.attributes.position.array, indices=geometry.index.array;
  for(let k=0;k<indices.length;k+=3) {
    const a=indices[k]*3,b=indices[k+1]*3,c=indices[k+2]*3;
    if(min(p[a+1],p[b+1],p[c+1])>ceiling)continue;
    const x=(p[a]+extent)*step,z=(p[a+2]+extent)*step;
    const bx=(p[b]-p[a])*step,bz=(p[b+2]-p[a+2])*step;
    const cx=(p[c]-p[a])*step,cz=(p[c+2]-p[a+2])*step;
    const det=bx*cz-cx*bz;
    if(Math.abs(det)<.001)continue;
    const i0=max(0,Math.ceil(x+min(0,bx,cx))), i1=min(side-1,x+max(0,bx,cx));
    const j0=max(0,Math.ceil(z+min(0,bz,cz))), j1=min(side-1,z+max(0,bz,cz));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++) {
      const u=((i-x)*cz-(j-z)*cx)/det, v=((j-z)*bx-(i-x)*bz)/det;
      if(u<-.001||v<-.001||u+v>1.001)continue;
      const y=p[a+1]*(1-u-v)+p[b+1]*u+p[c+1]*v;
      if(y<=ceiling) field[j*side+i]=max(field[j*side+i],y);
    }
  }
}

// The original iOS island models share one UV atlas. Assemble each island as
// a single indexed draw, including undergrowth and per-vertex contact shading.
export function createIsland(type,art) {
  const root=new T.Group();
  root.name=['Shipwreck','Temple','Radio tower'][type];
  const field=surfaces[type]=new Float32Array(side*side);
  const pos=[], tex=[], colors=[], faces=[], shadows=[], trees=[];
  const base=art.mesh(126);
  const prototypes=new Map([[126,base.geometry]]);
  let seed=547+type*3791;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const vertex=(x,y,z,u,v,r,g,b)=>{
    const n=pos.length/3;
    pos.push(x,y,z);tex.push(u,v);colors.push(r,g,b);
    return n;
  };
  const shadow=(x,z,s,opacity)=>shadows.push([x,z,1/(s*s),opacity]);
  function asset(id,x,y,z,yaw,scale,tint,top=0,tilt=0) {
    if(!prototypes.has(id))prototypes.set(id,art.mesh(id).geometry);
    const geom=prototypes.get(id).clone();
    geom.computeBoundingBox();
    const bb=geom.boundingBox;
    const center=bb.getCenter(new T.Vector3());
    const palm=id===126;
    if(palm && y>1.75) {
      // Seat trunks in irregular outcrops even where a cliff side is steep.
      const attr=geom.attributes.position;
      for(let i=0;i<attr.count;i++)if(attr.getY(i)<.3)attr.setY(i,attr.getY(i)-.42);
    }
    if(!palm)geom.translate(-center.x,-bb.min.y,-center.z);
    if(id===145){
      const attr=geom.attributes.position;
      for(let j=0;j<attr.count;j++)if(attr.getY(j)<.1)attr.setY(j,-.82);
    }
    geom.scale(...scale);
    if(tilt)geom.rotateZ(tilt);
    geom.rotateY(yaw);
    geom.translate(x,y,z);
    const {position:p,uv}=geom.attributes, off=pos.length/3;
    for(let i=0;i<p.count;i++) {
      const leaf=palm && uv.getX(i)>.063;
      const k=palm ? (leaf ? 1.45+.9*clamp((p.getY(i)-y)/scale[1]-1) : .65+.7*clamp((p.getY(i)-y)/2)) : .7+.4*clamp((p.getY(i)-y)*1.35);
      const color=leaf?tint:palm?[1.3,1.16,1]:tint;
      vertex(p.getX(i),p.getY(i),p.getZ(i),uv.getX(i),uv.getY(i),color[0]*k,color[1]*k,color[2]*k);
    }
    for(const idx of geom.index.array)faces.push(idx+off);
    if(top)bakeSurface(geom,field,top);
    geom.dispose();
  }

  // The island names refer to these landmarks in the supplied game package.
  if(type===0) {
    asset(152,-1.4,.03,1.4,.49,[1.24,1.22,1.24],[1.15,1.12,1.18],3.66,-.1);
    shadow(-1.4,1,3.65,.43);
  } else if(type===1) {
    asset(155,.15,.55,-.45,-1.52,[1.36,1.48,1.36],[1.25,1.22,1.12],8);
    shadow(.15,-.45,4.5,.52);
  } else {
    asset(145,-.7,1.41,-1.4,.28,[1.67,1.52,1.67],[1.26,1.23,1.22]);
    shadow(-.7,-1.4,2,.4);
  }
  // Strips of torn sailcloth tied to the wreck and tower identify those
  // two locations even when the details of the structures are still small.
  function pennant(x,y,z,s) {
    for(let i=0;i<=8;i++) {
      const f=i/8, h=y+s*(.16*sin(3.6*f)-.43*f), d=z+.18*s*sin(f*8);
      const b=.95+.16*cos(f*7);
      const p=vertex(x+2*s*f,h,d,.156,.27,2.65*b,.11,.04);
      vertex(x+2*s*f,h-(1-f)*s*.76,d+.14*sin(f*7),.18,.29,2.29*b,.04,.03);
      if(i)faces.push(p-2,p-1,p,p-1,p+1,p);
    }
  }
  if(type===0)pennant(-.967,5.81,1.46,.81);
  if(type===2)pennant(-.455,12.78,-1.91,1.4);
  const cliff=(x,z,yaw,width,height,depth) => {
    asset(138,x,-1.7,z,yaw,[width,height,depth],[.8,.93,1.04],12);
    shadow(x,z,3.3,.47);
  };
  if(type===0) {
    cliff(3.6,-5.1,-.4,1.12,1.47,.9);
    cliff(6.9,-4.7,.8,.71,.88,.74);
  } else if(type===1) {
    cliff(-2,-6.2,.8,.92,1.5,.73);
    cliff(2.7,-6.2,-.5,.89,.98,.84);
  } else {
    cliff(-5.7,-.3,.33,.78,.98,.65);
    cliff(4,-4.6,1.5,1.08,1.18,.78);
  }

  // Ground cover fans use the same green leaf sample as the palms. Variation
  // in bend, height and shading keeps the horizon and paths visually distinct.
  function plant(x,y,z,s,count,phase,canopy=false) {
    for(let i=0;i<count;i++) {
      const a=phase+i*2.4, dx=cos(a), dz=sin(a), len=s*(.6+.43*rand());
      const w=len*(.11+.11*rand()), up=len*(canopy ? .3 : .65), tip=len*(canopy?-.13+rand()*.41:.13+rand()*.94);
      const c=.88+rand(), g=1.52+rand(), b=.85+rand()*1.6;
      const p=vertex(x,y,z,.094,.77,.18*c,.22*g,.44*b);
      vertex(x+dx*len*.54-dz*w,y+up*.85,z+dz*len*.54+dx*w,.066,.89,c,g,b);
      vertex(x+dx*len*.54,y+up,z+dz*len*.54,.094,.89,c*1.36,g*1.12,b*1.8);
      vertex(x+dx*len*.54+dz*w,y+up*.85,z+dz*len*.54-dx*w,.122,.89,c,g,b);
      vertex(x+dx*len,y+tip,z+dz*len,.094,.988,c*2.25,g*1.18,b*1.8);
      faces.push(p,p+1,p+2,p,p+2,p+3,p+2,p+1,p+4,p+3,p+2,p+4);
    }
  }
  const clear=(x,z,r)=>sites[type].every(([a,b])=>(a-x)**2+(b-z)**2>r*r);
  function palm(x,z,size) {
    const y=ground(type,x,z);
    if(y<.27||!clear(x,z,1.1)||trees.some(([a,b])=>hypot(x-a,z-b)<1.35))return;
    const yaw=rand()*TAU, h=size*(.95+.29*rand()), tilt=.52*rand()-.26;
    const cx=x+cos(yaw)*(-.11*size-sin(tilt)*1.51*h),cz=z-sin(yaw)*(-.11*size-sin(tilt)*1.51*h);
    const cy=y-.23+1.505*h*cos(tilt);
    asset(126,x,y-.23,z,yaw,[size*.87,h,size*.87],[.64+.5*rand(),1.08+.44*rand(),1.36+rand()],0,tilt);
    plant(cx,cy,cz,size*.75,7,yaw,true);
    shadow(x,z,1.33,.67);
    shadow(cx+.95,cz+1.3,2.53,.45);
    trees.push([x,z]);
    for(let j=0;j<4;j++){
      const a=rand()*TAU, xx=x+.7*cos(a), zz=z+.7*sin(a);
      const y2=ground(type,xx,zz);
      if(y2>.24&&clear(xx,zz,.9))plant(xx,y2-.07,zz,.47+rand()*.72,7,a);
    }
  }
  const groves=[
    [[-6,3,3.7],[-7.1,1.5,2.7],[6.2,1,3.25],[4.1,5.4,3.2],[-4.6,-4,2.9],[-2.4,-5.8,3.2],[1.7,-4,2.1],[3.1,-5.7,2.7]],
    [[-6,4.1,3.8],[-7.2,2.4,2.5],[6,2.5,3.3],[7.2,.1,2.7],[3.7,-4.6,3.7],[-4.8,-3,3.1],[2.7,-7.3,2.2],[-2.2,-5.6,2.4]],
    [[-3.4,4.1,3.8],[-6.5,2.4,2.6],[3.2,3.1,3.2],[6.7,-1.8,2.7],[-4.7,-5.3,3.4],[3.6,-4.8,2.4],[-4.1,-.5,2.1]]
  ];
  for(const row of groves[type])palm(...row);
  for(let i=0;i<92;i++){
    const a=TAU*rand(), r=3.6+rand()*4.5, x=cos(a)*r,z=sin(a)*r, y=ground(type,x,z);
    if(y<.3 || !clear(x,z,.92) || z>3&&Math.abs(x)<2.7 || type===1&&max(Math.abs(x),Math.abs(z))<4.2)continue;
    const s=.4+.85*rand();
    plant(x,y-.1,z,s,5+floor(4*rand()),a);
    shadow(x,z,s,.45);
  }

  // Small groups of tilted beach stones break up the sand-water boundary.
  // The stones use a stone tile from the island atlas. The same geometry,
  // tinted and partly covered by curling fronds, fills the top of the crags.
  function stone(x,y,z,r,h,moss) {
    const start=pos.length/3, phase=rand()*TAU;
    const tint=moss?[.55,1.06,.64]:[.98,1.03,1.05];
    for(let j=0;j<2;j++)for(let i=0;i<6;i++) {
      const a=phase+i*PI/3, dx=cos(a), dz=sin(a);
      const w=r*(j ? .61 : moss ? .19 : .96)*(.82+.33*rand()), lum=j?1.3:.57;
      const px=x+dx*w+.12*r*j, pz=z+dz*w*.81;
      const bottom=moss?y-.46:y-h*.5;
      vertex(px,j?y+(.73+.35*rand())*h:bottom,pz,
        .312+.053*dx,.889+.043*j+.019*dz,lum*tint[0],lum*tint[1],lum*tint[2]);
      if(j) {
        const a0=start+i, b0=start+(i+1)%6;
        faces.push(a0,a0+6,b0,a0+6,b0+6,b0);
      }
    }
    const peak=vertex(x,y+1.09*h,z,.312,.979,...tint);
    for(let i=0;i<6;i++)faces.push(peak,start+6+(i+1)%6,start+6+i);
  }
  for(let i=0;i<16;i++) {
    const a=i*2.4, r=radius(type,a)-.12-1.65*rand(), size=.15+rand()*.62;
    for(let k=0;k<4;k++) {
      const x=cos(a)*r+(k?rand()-.5:0)*1.82, z=sin(a)*r+(k?rand()-.5:0)*1.82;
      const h=terrain(type,x,z), s=k?size*(.28+.45*rand()):size;
      if(h<-.1 || !clear(x,z,.95) || ground(type,x,z)>h+.1)continue;
      stone(x,h-.03,z,s,s*(.31+.31*rand()),false);
      shadow(x,z,s*1.8,.61);
    }
  }
  for(let i=0;i<52;i++) {
    const x=-7+14*rand(),z=-8+6.3*rand(),y=ground(type,x,z);
    if(y<2.78||type===1&&max(Math.abs(x),Math.abs(z))<3.85)continue;
    const s=.45+.52*rand();
    stone(x,y-.34,z,s,s*.6,true);
    plant(x,y-.04,z,s*1.24,7,rand()*TAU);
  }

  // Continuous sand, damp shoreline and the grassy interior. UV coordinates
  // remain inside the sand region of the original atlas, even as tide changes.
  const spokes=88, bands=30;
  const center=pos.length/3;
  for(let ring=0;ring<=bands;ring++) {
    for(let i=0;i<(ring?spokes:1);i++) {
      const a=TAU*i/spokes;
      const r=(ring/bands)*(radius(type,a)+1.05);
      const x=cos(a)*r, z=sin(a)*r, h=terrain(type,x,z);
      const damp=.64+.36*fade(h/.36);
      const grass=fade((h-.43+.062*sin(4.8*x+z)*cos(z*3.9)+.092*cos(x-z*1.6))/.32);
      let shade=1;
      for(let j=0;j<shadows.length;j++){
        const cast=shadows[j];
        const d=((x-cast[0])**2+(z-cast[1])**2)*cast[2];
        if(d<1)shade*=1-cast[3]*(1-d)*(1-d);
      }
      const j=damp*max(.22,shade)*(.96+.08*rand());
      const idx=vertex(x,h,z,.156+.011*x,.28-.011*z,j*(1.61-1.34*grass),j*(1.46-.53*grass),j*(1.39-1.11*grass));
      if(ring===0)continue;
      const next=idx+1-((i+1===spokes)?spokes:0);
      if(ring===1)faces.push(center,next,idx);
      else faces.push(idx-spokes,next-spokes,idx,next-spokes,next,idx);
    }
  }
  // Sink the edge below the translucent water so the beach does not end in
  // a sharp line when swimming parallel to it.
  const edge=pos.length/3-spokes;
  for(let i=0;i<spokes;i++){
    const p=edge+i, q=edge+(i+1)%spokes;
    vertex(pos[3*p]*1.22,-3.5,pos[3*p+2]*1.22,.13,.3,.16,.3,.32);
    faces.push(p,q,p+spokes,q,q+spokes,p+spokes);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(tex,2));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const surface=new T.MeshLambertMaterial({map:base.material.map,vertexColors:true,side:T.DoubleSide});
  const island=new T.Mesh(geometry,surface);
  island.receiveShadow=true;
  root.add(island);
  return root;
}
