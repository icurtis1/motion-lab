import * as T from 'three/webgpu'

const {abs,atan2,exp,hypot,PI}=Math
const {clamp}=T.MathUtils
const Y=new T.Vector3(0,1,0),X=new T.Vector3(1,0,0)
const idle=new T.Color(0x59ffbc).multiplyScalar(2.4)
const locked=new T.Color(0xff701b).multiplyScalar(5.6)

// The rear leads are baked into the hall's rubber mesh. Match its low-poly
// vertices once against the 13 sections of each cubic in Runway/tracking.py.
// Only the first two controls move with the socket. The wall ends stay fixed.
function leads(level,units){
 const hall=level.children.find(g=>g.userData.name?.startsWith('Envelope and services'))
 // The rubber finish is also used on unrelated parts of the building.
 const socket=new T.Vector3(.097,-.014,-.211).applyMatrix4(units[0].head)
 const probe=new T.Vector3()
 const wire=hall?.children.find(o=>{
  if(!o.material?.name.endsWith(' / EPDM'))return false
  const pos=o.geometry.attributes.position
  for(let i=0;i<pos.count;i++)if(probe.fromBufferAttribute(pos,i).distanceToSquared(socket)<.014**2)return true
  return false
 })
 const p=wire?.geometry.attributes.position
 if(!p)return
 const v=new T.Vector3(),offset=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3()
 for(const unit of units){
  const {pivot,home,face}=unit,sections=[],points=[]
  for(const sign of [-1,1]){
   const end=new T.Vector3(.074*sign*face,-.137,-.333*face)
   const bend=end.clone().add(new T.Vector3(.142*sign*face,.116,.086*face))
   a.set(.097*sign,-.014,-.211);b.set(.132*sign,-.014,-.369)
   for(let j=0;j<=13;j++){
    const t=j/13,s=1-t
    const local=a.clone().multiplyScalar(s*s*s).addScaledVector(b,3*t*s*s)
    const origin=local.clone().applyQuaternion(home)
    const point=origin.clone().addScaledVector(bend,3*t*t*s).addScaledVector(end,t*t*t).add(pivot)
    sections.push({local,origin,point})
   }
  }
  for(let i=0;i<p.count;i++){
   v.fromBufferAttribute(p,i)
   if(v.distanceToSquared(pivot)>.25)continue
   let best=.014**2,nearest
   for(const q of sections){
    const d=q.point.distanceToSquared(v)
    if(d<best){best=d;nearest=q}
   }
   if(nearest)points.push({i,base:v.clone().sub(nearest.origin),local:nearest.local})
  }
  unit.flex=rotation=>{
   for(const {i,base,local} of points){
    offset.copy(local).applyQuaternion(rotation).add(base)
    p.setXYZ(i,offset.x,offset.y,offset.z)
   }
  }
 }
 wire.userData.motionMargin=.43
 return p
}

// Damped servo with a bounded angular speed. Work in the wall's local
// frame so the opposite row can cross world yaw ±pi without spinning.
function drive(axis,target,rate,speed,dt){
 const error=axis.angle-target
 if(abs(error)<.00005&&abs(axis.v)<.0005){
  if(!error)return false
  axis.angle=target;axis.v=0
 }else{
  const decay=exp(-rate*dt),push=(axis.v+rate*error)*dt
  axis.v=clamp((axis.v-rate*push)*decay,-speed,speed)
  axis.angle+=clamp((error+push)*decay-error,-speed*dt,speed*dt)
 }
 return true
}
function motor(angle){return {angle,home:angle,target:angle,v:0}}

