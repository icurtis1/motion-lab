import {mobile} from 'motion-profile'
import {uv as panelUV,vec2,vec3,texture,uniform,mix,step} from 'three/tsl'
import * as T from 'three/webgpu'
import {timerRise,timerRight} from 'motion-holiday'

// One draw call per atlas. The physical clear coat reflects the same hall
// probes as the equipment, without a transparent pane or a refraction pass.
function atlas(scene,name,height=512){
 const canvas=document.createElement('canvas')
 canvas.width=1024;canvas.height=height
 const g=canvas.getContext('2d',{alpha:false})
 const map=new T.CanvasTexture(canvas)
 map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
 const glass=new T.MeshPhysicalMaterial({color:0x050e16,roughness:.24,metalness:.18,
  emissive:0xffffff,emissiveMap:map,emissiveIntensity:1.76,clearcoat:.69,clearcoatRoughness:.186})
 const geometry=new T.BufferGeometry(),panels=new T.Mesh(geometry,glass)
 const positions=[],normals=[],uv=[],indices=[],centers=[]
 panels.name=name
 function face(x,y,z,w,h,nx,nz,[u,v,s,t]){
  const start=positions.length/3
  const center=new T.Vector3(x,y,z)
  centers.push(new T.Sphere(center,Math.hypot(w,h)*.5))
  for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
   positions.push(x+nz*(a-.5)*w,y+(b-.5)*h,z-nx*(a-.5)*w)
   normals.push(nx,0,nz)
   uv.push((u+1+(s-2)*a)/1024,1-(v+1+(t-2)*(1-b))/height)
  }
  indices.push(start,start+1,start+2,start,start+2,start+3)
  return dy=>{
   if(center.y===y+dy)return
   center.y=y+dy
   const at=geometry.attributes.position
   for(let i=start;i<start+4;i++)at.setY(i,positions[3*i+1]+dy)
   at.needsUpdate=true
  }
 }
 function finish(draw,hz,range){
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.setIndex(indices)
  scene.add(panels)
  if(!draw)return panels
  let last=-Infinity
  return (time,camera,frustum,pos)=>{
   if(time-last<1/hz)return
   if(last>=0&&!centers.some(s=>camera.position.distanceToSquared(s.center)<range*range&&frustum.intersectsSphere(s)))return
   draw(time,pos);last=time;map.needsUpdate=true
  }
 }
 return {g,face,finish}
}

