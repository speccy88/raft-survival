import * as T from 'three/webgpu';

const halfPI = Math.PI / 2;
const {sin, cos} = Math;
const group = (parent,x=0,y=0,z=0) => {
  const g = new T.Group();
  g.position.set(x,y,z);
  parent.add(g);
  return g;
};

// Bake clothes, face details and accessories into a single mesh per joint.
// Each section is [height, half-width, half-depth, x offset, z offset].
function part(parent, material, draw) {
  const pos=[], col=[], faces=[];
  function rings(hex, rows, n=10, offset=0) {
    const base=pos.length/3, c=new T.Color(hex);
    for (const [j,row] of rows.entries()) {
      const [y,rx,rz,x=0,z=0]=row;
      for (let k=0;k<n;k++) {
        const a=k*2*Math.PI/n+offset;
        pos.push(x+rx*sin(a),y,z+rz*cos(a));
        col.push(c.r,c.g,c.b);
        const v=base+j*n+k, u=base+j*n+(k+1)%n;
        if(j)faces.push(v-n,u-n,v,u-n,u,v);
        if (k>0 && k+1<n) {
          if (!j)faces.push(base,u,v);
          if (j===rows.length-1)faces.push(base+j*n,v,u);
        }
      }
    }
  }
  function box(hex,x,y,z,w,h,d,drift=0) {
    const a=w*.707107,b=d*.707107;
    rings(hex,[[y-h/2,a,b,x-drift/2,z],[y+h/2,a,b,x+drift/2,z]],4,Math.PI/4);
  }
  function oval(hex,x,y,z,rx,ry,rz,n=8) {
    rings(hex,[-1,-.68,0,.68,1].map(s=>{
      const f=Math.sqrt(1.02-s*s);
      return [y+s*ry,rx*f,rz*f,x,z];
    }),n);
  }
  draw(rings,box,oval);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new T.Float32BufferAttribute(col,3));
  g.setIndex(faces);
  g.computeVertexNormals();
  const m=new T.Mesh(g,material);
  parent.add(m);
  return m;
}

function cord(parent,points,map) {
  const path=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)));
  const tube=new T.TubeGeometry(path,30,.008,7,false);
  const mat=new T.MeshStandardMaterial({color:map?0xf3e1c6:0xad7743,roughness:.9,map});
  parent.add(new T.Mesh(tube,mat));
}

// All the handheld meshes use a common grip pivot and point up along +Y.
function gear(parent,art,material,firstPerson) {
  const items=Object.create(null);
  const tool=(name,id,x,y,z,rx,ry,rz,scale=1)=>{
    const item=items[name]=group(parent);
    const mesh=art.mesh(id);
    mesh.position.set(x,y,z);
    mesh.rotation.set(rx,ry,rz,'YXZ');
    mesh.scale.setScalar(scale);
    item.add(mesh);
    return item;
  };
  const hook=tool('hook',60,0,.095,0,0,Math.PI-.24,-halfPI);
  // Fit the wrapped shaft into the source pose's closed fingers.
  const shaft=hook.children[0], g=shaft.geometry.clone(), p=g.attributes.position;
  for (let i=0;i<p.count;i++) {
    if(p.getX(i)<-.013 || p.getX(i)>.202)continue;
    p.setY(i,p.getY(i)*.62);
    p.setZ(i,p.getZ(i)*.62);
  }
  g.computeVertexNormals();
  shaft.geometry=g;
  const hammer=tool('hammer',79,0,.245,0,0,.90,-halfPI,1.42);
  const rod=tool('rod',80,0,-.067,0,-halfPI,0,0);
  const spear=tool('spear',107,0,.72,0,-halfPI,.4,0);
  hammer.rotation.x=-.2;
  spear.rotation.x=-.88;
  rod.rotation.x=-.75;
  if(firstPerson) {
    const map=typeof document!=='undefined'?new T.TextureLoader().load('./media/tex/Rope.webp'):null;
    if(map){
      map.wrapS=map.wrapT=T.RepeatWrapping;
      map.repeat.set(13,1);
      map.colorSpace=T.SRGBColorSpace;
    }
    cord(hook,[[0,-.146,0],[-.02,-.165,0],[-.046,-.152,-.009],[-.031,-.125,-.01],
      [-.017,-.139,0],[-.044,-.186,0],[-.09,-.312,-.06],[-.25,-.44,-.02]],map);
  }
  const food=items.food=group(parent);
  part(food,material,(rings,box)=>{
    rings(0x7e4522,[[-.059,.017,.017],[.01,.028,.028],[.05,.076,.076],[.11,.093,.093],[.13,.092,.092]],12);
    rings(0x523120,[[.126,.093,.093],[.137,.093,.093]],12);
    rings(0xffefc2,[[.136,.083,.083],[.141,.083,.083],[.142,.069,.069]],12);
    rings(0xcab99e,[[.142,.057,.057],[.1425,.056,.056]],12);
  });
  const water=items.water=group(parent);
  part(water,material,(rings,box)=>{
    rings(0x3396b4,[[-.082,.023,.023],[-.072,.026,.026],[-.045,.021,.021],[.029,.021,.021],[.047,.034,.034],
      [.052,.044,.044],[.121,.044,.044],[.145,.021,.021],[.158,.019,.019]],12);
    rings(0x87d7e8,[[.057,.045,.045],[.107,.045,.045]],12);
    rings(0xf1f6df,[[.074,.0455,.0455],[.092,.0455,.0455]],12);
    rings(0xf0512b,[[.152,.023,.023],[.172,.023,.023]],12);
  });
  let active=null;
  for(const node of Object.values(items))node.visible=false;
  return (key,hide=false)=>{
    const next=items[key] || hook;
    if(active!==next && active)active.visible=false;
    next.visible=!hide;
    active=next;
  };
}

