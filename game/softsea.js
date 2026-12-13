import { daylight } from './sea.js';

// CPU fallback for devices without a usable 3D graphics API. World-space
// rays use the same wave vectors, clock and celestial directions as sea.js.
const sat = x => x<0 ? 0 : x>1 ? 1 : x;
const mix = (a,b,t) => a+(b-a)*t;
const pack = (r,g,b) => (255<<24)|(r<255?r|0:255)|((g<255?g|0:255)<<8)|((b<255?b|0:255)<<16);
const smooth = t => (t=sat(t),t*t*(3-2*t));
const PI2 = Math.PI*2, phase=2048/PI2;
const ix = (x,z) => (x&255)|((z&255)<<8);
const halfway = (a,b) => (((a&0xfefefe)+(b&0xfefefe))>>>1)|0xff000000;

export function createBackground(){
  const S=new Float32Array(2048), C=new Float32Array(2048);
  for(let i=0;i<2048;i++){S[i]=Math.sin(i/phase);C[i]=Math.cos(i/phase)}
  let seed=641857;
  function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296}
  const field=new Float32Array(65536),dx=new Float32Array(65536),dz=new Float32Array(65536);
  const stars=new Float32Array(65536);
  for(let size=4,weight=.53;size<=128;size*=2,weight*=.60){
    const tile=Float32Array.from({length:size*size},()=>random()-.5);
    for(let y=0;y<256;y++){
      const j=y*size/256,r=(j|0)*size,s=(r+size)%tile.length,b=smooth(j%1);
      for(let x=0;x<256;x++){
        const q=x*size/256,k=q|0,l=(k+1)%size,a=smooth(q-k);
        field[ix(x,y)]+=weight*mix(mix(tile[r+k],tile[r+l],a),mix(tile[s+k],tile[s+l],a),b);
      }
    }
  }
  for(let i=0;i<65536;i++){
    const x=i&255,z=i>>8;
    dx[i]=2.65*(field[ix(x+1,z)]-field[ix(x-1,z)]);
    dz[i]=2.65*(field[ix(x,z+1)]-field[ix(x,z-1)]);
    stars[i]=random()<.0028?80+random()*134:0;
  }
  let line,prev,depthLine,priorDepth;
  return function render(pixels,depth,W,H,cam,time,day){
    if(!line||line.length<W+3){
      line=new Uint32Array(W+3); prev=new Uint32Array(W+3);
      depthLine=new Float32Array(W+3);priorDepth=new Float32Array(W+3);
    }
    const {sun,moon,strength:light,dusk}=daylight(day);
    const m=cam.matrixWorld.elements,P=cam.projectionMatrix.elements;
    const xx=2/(W*P[0]),yy=-2/(H*P[5]);
    const dx0=xx*m[0],dx1=xx*m[1],dx2=xx*m[2];
    const eyeX=m[12],eyeY=Math.max(.18,m[13]),eyeZ=m[14];
    const celestial=sun.y<0?moon:sun,lx=celestial.x,ly=celestial.y,lz=celestial.z;
    const hr=mix(39+129*light,255,dusk),hg=mix(73+160*light,196,dusk),hb=mix(117+135*light,146,dusk);
    const sr=mix(5+7*light,74,dusk),sg=mix(19+94*light,67,dusk),sb=mix(46+166*light,142,dusk);
    const cr=mix(70+185*light,255,dusk),cg=mix(93+162*light,218,dusk),cb=mix(132+118*light,175,dusk);
    const solar=celestial===sun;
    const lr=solar?1:.37,lg=solar?1-.45*dusk:.64,lb=solar?.91-.63*dusk:1;
    const aT=phase*time*2.2,bT=phase*time*2.72,cT=phase*time*3.61,dT=phase*time*4.97,eT=phase*time*6.15;
    const scrollX=65536+time*3.3,scrollZ=65536-time*5.8;
    const cloudX=65536+time*.56,cloudZ=65536-time*.31;
    const blue=20+light*70+dusk*32,green=17+light*42+dusk*21;
    const evenW=(W+1)&~1;
    const xbase=(-W*.5+.5)*xx;
    for(let row=0;row<=H;row+=2){
      const v=(row-H*.5+.5)*yy;
      let ax=xbase*m[0]+v*m[4]-m[8],ay=xbase*m[1]+v*m[5]-m[9],az=xbase*m[2]+v*m[6]-m[10];
      for(let x=0;x<=evenW;x+=2,ax+=dx0*2,ay+=dx1*2,az+=dx2*2){
        const inv=1/Math.sqrt(ax*ax+ay*ay+az*az),h=ay*inv;
        let r,g,b,depthZ=1e5;
        if(ay>=-eyeY/230){
          const f=Math.sqrt(sat(h*1.09));
          r=mix(hr,sr,f);g=mix(hg,sg,f*.85);b=mix(hb,sb,f*.85);
          const q=50/(Math.max(0,h)+.136);
          const u=ax*inv*q,w=az*inv*q;
          const t=field[ix(cloudX+u,cloudZ+w)],bump=field[ix(cloudX+u*2.8,cloudZ+w*2.8)];
          const mass=t*.62+bump*.27+field[ix(cloudX+u*5.8,cloudZ+w*8.3)]*.11;
          const cloud=smooth((mass-.02)*13)*sat(h*10)*.94;
          const shade=sat(.76+1.42*(t-field[ix(cloudX+u+lx*6,cloudZ+w+lz*6)])+.23*h);
          const sDot=sat((ax*lx+ay*ly+az*lz)*inv);
          const x2=sDot*sDot,x4=x2*x2,x8=x4*x4,x16=x8*x8,x32=x16*x16,x64=x32*x32;
          const star=stars[ix(ax*inv*465+65432,az*inv*465+65512)]*(1-light)*(1-dusk)*sat(h*5);
          const glow=((solar?32:4)*x8+(solar?52:19)*x64+95*x64*x64*x64*x64+sat((sDot-.99925)*3400)*223)*(1-cloud*.64);
          r=mix(r+star,cr*shade,cloud)+glow*lr;
          g=mix(g+star,cg*(.34+.66*shade),cloud)+glow*lg;
          b=mix(b+star,cb*(.69+.31*shade),cloud)+glow*lb;
        }else{
          const d=-eyeY/ay,X=eyeX+ax*d,Z=eyeZ+az*d;
          const a=(phase*(.47*X+.59*Z)-aT)&2047,b0=(phase*(-.86*X+.51*Z)-bT)&2047;
          const c=(phase*(.58*X+1.72*Z)-cT)&2047,d0=(phase*(-2.4*X+1.85*Z)-dT)&2047;
          const e=(phase*(3.48*X+2.62*Z)-eT)&2047;
          const hei=.075*S[a]+.046*S[b0]+.030*S[c]+.019*S[d0]+.010*S[e];
          depthZ=(hei-eyeY)/ay;
          const distance=d/inv;
          const near=1-smooth((distance-1)*.0476),far=sat((distance-9)*.021);
          const j=ix(scrollX+X*12,scrollZ+Z*21), k=ix(65023-X*41-Z*29+time*6,65141+X*29-Z*41+time*11);
          const nx=(.03525*C[a]-.03956*C[b0]+.0174*C[c]-.0456*C[d0]+.0348*C[e]+dx[j]+dx[k]*.47)*(1-far*.83);
          const nz=(.04425*C[a]+.02346*C[b0]+.0516*C[c]+.03515*C[d0]+.0262*C[e]+dz[j]+dz[k]*.47)*(1-far*.83);
          const ndot=(ax*nx-ay+az*nz)*inv;
          const refl=(ax*lx+ay*ly+az*lz)*inv+2*ndot*(ly-nx*lx-nz*lz)/(1+nx*nx+nz*nz);
          const path=sat(1-(1-refl)*13);
          const flash=sat(1-(1-refl)*188);
          const spec=((solar?83:25)*path*path*path+flash*flash*(solar?245:147));
          const crest=sat(.50+hei*2.6+nz*1.4+field[j]*.31);
          const caustic=crest*crest*(.26+.74*near);
          const fresnel=1-sat(ndot),sqr=fresnel*fresnel;
          const glancing=sqr*sqr*.47;
          const density=field[j]*.48+field[k]*.52;
          const band=hei+density*.28;
          const foam=sat((band-.053)*12)*sat((.19-band)*17)*sat((density+dz[k]*.33-.044)*7)*(1-far)*.75;
          const mist=smooth((distance-54)*.0067);
          r=4+dusk*33+light*caustic*51+glancing*light*68;
          g=green+(20+79*light)*near+(26+59*light)*caustic+(46+105*light)*glancing;
          b=blue+(28+46*light)*near+(16+38*light)*caustic+(48+127*light)*glancing;
          r=mix(mix(r,cr,foam)+spec*lr,hr,mist);
          g=mix(mix(g,cg,foam)+spec*lg,hg,mist);
          b=mix(mix(b,cb,foam)+spec*lb,hb,mist);
        }
        line[x]=pack(r,g,b);depthLine[x]=depthZ;
      }
      // Reconstruct intermediate samples while testing every individual
      // pixel, so distant foliage and ropes retain their precise silhouettes.
      for(let y=Math.max(0,row-1);y<=row&&y<H;y++){
        const half=y!==row;
        let col=half?halfway(prev[0],line[0]):line[0],dep=half?(priorDepth[0]+depthLine[0])*.5:depthLine[0];
        for(let x=0,p=y*W;x<W;x+=2,p+=2){
          const next=half?halfway(prev[x+2],line[x+2]):line[x+2];
          const z=half?(priorDepth[x+2]+depthLine[x+2])*.5:depthLine[x+2],mid=(z+dep)*.5;
          if(depth[p]>dep){
            pixels[p]=depth[p]<dep+1.4?halfway(col,halfway(col,pixels[p])):col;
            depth[p]=dep;
          }
          if(x+1<W&&depth[p+1]>mid){
            const c=halfway(col,next);
            pixels[p+1]=depth[p+1]<mid+1.4?halfway(c,halfway(c,pixels[p+1])):c;
            depth[p+1]=mid;
          }
          dep=z;col=next;
        }
      }
      const spare=line,other=depthLine;line=prev;prev=spare;depthLine=priorDepth;priorDepth=other;
    }
  };
}