const dark='#040b11',orange='#ff822d',ice='#b2efff',mint='#58efcd',white='#e9faff'
const glyphs={
 U:[17,17,17,17,17,17,14],M:[17,27,21,21,17,17,17],F:[31,16,16,30,16,16,16],
 '4':[2,6,10,18,31,2,2],'.':[0,0,0,0,0,0,4],
 H:[17,17,17,31,17,17,17],G:[14,17,16,23,17,17,14],S:[15,16,16,14,1,1,30],V:[17,17,17,17,17,10,4],
 '0':[14,17,19,21,25,17,14],'1':[4,12,4,4,4,4,14],'2':[14,17,1,2,4,8,31],
 '5':[31,16,16,30,1,1,30],'6':[14,16,16,30,17,17,14],'7':[31,1,2,4,8,8,8],
 '8':[14,17,17,14,17,17,14],'9':[14,17,17,15,1,1,14],
 '3':[30,1,1,14,1,1,30],A:[14,17,17,31,17,17,17],C:[15,16,16,16,16,16,15],
 E:[31,16,16,30,16,16,31],I:[14,4,4,4,4,4,14],L:[16,16,16,16,16,16,31],
 N:[17,25,25,21,19,19,17],R:[30,17,17,30,20,18,17],T:[31,4,4,4,4,4,4],
 Y:[17,17,10,4,4,4,4],'/':[1,1,2,4,8,16,16],'°':[14,17,17,14,0,0,0]
}
function dots(g,text,x,y,step,color){
 g.fillStyle=color
 const size=step*.84
 for(let ch of text){
  const rows=glyphs[ch]
  if(rows)for(let j=0;j<7;j++)for(let i=0;i<5;i++){
   if(!(rows[j]&(16>>i)))continue
   g.beginPath();g.roundRect(x+i*step,y+j*step,size,size,step*.24);g.fill()
  }
  x+=step*(rows?6:2)
 }
}
function chevron(g,x,y,size,color){
 g.beginPath();g.moveTo(x,y-size);g.lineTo(x+size*.77,y);g.lineTo(x,y+size)
 g.strokeStyle=color;g.lineWidth=size*.44;g.stroke()
}
function signs(scene,world){
 const {g,face,finish}=atlas(scene,'Runway · gate and station LEDs',768)
 const lift=world.getObjectByName('Summit_lift')
 face(-25.53,3.526,-3.260,2.21,.554,0,1,[532,518,484,122])
 face(-22.943,3.604,-5.87,1.875,.428,1,0,[8,520,510,112])
 const carriage=face(-20.385,4.634,-7.477,1.154,.273,0,1,[8,646,592,114])
 const entry=[8,376,1008,128],incline=[432,8,576,168]
 const bay=[[-15.568,'CHARGING',[408,182,440,88]],[-8.334,'SERVICE',[408,276,440,88]]]
 for(const [x,,rect] of bay)face(x,.765,3.471,1.795,.366,0,-1,rect)
 const gates=[[-18,'01','SUMMIT'],[22,'03','GAUNTLET']]
 gates.forEach(([x],i)=>{
  for(const n of [-1,1])for(const z of [-2,2])
   face(x+n*.258,.83,z,.218,.482,n,0,[8+i*178,8,160,352])
 })
 face(-5.995,2.545,9.812,1.94,.255,0,-1,entry)
 face(14.815,.796,4.211,1.008,.297,0,-1,incline)
 face(14.815,.796,8.973,1.008,.297,0,1,incline)
 // Reuse the unlit emitter grid on all eight readers.
 const cell=document.createElement('canvas')
 cell.width=cell.height=6
 const c=cell.getContext('2d')
 c.fillStyle='#111d25';c.fillRect(1,1,3.9,3.9)
 const grid=g.createPattern(cell,'repeat')
 const paint=finish((t,p)=>{
  const phase=Math.floor(t*5)
  g.fillStyle=dark;g.fillRect(0,0,1024,768)
  g.fillStyle=grid;g.fillRect(0,0,1024,768)
  const level=Math.max(0,Math.min(1,1+lift.position.y/3.96))
  const docked=level>.995,accent=docked?mint:orange
  dots(g,'SUMMIT',36,535,11,white)
  for(let i=0;i<3;i++)chevron(g,446+i*23,574,17,i===phase%3?accent:'#415159')
  dots(g,'4',617,530,14,white)
  dots(g,'.',681,530,14,white)
  dots(g,'2',749,530,14,white)
  dots(g,'M',870,530,14,ice)
  for(let j=0;j<16;j++){
   g.fillStyle=j<Math.round(16*level)?accent:'#263943'
   g.fillRect(35+j*29,622,24,6)
   g.fillRect(555+j*28,631,23,5)
  }
  dots(g,'LIFT',35,662,11,white)
  dots(g,'/',315,662,11,accent)
  dots(g,'04',401,662,11,ice)
  for(let j=0;j<6;j++){
   g.fillStyle=j<Math.round(6*level)?accent:'#263943'
   g.fillRect(551,728-j*12,21,8)
  }
  gates.forEach(([x,num,title],i)=>{
   const active=Math.abs(p.x-x)<2.25&&Math.abs(p.z)<2.66
   const color=active?mint:orange
   g.save();g.translate(8+i*178,8)
   g.fillStyle=color;g.fillRect(17,22,126,8)
   g.font='bold 20px "Arial Narrow",sans-serif';g.textAlign='center'
   g.fillStyle=ice;g.fillText(title,80,72,134)
   dots(g,num,10,111,13,active?mint:white)
   for(let j=0;j<3;j++){
    g.save();g.translate(80,305-j*24);g.rotate(-Math.PI/2)
    chevron(g,0,0,23,j===(phase%3)?color:active?'#257d70':'#733614')
    g.restore()
   }
   g.restore()
  })
  const close=Math.hypot(p.x+5.995,p.z-9.81)<2.5
  dots(g,'ENTRY',66,399,12,white)
  dots(g,'/',491,399,12,orange)
  dots(g,'01',623,399,12,ice)
  for(let j=0;j<3;j++)chevron(g,840+j*46,439,27,j===phase%3?(close?mint:orange):'#773918')
  g.save();g.translate(incline[0],incline[1])
  dots(g,'INCLINE',23,30,8,white)
  dots(g,'20°',400,30,9,ice)
  const live=Math.abs(p.x-14.815)<4.24&&Math.abs(p.z-6.59)<2.38
  const cursor=live?Math.min(5,Math.max(0,Math.floor((p.y-.1)*4.97))):phase%6
  for(let j=0;j<6;j++){
   g.fillStyle=j<=cursor?(live?mint:orange):'#54301c'
   g.fillRect(24+j*89,134-j*5,78,12)
  }
  g.restore()
  // Use spare pixels on the existing gate atlas for the two bay panels.
  bay.forEach(([x,name,rect],index)=>{
   g.save();g.translate(rect[0],rect[1])
   const color=index?orange:mint
   g.strokeStyle=g.fillStyle=color
   if(index){
    g.lineWidth=8;g.lineCap='round'
    g.beginPath();g.arc(61,32,13,-.18,Math.PI*1.51);g.stroke()
    g.beginPath();g.moveTo(51,42);g.lineTo(36,57);g.stroke()
    g.beginPath();g.arc(32,61,6,0,Math.PI*2);g.lineWidth=5;g.stroke()
   }else{
    g.beginPath();g.moveTo(49,13);g.lineTo(25,49);g.lineTo(43,49)
    g.lineTo(36,76);g.lineTo(70,35);g.lineTo(49,35);g.lineTo(62,13);g.fill()
   }
   dots(g,name,index?105:85,23,6,white)
   const active=Math.hypot(p.x-x,p.z-3.6)<2.35
   for(let j=0;j<3;j++){
    g.fillStyle=active||j<=(phase>>1)%4?color:'#324754'
    g.fillRect(387+j*13,52-j*9,8,13+j*9)
   }
   g.restore()
  })
 },10,16)
 return (t,camera,frustum,pos)=>{
  carriage(lift.position.y)
  paint(t,camera,frustum,pos)
 }
}

