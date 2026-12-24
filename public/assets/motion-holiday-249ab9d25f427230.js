import * as T from 'three/webgpu'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mobile} from 'motion-profile'

// Disable the entire installation, including its solid volumes, after the holiday.
export const christmas=true
export const timerRise=christmas?1.16:0
// +Z is right as seen from the Slalom lane facing Observation.
export const timerRight=christmas?.30:0
export const timerPosts=christmas?[-8.27+timerRight,-6.25+timerRight]:[]

// The three finishes of the timer housing are batched into the gallery
// mesh in hall coordinates by timing_cabinet in detail.py. Lift just those
// islands before splitting visibility cells. The intake below stays put.
function raiseClock(level){
 const group=level.children.find(o=>o.userData.name==='Walk • Gallery fittings')
 if(!group||group.userData.raised)return
 group.traverse(o=>{
  if(!o.isMesh||!/(EPDM|Galv|Enamel)$/.test(o.material.name))return
  const g=o.geometry,p=g.attributes.position
  const back=o.material.name.endsWith('Enamel')?-2.94:-2.71
  let moved=false
  for(let i=0;i<p.count;i++){
   const y=p.getY(i)
   if(y<1.90||y>2.53||p.getX(i)<-3||p.getX(i)>back||p.getZ(i)<-8.56||p.getZ(i)>-5.93)continue
   p.setXYZ(i,p.getX(i),y+timerRise,p.getZ(i)+timerRight);moved=true
  }
  if(moved){p.needsUpdate=true;g.computeBoundingBox();g.computeBoundingSphere()}
 })
 group.userData.raised=true
}
const {PI,sin,cos,min,max,sqrt,abs}=Math
const V=(...xyz)=>new T.Vector3(...xyz)
const up=V(0,1,0)
const color=hex=>new T.Color(hex)
export function holidaySet(level){
 if(!christmas)return null
 raiseClock(level)
 const tree=V(-4.08,0,-7.91)
 const gifts=[
  ['Frog 09',-4.825,-7.48,-1.29,.368,.298,.346,0x88b738,0xfff1cf],
  ['Pip 07',-4.51,-6.93,-.96,.48,.398,.427,0xfa5914,0xfff3d9],
  ['Racer 02',-3.64,-6.91,-.64,.416,.265,.361,0xc51024,0xffbf50]
 ].map(([name,x,z,yaw,w,h,d,paper,ribbon])=>{
  const home=V(x,0,z),rest=new T.Quaternion().setFromAxisAngle(up,yaw)
  const mesh=new T.Group()
  mesh.name='Parcel · '+name
  mesh.position.copy(home);mesh.quaternion.copy(rest)
  return {name,home,rest,mesh,pos:home.clone(),w,h,d,paper,ribbon,present:true}
 })
 const crown=[[.56,.73],[1.07,.58],[1.53,.431],[1.94,.306],[2.32,.164],[2.6,.135]].map(([h,r])=>new T.Sphere(V(tree.x,h,tree.z),r))
 function resolve(p,r){
  const dx=p.x-tree.x,dz=p.z-tree.z,dist=Math.hypot(dx,dz)
  const clearance=r+max(.13,.735-max(0,p.y-.43)*.302)
  if(dist<clearance&&p.y<2.74){
   p.x=tree.x+(dist?dx/dist:0)*clearance;p.z=tree.z+(dist?dz/dist:1)*clearance
  }
  // A parcel pinched between a wall and the robot still has a solid core.
  for(const g of gifts){
   if(p.y>g.pos.y+g.h-.02)continue
   const x=p.x-g.pos.x,z=p.z-g.pos.z,sq=x*x+z*z
   const radius=min(g.w,g.d)*.5+.132
   if(sq<radius*radius){
    const k=radius/sqrt(sq||1)
    p.x=g.pos.x+x*k;p.z=g.pos.z+(sq?z*k:radius)
   }
  }
 }
 function occlude(lens){
  for(const s of crown)lens.sphere(s.center,s.radius)
  for(const {pos:p,w,h,d} of gifts){
   const s=.55*max(w,d)
   lens.box(p.x-s,p.y,p.z-s,p.x+s,p.y+h+.05,p.z+s)
  }
 }
 return {tree,gifts,resolve,occlude}
}