// All material groups share two transforms per station. Keep the original
// instance draws and the existing LED lens. No additional scene cameras.
export function trackingRail(world){
 const level=world.children[0]
 const find=part=>level.children.find(g=>g.userData.name?.startsWith('Tracking ')&&g.userData.name.includes(part))
 const sensors=find('stereo head'),forks=find('tilt cradle')
 if(!sensors||!forks)return
 const heads=sensors.children,cradles=forks.children
 const lamp=heads.find(o=>o.material.name==='Signal • battery')
 const count=heads[0]?.count
 const meshes=[...heads,...cradles]
 if(!count||meshes.some(o=>!o.isInstancedMesh||o.count!==count))return
 const units=[],rot=new T.Quaternion(),tilt=new T.Quaternion(),size=new T.Vector3(.64,.64,.64)
 for(let i=0;i<count;i++){
  const head=new T.Matrix4(),cradle=new T.Matrix4()
  heads[0].getMatrixAt(i,head);cradles[0].getMatrixAt(i,cradle)
  const pivot=new T.Vector3().setFromMatrixPosition(head)
  if(pivot.distanceToSquared(new T.Vector3().setFromMatrixPosition(cradle))>.000001)return
  const face=cradle.elements[10]>0?1:-1
  const home=new T.Quaternion().setFromRotationMatrix(head)
  const pan=motor(atan2(face*cradle.elements[8],face*cradle.elements[10]))
  const pitch=motor(atan2(-head.elements[9],head.elements[5]))
  const variant=(i*17%23)/23
  units.push({pivot,face,head,cradle,home,pan,pitch,variant,hold:0,led:0,dirty:true,
   box:new T.Box3().setFromCenterAndSize(pivot,size)})
 }
 // The exported batches have identical ordering within each moving part.
 const headBuffer=heads[0].instanceMatrix,forkBuffer=cradles[0].instanceMatrix
 for(const o of heads)o.instanceMatrix=headBuffer
 for(const o of cradles)o.instanceMatrix=forkBuffer
 for(const o of meshes)o.frustumCulled=false
 if(lamp){
  lamp.material=new T.MeshBasicMaterial()
  lamp.castShadow=lamp.receiveShadow=false
  for(let i=0;i<count;i++)lamp.setColorAt(i,idle)
 }
 const wires=leads(level,units),color=new T.Color()
 const previous=new T.Vector3(),velocity=new T.Vector3(),sample=new T.Vector3()
 function step(dt,pos,pilot){
  sample.subVectors(pos,previous)
  if(sample.lengthSq()>1)velocity.setScalar(0)
  else velocity.lerp(sample.multiplyScalar(1/Math.max(.001,dt)),1-exp(-12*dt))
  previous.copy(pos)
  const leadX=clamp(velocity.x*.155,-.85,.85),leadZ=clamp(velocity.z*.155,-.85,.85)
  const height=pos.y+(pilot===1?.54:pilot===2?.85:.81)
  let flexed=false
  for(const u of units){
   const {pivot,face,pan,pitch,variant}=u
   const x=pos.x-pivot.x,depth=(pos.z-pivot.z)*face
   // Enter slightly ahead of the runner. A wider release zone prevents
   // chatter when standing on a bay boundary. Hold the last bearing briefly.
   const reach=5.5+.55*variant+(u.hold?.65:0)
   if(depth>(u.hold?-.1:.14)&&depth<(u.hold?11.9:11.3)&&abs(x+.46*leadX)<reach){
    const tx=(x+leadX)*face,tz=Math.max(.36,depth+leadZ*face)
    pan.target=clamp(atan2(tx,tz),-1.12,1.12)
    pitch.target=clamp(atan2(pivot.y-height,hypot(tx,tz)),-.56,1.045)
    u.hold=.31+.26*variant
   }else if(u.hold){
    u.hold=Math.max(0,u.hold-dt)
    if(!u.hold){pan.target=pan.home;pitch.target=pitch.home}
   }else if(pan.angle===pan.home&&pitch.angle===pitch.home&&!u.led)continue
   const rate=u.hold?10.7+2.8*variant:5.25+variant
   const turned=drive(pan,pan.target,rate,u.hold?2.55:1.18,dt)
   const tilted=drive(pitch,pitch.target,rate*1.11,u.hold?1.95:.93,dt)
   if(turned||tilted){
    rot.setFromAxisAngle(Y,pan.angle+(face<0?PI:0))
    u.cradle.makeRotationFromQuaternion(rot).setPosition(pivot)
    rot.multiply(tilt.setFromAxisAngle(X,pitch.angle))
    u.head.makeRotationFromQuaternion(rot).setPosition(pivot)
    u.flex?.(rot);flexed=true;u.dirty=true
   }
   const next=clamp(u.led+dt*(u.hold?6:-3.7),0,1)
   if(next!==u.led){u.led=next;u.dirty=true}
  }
  if(flexed&&wires)wires.needsUpdate=true
 }
 // Compact the same visible stations for every finish. Continue to update
 // moving units when the player stops turning the view.
 function present(sees,changed){
  let n=0,mask=0,upload=false
  for(const u of units){
   if(changed)u.mask=(sees(u.box)?2:0)|(sees(u.shadow)?4:0)
   if(!u.mask){u.slot=-1;continue}
   mask|=u.mask
   if(u.dirty||u.slot!==n){
    u.head.toArray(headBuffer.array,16*n)
    u.cradle.toArray(forkBuffer.array,16*n)
    lamp?.setColorAt(n,color.copy(idle).lerp(locked,u.led))
    u.dirty=false;u.slot=n;upload=true
   }
   n++
  }
  if(changed)for(const o of meshes){o.layers.mask=o===lamp?mask&2:mask;o.count=n}
  if(upload){
   headBuffer.needsUpdate=forkBuffer.needsUpdate=true
   if(lamp)lamp.instanceColor.needsUpdate=true
  }
 }
 return {units,step,present,sensors,forks}
}