function instruments(scene,world){
 let source
 world.traverse(o=>{if(o.isMesh&&o.material.name==='LCD • diagnostic atlas')source=o.material.map.image})
 if(!source)return ()=>{}
 const {g,face,finish}=atlas(scene,'Lab · diagnostic glass')
 const xs=[-16.52,-14.41,-12.30]
 xs.forEach((x,i)=>face(x,1.857,8.461,.902,.450,0,-1,[512*(i%2),256*(i>>1),512,256]))
 face(-9.141,1.59,9.026,1.012,.506,0,-1,[512,256,512,256])
 // Retain the original Blender artwork and type. Only repaint the data
 // fields, charge bars and live actuator traces.
 const base=document.createElement('canvas')
 base.width=1024;base.height=512
 const b=base.getContext('2d')
 b.imageSmoothingQuality='high'
 b.drawImage(source,0,0,source.width,source.height/2,0,0,1024,512)
 const bg='#081321',track='#213748',colors=[mint,orange,'#70c9fc']
 return finish((t,p)=>{
  g.drawImage(base,0,0)
  for(let i=0;i<3;i++){
   g.save();g.translate(512*(i%2),256*(i>>1));g.scale(.5,.5)
   const accent=colors[i],fill=[33,18,39][i]
   const scan=(t*(i===2?6:13)+i*8)%(fill+8)-4
   g.fillStyle=bg;g.fillRect(40,263,952,76);g.fillRect(274,412,172,63)
   for(let j=0;j<40;j++){
    g.fillStyle=j<fill?accent:track
    g.fillRect(48+j*23.4,275,17,55)
    if(j<fill){
     g.fillStyle='rgba(2,12,21,.26)';g.fillRect(48+j*23.4,275,17,55)
     g.fillStyle='rgba(244,255,255,'+(.88*Math.exp(-.28*(j-scan)**2))+')'
     g.fillRect(48+j*23.4,275,17,55)
    }
   }
   g.fillStyle=white;g.font='bold 39px "Arial Narrow",sans-serif'
   g.fillText(([8.6,3.9,1.2][i]+.14*Math.sin(1.6*t+i)+.07*Math.sin(3*t)).toFixed(1)+' A',287,460)
   g.fillStyle=colors[i];g.globalAlpha=.68+.32*Math.sin(3*t+i)
   g.beginPath();g.arc(762,36,8,0,Math.PI*2);g.fill()
   g.restore()
  }
  g.save();g.translate(512,256);g.scale(.5,.5)
  g.fillStyle=bg;g.fillRect(442,172,560,316);g.fillRect(165,190,260,280)
  g.fillStyle=track
  for(let j=0;j<=8;j++)g.fillRect(470+j*63,210,2,234)
  for(let j=0;j<=4;j++)g.fillRect(470,210+j*58,506,2)
  for(let j=0;j<5;j++){
   const y=208+j*57
   g.fillStyle=track;g.fillRect(173,y,228,16)
   g.fillStyle=j===1?orange:colors[2];g.fillRect(173,y,[118,175,133,52,49][j]+37*Math.sin(t*2.6+j),16)
  }
  for(let j=0;j<2;j++){
   g.strokeStyle=j?mint:colors[2];g.lineWidth=5;g.beginPath()
   for(let k=0;k<=168;k++){
    const x=k/168,w=37*x-4*t+j*4
    const y=325+Math.sin(w)*(56+26*Math.cos(x*7-2*t))+13*Math.cos(63*x-4*t)
    g.lineTo(470+504*x,y)
   }
   g.stroke()
  }
  g.restore()
 },12,11)
}
// The Observation side clock uses one immutable strip of LED glyphs.
// Slide only the digit UVs. The glass and all the unlit cells stay put.
function sessionClock(scene){
 const {g,face,finish}=atlas(scene,'Observation · elapsed time',128)
 const h=110,w=570
 const normal=-2.978,z=-7.261+timerRight,width=2.389
 // Centre each emitter on the same lattice as its unlit cell.
 g.fillStyle=dark;g.fillRect(0,0,1024,128)
 g.fillStyle='#11212b'
 function cells(x,y,w,h,pitch){
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
   g.beginPath();g.roundRect(x+i*pitch,y+j*pitch,pitch*.84,pitch*.84,pitch*.24);g.fill()
  }
 }
 cells(7,10,13,11,8)
 cells(161,11,1,9,10)
 cells(971,11,1,9,10)
 dots(g,'07',15,26,8,white)
 g.fillStyle='#46616c';g.fillRect(121,19,2.5,72)
 const strip=(x,n,u)=>face(normal,2.215+timerRise,z+width*((x+n/2)/w-.5),width*n/w,.474,-1,0,[u-1,-1,n+2,h+2])
 strip(0,140,0);strip(560,10,150)
 // Padded atlas columns prevent bright dots bleeding across at distance.
 for(let i=0;i<10;i++){
  const x=180+i*80
  g.fillStyle='#11212b';cells(x+6,11,5,9,10)
  dots(g,String(i),x+6,21,10,orange)
 }
 for(const y of [30,70]){
  g.fillStyle=orange;g.beginPath();g.roundRect(161,y+1,8,8,2);g.fill()
 }
 strip(260,30,150)
 g.fillStyle=orange;g.beginPath();g.roundRect(971,81,8,8,2);g.fill()
 const cols=[140,200,290,350,440,500]
 for(const x of cols)strip(x,60,180)
 strip(410,30,960)
 const mesh=finish()
 mesh.geometry.computeBoundingSphere()
 const uv=mesh.geometry.getAttribute('uv')
 uv.setUsage(T.DynamicDrawUsage)
 let prior=-1
 const slots=[-1,-1,-1,-1,-1,-1,-1]
 function glyph(i,n){
  if(slots[i]===n)return
  slots[i]=n
  const u=i===6?(n?150:960):180+n*80
  const end=u+(i===6?30:60)
  const a=4*(3+i)
  uv.setX(a,u/1024);uv.setX(a+1,end/1024);uv.setX(a+2,end/1024);uv.setX(a+3,u/1024)
 }
 return (seconds,camera,frustum)=>{
  if(camera.position.x>=normal||!frustum.intersectsSphere(mesh.geometry.boundingSphere))return
  // MM:SS.cc for the first hour, then HH:MM:SS.
  const hours=seconds>=3600
  const t=Math.floor(seconds*(hours?1:100))
  if(t===prior)return
  prior=t
  const span=hours?60:100
  const a=Math.floor(t/(60*span))%100,b=Math.floor(t/span)%60,d=t%span
  glyph(0,Math.floor(a/10));glyph(1,a%10)
  glyph(2,Math.floor(b/10));glyph(3,b%10)
  glyph(4,Math.floor(d/10));glyph(5,d%10);glyph(6,Number(hours))
  uv.needsUpdate=true
 }
}