// Build one indexed surface per finish, with local paint in the vertices.
// The boxes and their bows, paper, lids and tags travel as one piece each.
class Batch{
 p=[];n=[];c=[];uv=[];ind=[]
 vertex(v,n,c,u=.99,t=.99){
  this.p.push(v.x,v.y,v.z);this.n.push(n.x,n.y,n.z)
  this.c.push(c.r,c.g,c.b);this.uv.push(u,t)
 }
 add(g,tint,uv,transform){
  const a=this.p.length/3,v=V(),n=V()
  const {position:p,normal:q,uv:st}=g.attributes
  for(let i=0;i<p.count;i++){
   const u=uv?uv[0]+st.getX(i)*uv[2]:.99,t=uv?uv[1]+st.getY(i)*uv[3]:.99
   v.fromBufferAttribute(p,i);n.fromBufferAttribute(q,i)
   // Ornaments reuse a unit mesh. All transforms here have uniform scale.
   if(transform){v.applyMatrix4(transform);n.transformDirection(transform)}
   this.vertex(v,n,tint,u,t)
  }
  if(g.index)for(const i of g.index.array)this.ind.push(a+i)
  else for(let i=0;i<p.count;i++)this.ind.push(a+i)
 }
 quad(i){this.ind.push(i,i+1,i+2,i+1,i+3,i+2)}
 box(w,h,d,x,y,z,tint,bevel=.004,uv){
  const geo=bevel&&(!mobile||bevel>=.003)?new RoundedBoxGeometry(w,h,d,1,bevel):new T.BoxGeometry(w,h,d)
  this.add(geo.translate(x,y,z),tint,uv)
 }
 finish(root,name,material,shadow=true){
  const g=new T.BufferGeometry()
  for(const [id,a,n] of [['position',this.p,3],['normal',this.n,3],['color',this.c,3],['uv',this.uv,2]])
   g.setAttribute(id,new T.Float32BufferAttribute(a,n))
  g.setIndex(this.ind)
  const m=new T.Mesh(g,material)
  m.name=name;m.castShadow=shadow;m.receiveShadow=true
  root.add(m);return m
 }
}
function texture(w,h,paint){
 const canvas=document.createElement('canvas')
 canvas.width=w;canvas.height=h
 paint(canvas.getContext('2d'))
 const t=new T.CanvasTexture(canvas)
 t.colorSpace=T.SRGBColorSpace;t.anisotropy=mobile?2:4
 return t
}
function parcels(scene,gifts){
 const atlasSize=mobile?256:512
 const map=texture(atlasSize,atlasSize,g=>{
  g.scale(atlasSize/512,atlasSize/512)
  g.fillStyle='#fff';g.fillRect(0,0,512,512)
  for(let j=0;j<13;j++)for(let i=0;i<11;i++){
   const x=47*i+(j%2)*21,y=303+j*17
   g.fillStyle='#e2d9cf'
   if((j+i)%3===0){
    for(let k=0;k<3;k++){g.beginPath();g.moveTo(x+k*5,y+3);g.lineTo(x+k*5+3,y-3);g.lineTo(x+k*5+6,y-3);g.lineTo(x+k*5+3,y+3);g.fill()}
   }else{g.beginPath();g.arc(x,y,1.5,0,PI*2);g.fill()}
  }
  for(const [i,b] of gifts.entries()){
   const y=i*97+8
   g.fillStyle='#fffaea';g.fillRect(0,y,476,91)
   g.fillStyle='#182838';g.font='bold 69px "DIN Condensed", Impact, sans-serif'
   g.textAlign='center';g.textBaseline='middle'
   g.fillText(b.name.toUpperCase(),257,y+51,340)
   g.fillStyle='#ff6926'
   for(let j=0;j<3;j++){
    g.beginPath();g.moveTo(16+j*19,y+60);g.lineTo(29+j*19,y+31)
    g.lineTo(42+j*19,y+31);g.lineTo(29+j*19,y+60);g.fill()
   }
  }
 })
 const finish=new T.MeshStandardMaterial({map,vertexColors:true,roughness:.405,metalness:.11,side:T.DoubleSide})
 for(const [i,b] of gifts.entries()){
  const {mesh,w,h,d}=b,B=new Batch(),paper=color(b.paper),ribbon=color(b.ribbon)
  const wrap=[.015,.018,.97,.377],dim=paper.clone().multiplyScalar(.72)
  B.box(w-.009,h-.048,d-.009,0,h/2-.024,0,paper,.007,wrap)
  B.box(w-.007,.009,d-.007,0,h-.048,0,dim,.003)
  B.box(w,.048,d,0,h-.024,0,paper,.005,wrap)
  const width=w*.132
  for(const k of [-1,1]){
   B.box(width,h-.047,.003,0,(h-.047)/2,k*(d/2-.003),ribbon,.001)
   B.box(.003,h-.047,width,k*(w/2-.003),(h-.047)/2,0,ribbon,.001)
   B.box(width,.05,.004,0,h-.024,k*d/2,ribbon,.001)
   B.box(.004,.05,width,k*w/2,h-.024,0,ribbon,.001)
  }
  B.box(width,.004,d,0,h+.002,0,ribbon,.001)
  B.box(w,.004,width,0,h+.003,0,ribbon,.001)
  // Folded satin loops. Lay a narrow highlight along the curved selvage.
  for(const k of [-1,1]){
   const rot=.22+i*.14,scale=w/.45
   const segments=mobile?12:24
   for(let j=0;j<=segments;j++){
    const a=j*PI/segments,u=sin(a),x=k*.134*u,z=k*.011*u
    const y=.022+.026*u+.026*sin(2*a)
    const q=V(-.026*cos(a)-.052*cos(2*a),k*.134*cos(a),0).normalize().applyAxisAngle(up,rot)
    for(const s of [-1,1]){
     const p=V(x,y,z+.021*s).multiplyScalar(scale).applyAxisAngle(up,rot)
     p.y+=h+.007
     B.vertex(p,q,ribbon.clone().multiplyScalar(.93+.18*u))
    }
    if(j)B.quad(B.p.length/3-4)
   }
   for(let j=0;j<=8;j++){
    const a=j/8
    const q=V(0,-k,.416*k*cos(PI*a)).normalize()
    for(const s of [-1,1])B.vertex(V(k*(.069*a+.021*s),h+.008+.018*sin(PI*a),.136*a-.008*s*k),q,ribbon)
    if(j)B.quad(B.p.length/3-4)
   }
  }
  B.box(.052,.046,.055,0,h+.029,0,ribbon,.012)
  const wt=min(.278,w*.68),ht=wt*.206
  const z=d/2+.006
  B.box(wt+.006,ht+.007,.006,0,h*.49,z,color(0x916944),.003)
  B.add(new T.PlaneGeometry(wt,ht).translate(0,h*.49,z+.0036),color(0xffffff),[.003,1-(i*97+98)/512,.922,89/512])
  B.finish(mesh,b.name+' · wrapped',finish)
  scene.add(mesh)
 }
}

