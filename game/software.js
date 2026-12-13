import * as T from 'three/webgpu'
import {createBackground} from './softsea.js'
import {daylight} from './sea.js'
// A depth-buffered textured fallback for browsers with hardware acceleration
// disabled. It shares all game meshes, animation and camera data with WebGPU.
export function software(){
 const domElement=document.createElement('canvas'),ctx=domElement.getContext('2d',{alpha:false})
 const textures=new WeakMap(),sea=createBackground(),frustum=new T.Frustum(),mat=new T.Matrix4(),norm=new T.Matrix3()
 let w,h,image,rgba,depth,verts=new Float32Array(9*60000),sx,sy,light,illum,sky
 const white={buf:new Uint32Array([0xffffffff]),w:1,h:1}
 function tex(map){
   if(!map)return white
   if(textures.has(map))return textures.get(map)
   const img=map.image
   if(!img?.width)return white
   const temp=document.createElement('canvas');temp.width=img.width;temp.height=img.height
   const c=temp.getContext('2d');c.drawImage(img,0,0)
   const entry={buf:new Uint32Array(c.getImageData(0,0,img.width,img.height).data.buffer),w:img.width,h:img.height}
   textures.set(map,entry);return entry
 }
 function setSize(width,height){
   w=domElement.width=width;h=domElement.height=height
   image=ctx.createImageData(w,h);rgba=new Uint32Array(image.data.buffer)
   depth=new Float32Array(w*h)
 }
 function tri(i,j,k,map,alpha){
   const v=verts,ax=v[i],ay=v[i+1],bx=v[j],by=v[j+1],cx=v[k],cy=v[k+1]
   const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),x1=Math.min(w-1,Math.floor(Math.max(ax,bx,cx)))
   if(x0>x1)return
   const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy))),y1=Math.min(h-1,Math.floor(Math.max(ay,by,cy)))
   if(y0>y1)return
   const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);if(Math.abs(det)<.0001)return
   const rx=(cy-ay)/det,ry=(ax-cx)/det,tx=(ay-by)/det,ty=(bx-ax)/det
   const za=v[i+2],zb=v[j+2]-za,zc=v[k+2]-za
   const ua=v[i+3],ub=v[j+3]-ua,uc=v[k+3]-ua
   const va=v[i+4],vb=v[j+4]-va,vc=v[k+4]-va
   const ca=(v[i+5]+v[j+5]+v[k+5])/3,cb=(v[i+6]+v[j+6]+v[k+6])/3,cc=(v[i+7]+v[j+7]+v[k+7])/3
   const fog=Math.max(0,Math.min(.85,(1/za-14)*.0085)),l=1-fog
   const fr=sky.r*fog,fg=sky.g*fog,fb=sky.b*fog
   const tw=map.w,th=map.h,b=map.buf
   const large=(x1-x0)*(y1-y0)>400
   // Clip large projected faces to each scan line before stepping the UVs.
   const ux=bx-ax,uy=by-ay,vx=cx-ax,vy=cy-ay,wx=cx-bx,wy=cy-by
   for(let y=y0;y<=y1;y++){
     let start=x0,end=x1
     if(large){
       const ab=(y-ay)/uy,ac=(y-ay)/vy,bc=(y-by)/wy
       let left=1e9,right=-1e9
       if(ab>=0&&ab<=1)left=right=ax+ux*ab
       if(ac>=0&&ac<=1){const x=ax+vx*ac;left=Math.min(x,left);right=Math.max(x,right)}
       if(bc>=0&&bc<=1){const x=bx+wx*bc;left=Math.min(x,left);right=Math.max(x,right)}
       start=Math.max(start,Math.floor(left));end=Math.min(end,Math.ceil(right))
     }
     let r=(start-ax)*rx+(y-ay)*ry,t=(start-ax)*tx+(y-ay)*ty,base=y*w+start
     for(let x=start;x<=end;x++,r+=rx,t+=tx,base++){
       if(r<-.00001||t<-.00001||r+t>1.00001)continue
       const z=1/(za+zb*r+zc*t)
       if(z>depth[base])continue
       const u=(ua+ub*r+uc*t)*z,q=(va+vb*r+vc*t)*z
       const pixel=b[Math.min(tw-1,Math.max(0,u*tw|0))+tw*Math.min(th-1,Math.max(0,(1-q)*th|0))]
       if((pixel>>>24)<50)continue
       let red=Math.min(255,(pixel&255)*ca*l+fr),green=Math.min(255,((pixel>>8)&255)*cb*l+fg),blue=Math.min(255,((pixel>>16)&255)*cc*l+fb)
       if(alpha<1){
         const before=rgba[base]
         red=red*alpha+(before&255)*(1-alpha)
         green=green*alpha+((before>>8)&255)*(1-alpha)
         blue=blue*alpha+((before>>16)&255)*(1-alpha)
       }
       depth[base]=z;rgba[base]=0xff000000|(red|0)|((green|0)<<8)|((blue|0)<<16)
     }
   }
 }
 function project(i){
   const v=verts,iz=1/v[i+2]
   v[i]=w*.5+sx*v[i]*iz;v[i+1]=h*.5-sy*v[i+1]*iz
   v[i+2]=iz;v[i+3]*=iz;v[i+4]*=iz
 }
 function clip(a,b,c,base,map,alpha){
   const v=verts,ids=[a,b,c],out=[]
   for(let i=0;i<3;i++){
     const from=ids[i],to=ids[(i+1)%3],inside=v[from+2]>=.035
     if(inside){for(let m=0;m<8;m++)v[base+m]=v[from+m];out.push(base);base+=9}
     if(inside!==(v[to+2]>=.035)){
       const s=(.035-v[from+2])/(v[to+2]-v[from+2])
       for(let m=0;m<8;m++)v[base+m]=v[from+m]+s*(v[to+m]-v[from+m])
       out.push(base);base+=9
     }
   }
   for(const i of out)project(i)
   for(let i=2;i<out.length;i++)tri(out[0],out[i-1],out[i],map,alpha)
 }
 function paint(o,cam){
   const g=o.geometry,m=o.material,attr=g.attributes,p=attr.position.array,uv=attr.uv?.array,colors=m.vertexColors&&attr.color?.array,normal=attr.normal?.array
   const buf=tex(m.map),index=g.index?.array,size=attr.position.count,ntris=index?.length||size,base=size*9
   if(verts.length<base+100)verts=new Float32Array(base+100)
   const v=verts,e=mat.multiplyMatrices(cam.matrixWorldInverse,o.matrixWorld).elements,d=norm.getNormalMatrix(o.matrixWorld).elements
   const color=m.color||{r:1,g:1,b:1}
   const rr=color.r,gg=color.g,bb=color.b
   const dx=light.x*d[0]+light.y*d[1]+light.z*d[2],dy=light.x*d[3]+light.y*d[4]+light.z*d[5],dz=light.x*d[6]+light.y*d[7]+light.z*d[8]
   let behind=false
   for(let i=0,j=0,k=0;i<size;i++,j+=3,k+=9){
     const x=p[j],y=p[j+1],z=p[j+2]
     v[k]=e[0]*x+e[4]*y+e[8]*z+e[12]
     v[k+1]=e[1]*x+e[5]*y+e[9]*z+e[13]
     v[k+2]=-(e[2]*x+e[6]*y+e[10]*z+e[14])
     if(v[k+2]<.035)behind=true
     v[k+3]=uv?uv[i*2]:0;v[k+4]=uv?uv[i*2+1]:0
     const f=normal?dx*normal[j]+dy*normal[j+1]+dz*normal[j+2]:1
     const len=normal?Math.hypot(d[0]*normal[j]+d[3]*normal[j+1]+d[6]*normal[j+2],d[1]*normal[j]+d[4]*normal[j+1]+d[7]*normal[j+2],d[2]*normal[j]+d[5]*normal[j+1]+d[8]*normal[j+2]):1
     const lambert=m.isMeshBasicMaterial?1:(.65+.54*Math.max(0,f/(len||1)))*illum
     v[k+5]=Math.sqrt((colors?colors[j]:1)*rr)*lambert
     v[k+6]=Math.sqrt((colors?colors[j+1]:1)*gg)*lambert
     v[k+7]=Math.sqrt((colors?colors[j+2]:1)*bb)*(lambert+(1-illum)*.22)
   }
   if(behind){
     for(let i=0;i<ntris;i+=3){
       const a=(index?index[i]:i)*9,b=(index?index[i+1]:i+1)*9,c=(index?index[i+2]:i+2)*9
       const min=Math.min(v[a+2],v[b+2],v[c+2])
       if(min<.035&&Math.max(v[a+2],v[b+2],v[c+2])>=.035)clip(a,b,c,base,buf,m.opacity)
     }
   }
   for(let i=0;i<base;i+=9){
     if(v[i+2]<.035){v[i+8]=1;continue}
     v[i+8]=0;project(i)
   }
   for(let i=0;i<ntris;i+=3){
     const a=(index?index[i]:i)*9,b=(index?index[i+1]:i+1)*9,c=(index?index[i+2]:i+2)*9
     if(!behind||!(v[a+8]||v[b+8]||v[c+8]))tri(a,b,c,buf,m.opacity)
   }
 }
 const tmp=new T.Vector3()
 function render(scene,cam,time,day){
   depth.fill(Infinity);rgba.fill(0xff604000)
   const sunlight=daylight(day)
   light=sunlight.sun;illum=.39+.62*sunlight.strength
   sky={r:Math.sqrt(sunlight.horizon.r)*255,g:Math.sqrt(sunlight.horizon.g)*255,b:Math.sqrt(sunlight.horizon.b)*255}
   scene.updateMatrixWorld(true);cam.updateMatrixWorld(true)
   sx=cam.projectionMatrix.elements[0]*w/2;sy=cam.projectionMatrix.elements[5]*h/2
   frustum.setFromProjectionMatrix(mat.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
   const transparent=[],lines=[]
   scene.traverseVisible(o=>{
     if(o.isLine)lines.push(o)
     if(!o.isMesh||o.frustumCulled&&!frustum.intersectsObject(o))return
     if(o.material.transparent){transparent.push(o);return}
     paint(o,cam)
   })
   sea(rgba,depth,w,h,cam,time,day)
   for(const o of transparent)paint(o,cam)
   ctx.putImageData(image,0,0)
   ctx.strokeStyle='#ffd593';ctx.lineWidth=1.5
   for(const o of lines){
     ctx.beginPath()
     const p=o.geometry.attributes.position
     for(let i=0;i<p.count;i++){
       tmp.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld).project(cam)
       if(tmp.z<1)ctx.lineTo(w*(.5+.5*tmp.x),h*(.5-.5*tmp.y))
     }
     ctx.stroke()
   }
 }
 return {domElement,setSize,render,backend:{cpu:true},shadowMap:{},dispose(){}}
}