export function screens(scene,world){
 const clock=sessionClock(scene)
 const button=world.children[0].children.find(o=>o.userData.name==='Walk • Button')
 const wallSigns=wayfinding(scene,button.userData),panels=receivers(scene,button.userData)
 const signsTick=signs(scene,world),readouts=instruments(scene,world)
 const frustum=new T.Frustum(),projection=new T.Matrix4()
 let time=0
 return (dt,camera,pos,elapsed)=>{
  time+=dt
  panels();wallSigns(dt,time)
  camera.updateMatrixWorld()
  frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem)
  clock(elapsed??time,camera,frustum)
  signsTick(time,camera,frustum,pos)
  readouts(time,camera,frustum,pos)
 }
}
// Flush wayfinding panels share one static pixel matrix and a single draw.
function wayfinding(scene,button){
 const canvas=document.createElement('canvas')
 canvas.width=mobile?1024:2048;canvas.height=mobile?576:1152
 const c=canvas.getContext('2d',{alpha:false})
 if(mobile)c.scale(.5,.5)
 c.fillStyle='#03090e';c.fillRect(0,0,2048,1152)
 for(const [i,name] of ['MOTION LAB','INCLINE','ACTIVATED','PRESS BUTTON'].entries()){
  c.save();c.translate(0,i*288)
  const text=(s,x,size,color,space,font)=>{
   c.font='bold '+size+'px '+font
   c.letterSpacing=space+'px'
   c.fillStyle=color;c.textAlign='center';c.textBaseline='middle'
   c.fillText(s,x,150)
  }
  if(i===2){
   c.strokeStyle='#49ffc3';c.lineCap='square';c.lineJoin='round';c.lineWidth=30
   c.beginPath();c.moveTo(146,140);c.lineTo(197,185);c.lineTo(279,95);c.stroke()
  }else c.fillStyle='#ff6217'
  if(i!==2)for(let j=0;j<3;j++){
   const x=113+j*62
   c.beginPath();c.moveTo(x,195);c.lineTo(x+47,93);c.lineTo(x+94,93);c.lineTo(x+47,195);c.fill()
  }
  text(name,993,i===3?118:138,i===2?'#74ffce':i===3?'#ff9966':'#edf6f8',i===3?8:12,'Arial, sans-serif')
  c.fillStyle='#536977';c.fillRect(1614,94,4,100)
  text('02 '+(i===1?'C':'B'),1787,86,'#9fc4cf',2,'Menlo,monospace')
  c.fillStyle=i===2?'#42cc9a':'#2e4952'
  c.fillRect(106,251,1836,6)
  c.restore()
 }
 // The subpixel grid resolves up close and mipmaps into an even light at range.
 c.fillStyle='rgba(0,0,0,.58)'
 for(let y=0;y<1152;y+=4)c.fillRect(0,y,2048,1)
 for(let x=0;x<2048;x+=4)c.fillRect(x,0,1,1152)
 const panel=new T.CanvasTexture(canvas)
 panel.colorSpace=T.SRGBColorSpace;panel.anisotropy=8
 // Keep the sign artwork on the GPU. A travelling highlight passes over
 // the slashes, then follows the baseline. Only the 02 B panel responds.
 const material=new T.MeshStandardNodeMaterial({color:0x111921,metalness:.32,roughness:.54,envMapIntensity:.39})
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
 const coords=panelUV(),x=coords.x,y=coords.y.mul(4).fract()
 const progress=uniform(0),phase=uniform(0),ready=uniform(0),placed=uniform(0)
 const court=step(.75,coords.y)
 const active=court.mul(progress.mul(1.12).sub(x).smoothstep(0,.12))
 const regular=texture(panel,coords.sub(vec2(0,court.mul(ready).mul(.75)))).rgb
 const engaged=texture(panel,coords.sub(vec2(0,.5))).rgb
 // The three orange logo strokes light up from left to right.
 const badge=x.mul(2048).sub(y.mul(133)).sub(70).div(62).floor()
 const lit=step(badge.add(.5),placed).mul(step(0,badge)).mul(court).mul(step(.17,x).oneMinus()).mul(regular.r.smoothstep(.16,.6))
 const signal=mix(mix(regular,vec3(.07,1,.52),lit),engaged,active)
 const lead=phase.add(court.mul(.41)).fract().mul(1.55).sub(.16)
 const slash=x.add(y.mul(.065)).sub(lead).abs().smoothstep(0,.052).oneMinus().mul(step(.18,x).oneMinus())
 const trim=y.sub(.118).abs().smoothstep(.009,.02).oneMinus().mul(step(.052,x)).mul(step(.948,x).oneMinus())
 const sweep=lead.sub(x).abs().smoothstep(.006,.11).oneMinus().mul(trim)
 const edge=progress.mul(1.12).sub(.06).sub(x).abs().smoothstep(.005,.048).oneMinus().mul(court)
 const glow=reduced?signal:signal.mul(slash.mul(2).add(1)).add(sweep.mul(vec3(.93,.27,.035)).mul(active.oneMinus())).add(edge.mul(vec3(.04,.35,.22)))
 material.emissiveNode=glow.mul(2.35)
 const pos=[],uv=[],index=[]
 for(const [r,x] of [5.3335,12].entries()){
  const n=pos.length/3
  for(const [k,[w,h,z]] of [[2.996,.419,9.996],[2.996,.419,9.903],[2.978,.401,9.885],[2.947,.37,9.885],[2.939,.362,9.894]].entries()){
   for(const [j,[a,b]] of [[0,0],[1,0],[1,1],[0,1]].entries()){
    pos.push(x+(1-2*a)*w,1.912+(2*b-1)*h,z);uv.push(.004,.5)
    const start=n+k*4,i=start+j,next=start+(j+1)%4
    if(k)index.push(i-4,next-4,next,i-4,next,i)
   }
  }
  const f=pos.length/3
  for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
   pos.push(x+(1-2*a)*2.939,1.912+(2*b-1)*.362,9.894)
   uv.push(a,1-(r+1-b)/4)
  }
  index.push(f,f+1,f+2,f,f+2,f+3)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geo.setIndex(index);geo.computeVertexNormals()
 const mesh=new T.Mesh(geo,material)
 mesh.name='South • station LEDs';mesh.castShadow=mesh.receiveShadow=true;scene.add(mesh)
 return (dt,t)=>{
  phase.value=t/4.4
  placed.value=button.count
  ready.value=placed.value===3?1:0
  progress.value=button.complete?Math.min(1,progress.value+(reduced?1:dt*2.3)):0
 }
}