// Paint a single spruce spray, with a woody midrib, secondary stems and
// tapered needles. Cross and fan those sprays along each bent branch.
function needles(rand){
 const w=mobile?192:320
 return texture(w,w*2,g=>{
  g.scale(w/320,w/320)
  function twig(x,y,a,len,thick){
   const dx=sin(a),dy=-cos(a),s=thick?1:.82
   g.strokeStyle=thick?'#736240':'#75805a'
   g.lineWidth=thick?5:2.7
   g.beginPath();g.moveTo(x,y);g.lineTo(x+dx*len,y+dy*len);g.stroke()
   for(let i=0,n=Math.floor(len*.62);i<n;i++){
    const f=i/n,sign=i%2?1:-1
    const t=(.15+.85*f)*len
    const b=a+sign*(.32+rand()*.83)*(.52+.63*(1-f))
    const l=s*(28+27*rand())*(1-.41*f)
    const h=1.8+rand()*2.8,px=x+dx*t,py=y+dy*t
    const u=sin(b),v=-cos(b)
    const k=.5+rand()*.49+.13*f
    g.fillStyle='rgb('+Math.round(k*130)+','+Math.round(k*183)+','+Math.round(k*139)+')'
    g.beginPath();g.moveTo(px-h*v,py+h*u);g.lineTo(px+l*u,py+l*v)
    g.lineTo(px+h*v,py-h*u);g.closePath();g.fill()
   }
  }
  twig(160,638,0,605,true)
  for(let j=0;j<15;j++)for(const sign of [-1,1]){
   const f=j/15,angle=sign*(.58+rand()*.42)*(1-.33*f)
   twig(160,614-j*35-rand()*12,angle,(139+rand()*19)*(1-.48*f),false)
  }
 })
}
function fir(root,rand){
 const sprays=new Batch(),wood=new Batch(),trim=new Batch(),lights=[]
 const rings=mobile?15:24
 const radial=(a,d,h)=>V(cos(a)*d,h,sin(a)*d)
 const reach=h=>.797*Math.pow(max(.012,(2.50-h)/2.30),.782)
 // Record real attachment points on each spray. Pick a free tip close
 // to each design position, rather than floating ornaments on a cone.
 const tips=[]
 function pin(start,dir,t){
  const p=start.clone().addScaledVector(dir,t)
  p.y+=dir.length()*.097*t*(2*t-1)
  if(p.y<2.38&&Math.hypot(p.x,p.z)>reach(p.y)*.72)tips.push(p)
 }

 function spray(p,v,width,roll,shade){
  const length=v.length(),dir=v.clone().divideScalar(length)
  const l=V().crossVectors(dir,up).normalize().applyAxisAngle(dir,roll)
  const n=V().crossVectors(l,dir).normalize()
  const tint=color(0x8bd4ba).multiplyScalar(shade)
  for(let j=0;j<3;j++){
   const t=j*.5
   const mid=p.clone().addScaledVector(v,t)
   mid.y+=length*.097*(t*t*2-t)
   for(const k of [-1,1]){
    const u=mid.clone().addScaledVector(l,k*width*(j===2?.39:.5))
    u.y=min(u.y,2.417)
    const normal=n.clone().addScaledVector(l,k*.38).addScaledVector(dir,.42*t).normalize()
    sprays.vertex(u,normal,tint.clone().multiplyScalar(.39+t*.89),(k+1)/2,t)
   }
   if(j)sprays.quad(sprays.p.length/3-4)
  }
 }
 function branch(a,h,r){
  const len=r*(.87+.16*rand()),bend=(rand()-.5)*.09
  const point=t=>radial(a+bend*t,t*len,h+len*(.13-.36*t+.20*t*t))
  const tone=.73+rand()*.32
  const count=max(2,Math.round((mobile?4.75:7)*len))
  for(let j=0;j<count;j++){
   const t=.09+.78*j/count
   const centre=point(t)
   for(const k of [-1,1]){
    const l=(.34+.18*rand())*len*(1-.37*t)
    const s=radial(a+k*(.44+rand()*.72),l,l*(rand()*.38-.17))
    spray(centre,s,l*((mobile?.69:.58)+.21*rand()),(rand()-.5)*1.2,tone*(.62+.51*t))
    if(t>.37)pin(centre,s,.87)
    if(j%(mobile?3:2)===0)spray(centre,radial(a+k*.5,l*.72,l*.48),l*.59,k*.99,tone)
   }
   const stem=point(t+.44)
   spray(centre,stem.sub(centre),len*.29,rand()-.5,tone*.85)
  }
  const tip=point(.65)
  const dir=radial(a,len*.39,len*(.025+rand()*.14))
  spray(tip,dir,len*.255,.04,tone*1.14)
  spray(tip,dir,len*.201,1.49,tone)
  pin(tip,dir,.953)
 }
 for(let i=0;i<rings;i++){
  const h=.205+2.121*i/(rings-1),r=reach(h)
  const count=Math.round(5+r*(mobile?12:15))
  for(let j=0;j<count;j++){
   const angle=i*2.4+PI*2*(j+rand()*.31)/count
   branch(angle,h+(rand()-.5)*.07,r)
  }
 }
 // Overlapping upright sprays cover the trunk. The taper ends under
 // the socket, clear of the two lower points of the brass star.
 for(let j=0;j<85;j++){
  const t=j/84,h=1.56+.729*t
  spray(V(0,h,0),radial(j*2.4,.156-.116*t,.26-.146*t),.175-.101*t,rand()-.5,.72+rand()*.31)
 }
 const leaf=needles(rand)
 const foliage=sprays.finish(root,'Nordmann fir · sprays',new T.MeshStandardMaterial({
  map:leaf,alphaTest:.31,side:T.DoubleSide,vertexColors:true,roughness:.89
 }),!mobile)
 foliage.material.shadowSide=T.DoubleSide
 const brass=color(0xe6ae5c),iron=color(0x233343)
 function drum(top,bottom,y,height,tint){
  wood.add(new T.CylinderGeometry(top,bottom,height,32).translate(0,y,0),tint)
 }
 drum(.015,.074,1.182,2.295,color(0x654329))
 drum(.223,.296,.082,.15,iron)
 drum(.312,.314,.028,.033,color(0x111a20))
 drum(.304,.306,.068,.018,color(0xee591a))
 drum(.24,.24,.155,.018,brass)
 wood.finish(root,'Stand · brushed metal',new T.MeshStandardMaterial({vertexColors:true,metalness:.43,roughness:.45}))
 const baubles=[0xff5c0c,0xfffaf0,0xf57318,0xc8d8e5,0xff620d,0xfff9ef,0xc2d4e7]
 const orb=new T.SphereGeometry(1,mobile?9:14,mobile?6:9)
 const cap=new T.CylinderGeometry(.010,.013,.015,mobile?5:8)
 const placement=new T.Matrix4()
 const occupied=[]
 function mount(target,drop,radius){
  let best=-1,score=.26**2
  for(let j=0;j<tips.length;j++){
   const p=tips[j]
   if(!p)continue
   const d=target.distanceToSquared(p)
   if(d>=score)continue
   let free=true
   for(const b of occupied){
    if((p.x-b.x)**2+(p.y-drop-b.y)**2+(p.z-b.z)**2<(b.r+radius)**2){free=false;break}
   }
   if(free){score=d;best=j}
  }
  if(best<0)return null
  const p=tips[best];tips[best]=null
  occupied.push({x:p.x,y:p.y-drop,z:p.z,r:radius})
  return p
 }
 for(let i=0;i<60;i++){
  const t=i/60,h=.318+1.956*t+rand()*.043,a=i*2.4+rand()*.28
  const radius=(.043+rand()*.024)*(1-.4*t)
  const drop=radius+.026+rand()*.012
  const tip=mount(radial(a,reach(h)*1.045,h+drop),drop,radius+.034)
  if(!tip)continue
  const p=tip.clone();p.y-=drop
  trim.add(orb,color(baubles[i%7]),null,placement.makeScale(radius,radius,radius).setPosition(p))
  trim.add(cap,brass,null,placement.makeTranslation(p.x,p.y+radius+.004,p.z))
  const link=drop-radius-.009
  trim.add(new T.CylinderGeometry(.0013,.0013,link+.005,5).translate(p.x,tip.y-link/2,p.z),brass)
 }
 // Feed the cable inside the boughs. Only the green sockets emerge.
 const socket=new T.CylinderGeometry(.0064,.008,.015,mobile?4:6)
 const green=color(0x193321)
 let previous
 for(let i=0;i<=480;i++){
  const t=i/480,a=t*PI*16,h=.26+2.04*t+.033*cos(a*2+.3)
  const target=radial(a,reach(h)*1.01,h)
  if(previous&&target.distanceToSquared(previous)<(mobile?.138:.11)**2)continue
  previous=target
  const p=mount(target,0,.045)
  if(!p)continue
  const axis=radial(a,.85,.18+rand()*.82).normalize()
  const q=new T.Quaternion().setFromUnitVectors(up,axis)
  const base=p.clone().addScaledVector(axis,.004)
  trim.add(socket,green,null,placement.makeRotationFromQuaternion(q).setPosition(base))
  lights.push({p:p.clone().addScaledVector(axis,.02),q,phase:rand()*6.28})
 }
 // Tint just the needles nearest a lens once, in local coordinates.
 // This catches the warm spill without an overlay or extra light passes.
 const {position:xyz,color:rgb}=foliage.geometry.attributes
 const v=V()
 const bands=Array.from({length:28},()=>[])
 for(const {p} of lights){
  const b=Math.floor(p.y*10)
  for(let j=max(0,b-1);j<=b+1;j++)bands[j].push(p)
 }
 for(let i=0;i<xyz.count;i++){
  v.fromBufferAttribute(xyz,i)
  let d=.01
  for(const p of bands[Math.floor(v.y*10)]||[])d=min(d,v.distanceToSquared(p))
  if(d>=.01)continue
  const amount=.94*(1-d*100)**3
  rgb.setXYZ(i,rgb.getX(i)+amount,rgb.getY(i)+amount*.51,rgb.getZ(i)+amount*.17)
 }
 trim.finish(root,'Enamel and silver baubles',new T.MeshStandardMaterial({vertexColors:true,roughness:.235,metalness:.49}),false)
 return lights
}