export function createHands(camera,art) {
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.78,flatShading:true});
  const rig=group(camera);
  // Preserve perspective while keeping the near arm inside the player's collision envelope.
  rig.scale.setScalar(.31);
  const right=group(rig), left=group(rig), held=group(right);
  // Keep the elbow below the camera when the arm extends during a throw.
  const arm=art.mesh(8);
  arm.geometry=arm.geometry.clone();
  const verts=arm.geometry.attributes.position;
  for (let i=0;i<verts.count;i++) {
    const dz=Math.max(0,verts.getZ(i)-.155);
    verts.setY(i,verts.getY(i)-1.75*dz);
  }
  arm.geometry.computeVertexNormals();
  right.add(arm);
  held.position.set(-.012,-.004,.001);
  left.add(art.mesh(9));
  const select=gear(held,art,material,true);
  const tip=group(right);
  rig.traverse(obj=>{
    if(!obj.isMesh)return;
    obj.castShadow=false;
    obj.receiveShadow=false;
    obj.frustumCulled=false;
  });
  let prev='',change=-10;
  function update({time:t,tool,walk=0,action=0,casting=false,aspect=camera.aspect}) {
    const rod=tool==='rod',hook=tool==='hook',spear=tool==='spear';
    const drink=tool==='water'||tool==='food';
    const cast=!!casting && hook;
    if(tool!==prev) { if(prev)change=t; prev=tool; }
    const swap=Math.max(0,1-Math.max(0,t-change)*5);
    const swing=sin(Math.PI*Math.min(1,action));
    const reach=swap*swap, pull=cast?sin(t*7):0;
    const bob=sin(t*8)*walk*.016+sin(t*1.9)*.004;
    const pace=cos(t*4)*walk*.018+sin(t*1.2)*.003;
    const narrow=Math.min(1,aspect/.92);
    const side=Math.min(.39,aspect*.193+.012)+.021*(1-narrow);
    const depth=.492+(1-narrow)*.285;
    arm.rotation.y=(1-narrow)*.24+(cast ? .24:0);
    held.scale.setScalar(1-.36*(1-narrow));
    const thrust=spear ? .27:cast ? .185:drink?-.14:.08;
    const lift=drink ? .135:cast ? .085:rod ? .08:0;
    right.position.set(side+pace-swing*(drink ? .8*side:.085*narrow),
      -.195+bob-.24*reach+lift*swing+.014*pull,
      -depth-swing*thrust+.046*pull);
    right.rotation.set(-.395+.038*walk*sin(t*4)-.037*pull-.15*reach,
      .19+.03*walk*cos(t*4),-.06-.41*(1-narrow)+.017*sin(t*2.1),'YXZ');
    held.rotation.set((rod?-.09:0)-swing*(spear ? .27:drink?-.94:.79),
      .045*sin(t*1.35)-(rod||spear ? .12:0),.02+.18*swing);
    select(tool,cast);
    left.visible=cast;
    if(cast) {
      left.position.set(-side*.8+pace,-.249+bob-.019*pull,-depth-.034*pull);
      left.rotation.set(.45,-.39,-.22,'YXZ');
    }
    if(rod) {
      tip.position.set(0,1.124,-.156);
      tip.position.multiplyScalar(held.scale.x).applyAxisAngle(axisX,-.75).applyEuler(held.rotation).add(held.position);
    } else tip.position.set(-.027,.008,-.024);
  }
  const axisX=new T.Vector3(1,0,0);
  update({time:0,tool:'hook'});
  return {update,tip};
}