// These shallow inserts share one draw, one static atlas and the same
// bearing surface as the mat. Only a change in occupancy rewrites UVs.
function receivers(scene,button){
 const atlas=document.createElement('canvas')
 atlas.width=mobile?512:1024;atlas.height=mobile?256:512
 const c=atlas.getContext('2d',{alpha:false})
 if(mobile)c.scale(.5,.5)
 for(let state=0;state<2;state++){
  c.save();c.translate(512*state,0);c.lineJoin='round'
  const led=state?'#30ff9b':'#ff821e'
  function frame(inset,corner,color){
   const a=inset,b=512-inset,r=corner
   c.beginPath();c.moveTo(a+r,a);c.lineTo(b-r,a);c.lineTo(b,a+r);c.lineTo(b,b-r)
   c.lineTo(b-r,b);c.lineTo(a+r,b);c.lineTo(a,b-r);c.lineTo(a,a+r);c.closePath()
   c.fillStyle=color;c.fill()
  }
  c.fillStyle='#101922';c.fillRect(0,0,512,512)
  frame(6,39,'#8395a0');frame(12,35,'#293744')
  frame(17,33,'#09131b');frame(45,21,'#667b83')
  frame(48,18,'#14222b');frame(56,15,'#263d49')
  c.fillStyle='#1c303b'
  for(let y=65;y<451;y+=8)for(let x=65;x<451;x+=8)c.fillRect(x,y,3,3)
  c.translate(256,256)
  function line(points,color,width){
   c.beginPath()
   for(const [x,y] of points)c.lineTo(x,y)
   c.strokeStyle=color;c.lineWidth=width;c.stroke()
  }
  for(let j=0;j<4;j++){
   c.rotate(Math.PI/2)
   const corner=[[-225,-125],[-225,-200],[-200,-225],[-125,-225]]
   c.shadowBlur=12;c.shadowColor=led
   line(corner,led,15)
   if(state)line([[-120,-225],[120,-225]],led,13)
   c.shadowBlur=0
   if(!state){
    line([[-111,-225],[111,-225]],'#4f6068',5)
    line([[-28,-225],[28,-225]],led,9)
   }
   for(let u=-197;u<=-129;u+=5){
    line([[u,-232],[u,-218]],'#00000048',1)
    line([[-232,u],[-218,u]],'#00000048',1)
   }
   c.fillStyle='#101921';c.beginPath();c.arc(-178,-178,10,0,Math.PI*2);c.fill()
   c.fillStyle='#697b85';c.beginPath();c.arc(-178,-178,7,0,Math.PI*2);c.fill()
   line([[-181,-178],[-175,-178]],'#1e2931',4)
  }
  if(state)line([[-77,1],[-26,52],[73,-56]],led,20)
  else{
   const ink='#d5ebef'
   line([[0,-85],[73,-44],[73,40],[0,83],[-73,40],[-73,-44],[0,-85]],ink,12)
   line([[-73,-44],[0,-2],[73,-44]],ink,12)
   line([[0,-2],[0,83]],ink,12)
  }
  c.restore()
 }
 const art=new T.CanvasTexture(atlas)
 art.colorSpace=T.SRGBColorSpace;art.anisotropy=8
 const m=new T.MeshStandardNodeMaterial({map:art,roughness:.56,metalness:.23,envMapIntensity:.52,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
 const sample=texture(art).rgb
 m.emissiveNode=sample.mul(sample.r.max(sample.g).smoothstep(.44,.9)).mul(1.55)
 const v=[],indices=[],rim=[[46,0],[0,46],[0,466],[46,512],[466,512],[512,466],[512,46],[466,0]]
 for(const p of button.panels){
  const i=v.length/3
  for(const [x,y] of rim)v.push(p.x+(256-x)*1.22/512,.0575,p.z+(256-y)*1.22/512)
  for(let j=1;j<7;j++)indices.push(i,i+j,i+j+1)
 }
 const g=new T.BufferGeometry(),uv=new T.BufferAttribute(new Float32Array(v.length*2/3),2)
 g.setAttribute('position',new T.Float32BufferAttribute(v,3))
 g.setAttribute('uv',uv);g.setIndex(indices);g.computeVertexNormals()
 const mesh=new T.Mesh(g,m)
 mesh.name='Button court • receivers';mesh.receiveShadow=true;scene.add(mesh)
 let last=-1
 return ()=>{
  if(button.covered===last)return
  last=button.covered
  let k=0
  for(const p of button.panels)for(const [u,v] of rim)
   uv.setXY(k++,((p.lit?512:0)+1+u*510/512)/1024,1-(1+v*510/512)/512)
  uv.needsUpdate=true
 }
}