// Pressed brass front and back, with a rolled rim, a crimp seam and
// a tapered socket around the leader. Reflections come from the hall.
function topper(root){
 const apex=2.604,star=new Batch()
 const gold=color(0xffcf76),edge=color(0xffe2a2),seam=color(0xb67c39)
 const centre=V(0,apex,0)
 const ring=(i,r,z)=>{
  const a=i*PI/5,d=(i%2?.092:.201)*r
  return V(sin(a)*d,cos(a)*d,z).applyAxisAngle(up,-1.02).add(centre)
 }
 function face(a,b,c,tint){
  const n=T.Triangle.getNormal(a,b,c,V())
  for(const p of [a,b,c]){
   star.ind.push(star.p.length/3);star.vertex(p,n,tint)
  }
 }
 for(const side of [-1,1]){
  const layers=[[1,0,seam],[1,.004,edge],[.967,.008,gold],[.905,.008,edge],[.884,.005,seam],[.846,.011,gold]]
  for(let i=0;i<10;i++){
   const j=i+side
   for(let k=1;k<layers.length;k++){
    const [r,z,tint]=layers[k-1],[s,d]=layers[k]
    const a=ring(i,r,z*side),b=ring(j,r,z*side)
    const c=ring(i,s,d*side),e=ring(j,s,d*side)
    face(a,c,b,tint);face(b,c,e,tint)
   }
   face(ring(i,.846,.011*side),ring(0,0,.065*side),ring(j,.846,.011*side),gold)
  }
 }
 star.add(new T.CylinderGeometry(.014,.028,.139,18).translate(0,apex-.154,0),gold)
 for(let j=0;j<4;j++){
  const r=.0285-j*.0013
  star.add(new T.CylinderGeometry(r,r,.004,18).translate(0,apex-.218+j*.012,0),edge)
 }
 star.finish(root,'Star · folded brass',new T.MeshStandardMaterial({vertexColors:true,metalness:.78,roughness:.244}),false)
}
function lighting(root,lights){
 topper(root)
 // One instanced draw for solid frosted lenses. Only one RGB triple per
 // bulb needs updating. The glass darkens toward the socket.
 const bulb=new T.IcosahedronGeometry(1,mobile?0:1)
 const vertex=bulb.attributes.position
 const gradient=new T.BufferAttribute(new Float32Array(vertex.count*3),3)
 for(let i=0;i<vertex.count;i++){
  const t=vertex.getY(i),v=1-.76*max(0,-t)**2
  gradient.setXYZ(i,v,v**1.28,v**1.53)
 }
 bulb.setAttribute('color',gradient)
 bulb.scale(.0088,.012,.0088)
 const light=new T.InstancedMesh(bulb,new T.MeshBasicMaterial({vertexColors:true}),lights.length)
 const matrix=new T.Matrix4(),tint=color(0xffffff)
 for(const [i,{p,q}] of lights.entries()){
  light.setMatrixAt(i,matrix.makeRotationFromQuaternion(q).setPosition(p))
  light.setColorAt(i,tint)
 }
 light.name='Fairy lights · frosted lenses'
 light.instanceColor.setUsage(T.DynamicDrawUsage)
 root.add(light)
 const still=matchMedia('(prefers-reduced-motion: reduce)').matches
 let last=-1
 return (time,camera)=>{
  if(last>=0&&(still||time-last<(mobile?.15:.083)||camera.position.distanceToSquared(root.position)>(mobile?144:400)))return
  for(let i=0;i<lights.length;i++){
   const {phase}=lights[i]
   const l=2.65+.32*sin(phase+time*1.65)+1.36*max(0,sin(time*1.83+phase*7))**8
   light.setColorAt(i,tint.setRGB(l,l*(.735+phase*.011),l*.484))
  }
  light.instanceColor.needsUpdate=true;last=time
 }
}

