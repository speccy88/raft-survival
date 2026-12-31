import * as T from 'three/webgpu';

// Bake the static components of each tile into a single draw using the
// original game's atlas. The unpainted part of the atlas supplies solid tints.
const Y=new T.Vector3(0,1,0), W=[.952,.215,0,0];
const wood=[.012,.682,.048,.302], cord=[.339,.675,.032,.297], steel=[.536,.02,.064,.217];
const V=p=>new T.Vector3(...p);
const assets=new WeakMap();
function palette(art){
  if(!assets.has(art)){
    const map=art.mesh(75).material.map;
    const mat=new T.MeshLambertMaterial({map,side:T.DoubleSide,vertexColors:true});
    assets.set(art,{mat,cache:new Map()});
  }
  return assets.get(art);
}
class Batch {
  constructor(art){
    this.art=art;
    this.p=[];this.n=[];this.c=[];this.u=[];this.i=[];
  }
  add(geo,mat,tint=0xffffff,patch=W,gain=1){
    const off=this.p.length/3, c=new T.Color(tint).multiplyScalar(gain);
    const {position:p,normal:n,uv:u}=geo.attributes;
    const v=new T.Vector3(), norm=new T.Matrix3().getNormalMatrix(mat);
    for(let i=0;i<p.count;i++){
      v.fromBufferAttribute(p,i).applyMatrix4(mat);
      this.p.push(v.x,v.y,v.z);
      // Bake a dark waterline and cooler recessed faces into the deck batch.
      const depth=this.deck?T.MathUtils.smoothstep(-v.y,.025,.43):0;
      const light=1-depth*.40;
      v.fromBufferAttribute(n,i).applyNormalMatrix(norm);
      this.n.push(v.x,v.y,v.z);
      this.c.push(c.r*light,c.g*(1-depth*.34),c.b*(1-depth*.24));
      if(patch) this.u.push(patch[0]+patch[2]*u.getX(i),patch[1]+patch[3]*u.getY(i));
      else this.u.push(u.getX(i),u.getY(i));
    }
    if(geo.index) for(const j of geo.index.array) this.i.push(off+j);
    else for(let j=0;j<p.count;j++) this.i.push(off+j);
  }
  source(id,xyz=[0,0,0],scale=1,yaw=0,gain=1.3){
    const obj=typeof id==='number'?this.art.mesh(id):this.art.prefab(id);
    obj.updateMatrixWorld(true);
    const tr=new T.Matrix4().makeRotationY(yaw);
    tr.scale(typeof scale==='number'?new T.Vector3(scale,scale,scale):V(scale));
    tr.setPosition(...xyz);
    obj.traverse(m=>{if(m.isMesh)this.add(m.geometry,tr.clone().multiply(m.matrixWorld),0xffffff,null,gain)});
  }
  box(pos,dims,color,texture=W,yaw=0){
    const transform=new T.Matrix4().makeRotationY(yaw).setPosition(...pos);
    this.add(new T.BoxGeometry(...dims),transform,color,texture,texture===wood?1.45:1);
  }
  pole(start,end,r,color=0xffffff,patch=W,rTop=r,sides=8){
    const a=V(start),b=V(end),d=b.clone().sub(a);
    const cyl=new T.CylinderGeometry(rTop,r,d.length(),sides);
    const mat=new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(Y,d.normalize()));
    mat.setPosition(a.lerp(b,.5));
    this.add(cyl,mat,color,patch,patch===wood?1.55:patch===cord?1.85:1);
  }
  tie(x,y,z,r,turns=3){
    for(let k=0;k<turns;k++){
      const mat=new T.Matrix4().makeRotationX(Math.PI*.5+.05*Math.cos(k*3)).setPosition(x,y+k*.034,z);
      this.add(new T.TorusGeometry(r,.02,5,12),mat,0xffe8c2,cord,2.2);
    }
  }
  ball(p,shape,color,spin=0,lean=0){
    const tr=new T.Matrix4().makeRotationFromEuler(new T.Euler(lean,spin,0,'YXZ')).scale(V(shape)).setPosition(...p);
    this.add(new T.IcosahedronGeometry(1,0),tr,color);
  }
  bake(parent){
    const geom=new T.BufferGeometry();
    geom.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    geom.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));
    geom.setAttribute('color',new T.Float32BufferAttribute(this.c,3));
    geom.setAttribute('uv',new T.Float32BufferAttribute(this.u,2));
    geom.setIndex(this.i);
    geom.computeBoundingSphere();
    const m=new T.Mesh(geom,palette(this.art).mat);
    m.castShadow=true;m.receiveShadow=true;parent.add(m);
    return m;
  }
}
function deck(batch,variant){
  batch.deck=true;
  batch.source(75,[.005,-.383,-.016],[1.776,1.747,1.754],0,[1.65,1.45,1.57,1.75][variant]);
  // Lash the outer planks to the longitudinal logs. The two bands at each
  // corner dip below the edge of the supporting timber.
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const z=sz*(.626+.035*Math.sin(variant+sx*sz*2));
    for(let k=0;k<2;k++){
      const p=z+.046*k;
      const wrap=[[.528,-.26,p],[.542,-.018,p],[.591,.007,p+.006],[.816,.007,p+.015],[.847,-.019,p+.019],[.848,-.32,p+.013],[.72,-.498,p],[.535,-.362,p]];
      const path=new T.CatmullRomCurve3(wrap.map(([x,y,z])=>new T.Vector3(sx*x,y,z)),true);
      batch.add(new T.TubeGeometry(path,12,.021,4,true),new T.Matrix4(),0xffedd0,[.343,.672,.029,.32],2.35);
    }
  }
  // One blue salvage drum under the floor between the logs.
  batch.pole([0,-.314,-.857],[0,-.314,.857],.199,0x83caca,[.33,.022,.16,.216],.199,12);
  for(const z of [-.84,-.32,.32,.84]) batch.pole([0,-.314,z-.014],[0,-.314,z+.014],.206,0x52626a,W,.206,12);
}
function net(b){
  b.source('Net',[0,.036,0],[1.48,1.35,1.48]);
  for(const s of [-1,1]){
    b.pole([s*.735,.086,-.752],[s*.735,.086,.752],.06,0xffffff,wood);
    b.pole([-.783,.086,s*.711],[.783,.086,s*.711],.065,0xffffff,wood);
    for(let j=-2;j<=2;j++){
      b.ball([j*.292,.136,s*.71],[.098,.105,.12],j%2?0xe56534:0xffcd75);
    }
  }
  // Open diamond mesh, stretched over the slatted surface.
  for(let j=-7;j<=7;j++){
    const d=j*.172, a=Math.max(-.69,d-.69), c=Math.min(.69,d+.69);
    for(const s of [-1,1])b.pole([a,.093+s*.006,s*(a-d)],[c,.093+s*.006,s*(c-d)],.013,0xffeccc,cord,.013,5);
  }
}
function planter(b){
  for(let j=0;j<2;j++)for(const s of [-1,1]){
    const h=.102+.176*j;
    b.pole([-.747,h,s*.465],[.747,h,s*.465],.118,0xffffff,wood,.118,5);
    b.pole([s*.646,h,-.47],[s*.646,h,.47],.116,0xffffff,wood,.116,5);
  }
  b.box([0,.155,0],[1.23,.29,.887],0xb48668,[.013,.006,.3,.192]);
  for(const x of [-.655,.655])for(const z of [-.466,.466]){
    b.pole([x,0,z],[x,.464,z],.094,0xffe3c0,wood);
    b.tie(x,.285,z,.097,3);
  }
  for(let i=0;i<6;i++){
    const x=(i%3-1)*.38,z=i<3?-.182:.182;
    b.ball([x,.294,z],[.265,.09,.242],0x744022,i);
    b.pole([x,.315,z],[x,.57,z],.024,0x65982a,W,.012,5);
    for(let k=0;k<5;k++){
      const a=i*1.52+k*2.4, r=.119-.019*k;
      b.ball([x+Math.sin(a)*r,.437+.035*k,z+Math.cos(a)*r],[.085,.034,.172-.014*k],[0x549e2b,0xa4cd34,0x77b22d,0x90be36,0xbed54c][k],a,-.31-k*.126);
    }
  }
}
function radio(b){
  b.source(85,[0,0,0],1,Math.PI*.5);
  b.source(129,[-.114,.006,.21],1,Math.PI*.5);
  // Weatherproof receiver with a speaker grille, tuner, dial and controls.
  b.box([.135,1.109,.05],[.831,.466,.445],0x355a65);
  b.box([.135,1.115,.267],[.798,.394,.044],0x789699);
  b.box([.309,1.191,.294],[.318,.119,.01],0x17282b);
  b.box([.298,1.191,.303],[.275,.072,.01],0xf7d380);
  b.box([.236,1.189,.315],[.009,.07,.009],0xa02419);
  for(let i=0;i<7;i++)b.box([-.045,.983+i*.043,.296],[.335,.022,.018],0x192c37);
  for(const x of [.209,.326,.44]){
    b.pole([x,1.039,.29],[x,1.039,.36],.052,0x232c32,W,.052,12);
    b.box([x,1.066,.363],[.01,.038,.01],0xffd696);
  }
  for(const x of [-.285,.555]){
    b.box([x,1.11,.046],[.044,.499,.454],0xb6c0b0,steel);
    b.box([x,1.35,.047],[.086,.046,.474],0x53656b);
  }
  b.pole([.32,1.356,.008],[.32,1.475,.008],.1,0x172539);
  b.pole([-.541,.86,-.106],[-.541,2.54,-.106],.043,0xfefcfa,steel,.028);
  for(const y of [1.064,1.475,1.803,2.299])b.tie(-.541,y,-.106,.049,2);
  for(let i=0;i<3;i++){
    const y=2.527-i*.213,span=.348-i*.067;
    b.pole([-.541-span,y,-.106],[-.541+span,y,-.106],.023,0xb5c2bc);
  }
  const path=new T.CatmullRomCurve3([[-.541,1.46,-.106],[-.396,1.004,-.08],[-.205,1.385,-.083],[-.159,1.337,-.084]].map(V));
  b.add(new T.TubeGeometry(path,16,.018,5,false),new T.Matrix4(),0x172334);
}
function rig(b){
  b.pole([0,0,0],[0,4.86,0],.113,0xfff6ef,wood,.069,12);
  for(const s of [-1,1]){
    b.pole([s*.56,.047,0],[0,.76,0],.065,0xfff6ee,wood);
    b.pole([0,.047,s*.56],[0,.76,0],.065,0xfff6ee,wood);
    b.pole([s*.60,0,.58],[s*.60,.34,.58],.082,0xffffff,wood);
    b.tie(s*.60,.165,.58,.087);
    b.pole([s*.60,.205,.58],[0,3.957,0],.019,0xffffe5,cord);
    b.pole([s*1.48,4.078,-.132],[0,4.526,0],.02,0xffe9c1,cord);
  }
  b.pole([-1.654,4.064,-.134],[1.654,4.064,-.134],.068,0xffffff,wood);
  b.tie(0,.092,0,.119,5);b.tie(0,.79,0,.113,4);
  b.tie(0,3.98,0,.097,6);b.tie(0,4.53,0,.08,3);b.tie(0,4.764,0,.077,2);
  for(let j=-6;j<=6;j++){
    const r=new T.Matrix4().makeRotationY(Math.PI*.5).setPosition(j*.238,4.013,-.132);
    b.add(new T.TorusGeometry(.112,.014,4,10),r,0xe6b478);
  }
}