export function createSurvivor(art,index=0) {
  const root=new T.Group(), material=new T.MeshStandardMaterial({vertexColors:true,roughness:.83,flatShading:true});
  const id=(Number(index)||0)&3;
  const [skin,shade,hair,vest,shirt,pants,scarf]=[
    [0xcb8458,0x985536,0x382529,0xf57b29,0xe2dfbe,0x316180,0xab2e23],
    [0x925233,0x62311d,0x20181b,0xfaae28,0x1e6274,0x2a4052,0x12afaf],
    [0xe6a173,0xad6446,0x663e2d,0x178e9d,0xffdfac,0x3d554d,0xe75a35],
    [0xab6846,0x773925,0x312325,0xe34934,0xd4d9cb,0x38475e,0xffbb3a],
  ][id];
  const belt=0x403b34, brass=0xe4af5a, webbing=0x202f35, ivory=0xffedbf;
  const pivot=group(root,0,.893,0), body=group(pivot), head=group(body,0,.688,-.01);
  const legs=[],arms=[];
  part(body,material,(r,b,o)=>{
    r(pants,[[-.082,.147,.082],[.021,.165,.115],[.092,.153,.104]],12);
    r(shirt,[[.053,.16,.111],[.124,.155,.121],[.342,.198,.126],
      [.43,.214,.116],[.5,.177,.09],[.524,.085,.076]],12);
    r(skin,[[.48,.063,.066],[.626,.075,.074]]);
    r(belt,[[.036,.169,.12],[.089,.167,.114]],12);
    b(brass,0,.064,-.12,.073,.04,.016);
    b(belt,0,.064,-.131,.042,.023,.008);
    r(vest,[[.16,.176,.13],[.32,.208,.143],[.46,.214,.134],[.51,.174,.101]],12);
    for(const s of [-1,1]) {
      // Buoyancy pads, reflector tape, webbing and rear web pockets.
      b(vest,s*.092,.335,-.116,.143,.315,.071,.024*s);
      b(ivory,s*.10,.429,-.153,.078,.033,.005,.005*s);
      b(vest,s*.093,.201,-.157,.105,.067,.03);
      b(brass,s*.093,.212,-.175,.083,.009,.008);
      b(webbing,s*.125,.317,.104,.033,.342,.041,s*.045);
      b(webbing,s*.144,.49,.005,.04,.043,.215,s*.007);
      b(ivory,s*.159,.388,.097,.04,.084,.031);
      b(belt,s*.167,.043,.016,.063,.116,.106);
      b(0x94663f,s*.169,.067,.016,.074,.041,.116);
    }
    r(webbing,[[.279,.224,.151],[.311,.225,.151]],12);
    b(webbing,0,.294,-.155,.321,.034,.014);
    b(0x7a8888,0,.294,-.171,.067,.047,.023);
    b(webbing,0,.294,-.186,.043,.026,.01);
    // Stitched day pack.
    b(0x987145,0,.311,.181,.216,.266,.116);
    b(0xbd8951,0,.391,.211,.235,.096,.09);
    b(belt,0,.355,.255,.036,.073,.013);
    b(brass,0,.341,.265,.029,.018,.01);
    b(0x65442e,0,.214,.229,.167,.068,.042);
    r(scarf,[[.482,.109,.113],[.511,.125,.12],[.552,.101,.094]]);
    o(scarf,.09,.506,-.064,.047,.039,.037,6);
  });
  part(head,material,(r,b,o)=>{
    r(skin,[[-.114,.043,.054,0,-.033],[-.092,.078,.086,0,-.02],
      [-.034,.113,.116,0,-.003],[.033,.115,.12],[.084,.096,.106],[.121,.05,.06]],12);
    for(const s of [-1,1]) {
      o(skin,.112*s,-.024,0,.023,.037,.022);
      o(shade,.127*s,-.027,-.009,.009,.02,.013);
      o(ivory,.045*s,-.016,-.108,.024,.016,.011);
      o(0x302324,.044*s,-.015,-.117,.01,.014,.006);
      o(hair,.045*s,.013,-.109,.035,.008,.012);
      o(hair,.098*s,.025,-.034,.02,.055,.048);
    }
    r(skin,[[-.054,.021,.011,0,-.113],[-.047,.018,.02,0,-.118],
      [-.012,.011,.01,0,-.11]],5);
    b(shade,0,-.076,-.112,.056,.006,.006);
    r(hair,[[.031,.124,.128],[.089,.132,.132],[.129,.102,.115],[.158,.061,.061]],12);
    r(scarf,[[.028,.129,.131],[.063,.133,.138]],12);
    r(ivory,[[.034,.131,.135],[.041,.132,.136]],12);
    o(hair,-.057,.125,-.055,.081,.048,.069);
    o(hair,.04,.13,.01,.082,.048,.078);
    o(hair,0,.035,.075,.103,.099,.061);
    if(id%2) {
      o(hair,0,.119,.128,.082,.087,.084);
      o(scarf,0,.09,.106,.078,.028,.064);
    } else {
      r(hair,[[-.122,.044,.053,0,-.035],[-.102,.08,.091,0,-.022],[-.083,.093,.109,0,-.009]],12);
    }
    o(scarf,-.118,.048,.037,.032,.031,.035,6);
    b(scarf,-.147,-.003,.052,.029,.118,.019,.046);
    b(scarf,-.171,.017,.064,.022,.097,.016,.073);
  });
  let select;
  for(const s of [-1,1]) {
    const thigh=group(pivot,.096*s,0,0), calf=group(thigh,0,-.427,0);
    legs.push({thigh,calf,s});
    part(thigh,material,(r,b)=>{
      r(pants,[[-.339,.088,.092],[-.21,.093,.101],[-.096,.101,.107],[.021,.091,.092]]);
      r(0x537992,[[-.372,.093,.1],[-.321,.094,.101]]);
      b(pants,s*.079,-.216,.012,.046,.149,.12);
      b(0x4d7481,s*.091,-.165,.01,.051,.049,.129);
      b(brass,s*.119,-.172,.009,.004,.015,.016);
      r(skin,[[-.448,.063,.066],[-.425,.073,.076],[-.35,.075,.073]]);
    });
    part(calf,material,(r,b,o)=>{
      r(skin,[[-.389,.041,.049],[-.239,.048,.06,0,.009],[-.133,.066,.078,0,.015],
        [-.05,.067,.066],[0,.073,.079],[.032,.063,.061]]);
      r(webbing,[[-.453,.069,.134,0,-.048],[-.429,.074,.142,0,-.048],
        [-.376,.068,.124,0,-.041],[-.357,.059,.077],[-.32,.055,.063]]);
      r(belt,[[-.466,.072,.14,0,-.047],[-.438,.077,.147,0,-.047]]);
      o(0x8d623e,0,-.403,-.115,.072,.039,.081);
      b(brass,0,-.372,-.087,.106,.017,.022);
    });
    const arm=group(body,.216*s,.427,0), fore=group(arm,0,-.295,0);
    arms.push({arm,fore,s});
    part(arm,material,(r,b,o)=>{
      r(shirt,[[-.178,.078,.083],[-.059,.088,.096],[.025,.085,.089],[.063,.057,.061],[.079,.026,.032]]);
      r(ivory,[[-.19,.084,.091],[-.153,.085,.094]]);
      r(skin,[[-.323,.055,.056],[-.285,.062,.065],[-.16,.067,.069]]);
      b(scarf,s*.082,-.067,.004,.014,.075,.084);
      b(ivory,s*.09,-.066,.004,.008,.018,.064);
    });
    part(fore,material,(r,b,o)=>{
      r(skin,[[-.262,.036,.041],[-.19,.045,.047],[-.081,.063,.068],[.014,.058,.055],[.043,.043,.041]]);
      r(belt,[[-.259,.044,.05],[-.217,.047,.051]]);
      b(brass,s*.043,-.238,-.003,.016,.03,.034);
      o(skin,0,-.3,-.005,.047,.067,.063);
      o(skin,-.039*s,-.296,-.049,.02,.031,.024);
    });
    if(s===1) {
      const palm=group(fore,-.025,-.3,-.045);
      palm.rotation.x=-1.5;
      palm.rotation.z=-.12;
      select=gear(palm,art,material,false);
    }
  }
  root.traverse(m=>{if(m.isMesh){m.castShadow=true;m.receiveShadow=true;}});
  root.userData.update=(time,walk=0,tool='hook',action=0)=>{
    const step=sin(time*9), breath=sin(time*2.2+id), swing=sin(Math.PI*action);
    pivot.position.y=.893+.004*breath+.034*walk*Math.abs(step);
    body.rotation.set(-.03-.095*walk,.13*step*walk-.35*swing,.025*step*walk);
    head.rotation.set(-.08+.04*breath,-.09*walk*step+.17*swing,.022*breath);
    for(const {thigh,calf,s} of legs) {
      thigh.rotation.set(.55*walk*step*s+.038,0,.056*s);
      calf.rotation.x=-.085-.77*walk*Math.max(0,s*cos(time*9));
    }
    for(const {arm,fore,s} of arms) {
      arm.rotation.set(s>0 ? .25-.13*step*walk+.68*swing:.065+.45*step*walk,0,.215*s);
      fore.rotation.x=s>0?1.1-.035*breath-.51*swing:.24+.36*walk;
    }
    select(tool);
  };
  root.userData.update(0);
  return root;
}