function clockSupports(scene){
 const stand=new Batch(),iron=color(0x26303b),silver=color(0x9da6ac)
 for(const z of timerPosts){
  stand.box(.095,.96,.091,-2.80,2.686,z,iron)
  stand.box(.17,.098,.163,-2.78,2.412,z,iron)
  stand.box(.154,.141,.146,-2.80,3.066,z,iron)
  stand.box(.156,.009,.148,-2.80,3.03,z,silver,.001)
  for(const [x,y] of [[-2.868,2.411],[-2.88,3.067]]){
   stand.add(new T.CylinderGeometry(.012,.012,.009,6).rotateZ(PI/2).translate(x,y,z),silver)
  }
 }
 stand.finish(scene,'Timer · pedestal brackets',new T.MeshStandardMaterial({vertexColors:true,roughness:.38,metalness:.51}),false)
}
export function decorate(scene,camera,set){
 if(!set)return
 const root=new T.Group()
 root.name='Christmas Eve · Observation'
 root.position.copy(set.tree);scene.add(root)
 // Seed the layout so the same ornaments stay in place across editions.
 let seed=24707
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
 const bulbs=fir(root,rand)
 const illuminate=lighting(root,bulbs)
 clockSupports(scene)
 parcels(scene,set.gifts)
 // Contact under the lower skirt of branches.
 const map=texture(128,128,g=>{
  const f=g.createRadialGradient(64,64,0,64,64,64)
  f.addColorStop(0,'#141312f5');f.addColorStop(.31,'#181615de')
  f.addColorStop(.56,'#14191894');f.addColorStop(.78,'#151b1b3a');f.addColorStop(1,'#151b1b00')
  g.fillStyle=f;g.fillRect(0,0,128,128)
 })
 const pool=new T.Mesh(new T.PlaneGeometry(1.87,1.87),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}))
 pool.rotation.x=-PI/2;pool.position.y=.0025;root.add(pool)
 illuminate(0,camera)
 return t=>illuminate(t,camera)
}