// Cloth shares vertices across panels. Tint seams in the weave, then update
// the curvature at a fixed visual cadence independently of the physics tick.
function canvas(parent){
  const geometry=new T.BufferGeometry(),colors=[],indices=[];
  const width=36,height=24;
  const windColors=[0xffebc6,0xf5dcb2,0xfce9c6,0xf8e6bf,0xffefd3];
  const palette=[0xe6492b,0xc93721,0xdf462f,0xd84230];
  for(let j=0;j<=height;j++)for(let i=0;i<=width;i++){
    const a=j*(width+1)+i, panel=Math.floor(i/6)+Math.floor(j/8)*3;
    const red=(j>=9&&j<=13)||(i>=29&&j>=19)||(i<=5&&j<6);
    const edge=i===0||j===0||i===width||j===height;
    const tint=new T.Color(red?palette[panel%4]:windColors[panel%5]);
    tint.multiplyScalar(edge?.53:i%6===0||j%8===0?.77:.98+.047*Math.sin(i*1.77));
    colors.push(tint.r,tint.g,tint.b);
    if(i&&j)indices.push(a-width-2,a-1,a,a-width-2,a,a-width-1);
  }
  const flagOff=colors.length/3;
  for(let i=0;i<=12;i++)for(let j=0;j<2;j++){
    const a=colors.length/3;
    colors.push(.89,.052+.009*Math.sin(i),.018);
    if(i&&j)indices.push(a-3,a-2,a,a-3,a,a-1);
  }
  geometry.setIndex(indices);
  const pos=new T.BufferAttribute(new Float32Array(colors.length),3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',pos);
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const cloth=new T.Mesh(geometry,new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true}));
  cloth.castShadow=true;cloth.receiveShadow=true;
  parent.add(cloth);
  let prev=-1,open=true;
  const update=(time,active=true)=>{
    const frame=Math.floor(time*24);
    if(frame===prev&&active===open)return;
    prev=frame; open=active;
    const tide=time*2.7;
    for(let j=0;j<=height;j++){
      const row=(j===8?8.43:j===9?8.57:j===13?13.43:j===14?13.57:j)/height;
      const skew=.178*Math.sin(row*Math.PI), fall=active?2.19:.236;
      for(let i=0;i<=width;i++){
        const u=i/width, x=u*2-1, v=row-x*skew;
        const bulge=Math.sin(Math.PI*v*.91),fold=.052*Math.sin(u*36.5+tide+v*4);
        const wind=Math.sin(u*13-v*4.3+tide);
        const droop=(.092*Math.cos(x*6.28)*.35+.08*wind)*v*v*v;
        const z=active?bulge*(.35+.21*(1-x*x)+fold)+.066*v*wind:.10*Math.sin(v*8.3)+fold;
        pos.setXYZ(j*(width+1)+i,(1.468-.089*bulge-.064*v)*x,3.955-v*fall+(active?droop:.01*wind),-.167-z);
      }
    }
    for(let i=0;i<=12;i++){
      const u=i/12, r=tide*2-u*8.3,f=.118*u*Math.sin(r);
      for(let j=0;j<2;j++)pos.setXYZ(flagOff+2*i+j,.037+u*1.153,4.62+.334*(.5-j)*(1-u*.97)-u*.08+f*.47,u*.092+f);
    }
    pos.needsUpdate=true;
    geometry.computeVertexNormals();
  };
  update(0,true);
  geometry.boundingSphere=new T.Sphere(new T.Vector3(0,3.3,0),2.5);
  return update;
}
function fire(parent,art,kind){
  const lamp=kind==='lamp',p=palette(art), geo=new T.PlaneGeometry(1,1);
  if(!p.fireMaterial){
    if(typeof document!=='undefined'){
      const tex=new T.TextureLoader().load('./media/tex/red_flame.webp');tex.colorSpace=T.SRGBColorSpace;
      p.fireMaterial=new T.MeshBasicMaterial({map:tex,transparent:true,alphaTest:.034,depthWrite:false,side:T.DoubleSide,toneMapped:false});
      p.fireMaterial.forceSinglePass=true;
    }else p.fireMaterial=new T.MeshBasicMaterial({color:0xffac24});
  }
  const g=new T.Group();
  g.position.set(lamp?0:.018,lamp?1.555:.342,lamp?0:-.092);
  geo.translate(0,.45,0);
  const mesh=new T.Mesh(geo,p.fireMaterial);
  const cross=mesh.clone();cross.rotation.y=Math.PI/2;
  g.add(mesh,cross);parent.add(g);
  const uv=geo.attributes.uv;
  let prev=-1;
  const update=(t,on=true)=>{
    g.visible=!!on;
    if(!g.visible)return;
    const f=Math.floor(t*27)%32;
    if(prev===f)return;
    prev=f;
    const h=.97+.072*Math.cos(t*19)+.11*Math.sin(t*11);
    const x=(f%8)*.125,y=.75-Math.floor(f/8)*.25;
    uv.setXY(0,x+.001,y+.248);uv.setXY(1,x+.124,y+.248);
    uv.setXY(2,x+.001,y+.002);uv.setXY(3,x+.124,y+.002);
    uv.needsUpdate=true;
    g.scale.set(lamp?.244:.364,(lamp?.391:.448)*h,lamp?.244:.364);
    g.rotation.y=.61+.21*Math.sin(t*4);
  };
  update(0);
  return update;
}
function gauge(parent){
  const water=new T.Mesh(new T.CylinderGeometry(.395,.372,.014,22),new T.MeshPhongMaterial({color:0x45d8dd,specular:0xccfcff,shininess:65}));
  water.position.set(.007,1.368,.032);parent.add(water);
  return (t,ready=true)=>{water.visible=!!ready;water.position.y=1.361+.005*Math.sin(2.25*t)};
}
function harvest(parent,art){
  const b=new Batch(art);
  for(let i=0;i<6;i++){
    const x=(i%3-1)*.38,z=i<3?-.197:.197;
    b.ball([x,.622,z],[.109,.116,.11],i%2?0xf49823:0xf1552c,i);
    b.ball([x,.718,z],[.065,.024,.063],0x44942c,i);
    b.pole([x,.706,z],[x+.03,.777,z-.02],.016,0x4e8a25,W,.01,5);
  }
  const fruit=b.bake(parent);
  return (time,ready=true)=>{fruit.visible=!!ready};
}
function beacon(parent){
  const led=new T.Mesh(new T.CylinderGeometry(.076,.081,.159,12),new T.MeshBasicMaterial({color:0xff3c1e,toneMapped:false}));
  led.position.set(.32,1.538,.008);parent.add(led);
  return (t,active=true)=>led.material.color.setHex(active?(Math.sin(t*6)>0?0xffec9f:0xff3411):0x9a251c);
}
export function makePiece(kind,art,variation=0){
  const parent=new T.Group();
  parent.name=kind;
  const {cache}=palette(art);
  const variant=kind==='deck'?Math.abs(Math.trunc(variation))%4:0;
  const key=kind+variant;
  if(cache.has(key))parent.add(cache.get(key).clone());
  else {
    const b=new Batch(art);
    switch(kind){
      case 'deck':deck(b,variant);break;
      case 'grill':b.source(58,[0,0,.045],1.23);break;
      case 'filter':b.source('RainCatcher',[0,-.134,0],1.05,Math.PI);break;
      case 'net':net(b);break;
      case 'sail':rig(b);break;
      case 'garden':planter(b);break;
      case 'lamp':
        b.pole([0,.004,0],[0,1.208,0],.124,0xffffff,wood,.081,10);
        for(const s of [-1,1]){
          b.pole([s*.251,0,0],[0,.495,0],.054,0xffffff,wood);
          b.pole([0,0,s*.251],[0,.495,0],.054,0xffffff,wood);
        }
        b.tie(0,.12,0,.128,4);b.tie(0,.486,0,.111,3);
        b.tie(0,.95,0,.106,3);b.source(78,[0,1.042,0],.755);break;
      case 'radio':radio(b);break;
      case 'wall':b.source(97,[-.032,-.082,.032],[1.25,1.125,1.756],Math.PI*.5);break;
      default:return parent;
    }
    cache.set(key,b.bake(parent).clone());
  }
  if(kind==='deck')parent.children[0].rotation.y=variant*Math.PI*.5;
  if(kind==='sail')parent.userData.update=canvas(parent);
  if(kind==='grill'||kind==='lamp')parent.userData.update=fire(parent,art,kind);
  if(kind==='garden')parent.userData.update=harvest(parent,art);
  if(kind==='filter')parent.userData.update=gauge(parent);
  if(kind==='radio')parent.userData.update=beacon(parent);
  return parent;
}
