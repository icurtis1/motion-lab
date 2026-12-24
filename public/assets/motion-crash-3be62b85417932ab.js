import * as T from 'three/webgpu'
import R from '@dimforge/rapier3d-compat'
import {links} from 'motion-foam'

// Metres, Y up. The smaller tray under the orange climb is part of the
// same installation. The liner is the actual top face of the blue base.
const {abs,min,max,sqrt}=Math
const bottom=.147,dt=1/60
function inside(x,z){
 return (x>24.43&&x<37.07&&z> -4.44&&z<5.55)||
  (x>26.835&&x<31.375&&z> -8.09&&z< -4.72)
}

export function crashPit(level){
 const blocks=[],batches=[],live=new Set(),spills=new Set()
 const matrix=new T.Matrix4(),point=new T.Vector3(),rot=new T.Quaternion(),scale=new T.Vector3()
 for(const mesh of level.children){
  if(!mesh.isInstancedMesh||!mesh.userData.name?.startsWith('Crash foam'))continue
  const batch={mesh,home:mesh.instanceMatrix.array.slice(),dirty:false}
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.geometry.computeBoundingBox()
  const size=mesh.geometry.boundingBox.getSize(point).x
  batches.push(batch)
  for(let i=0;i<mesh.count;i++){
   mesh.getMatrixAt(i,matrix)
   matrix.decompose(point,rot,scale)
   if(!inside(point.x,point.z)||abs(scale.x-1)>.001)throw Error('Check Gauntlet block placement')
   blocks.push({batch,i,home:point.clone(),pos:point.clone(),rest:rot.clone(),sample:point.clone(),half:size*.5,body:null})
  }
 }
 if(blocks.length!==777)throw Error('Incomplete Gauntlet foam bed')
 const last=new T.Vector3(),windowCentre=new T.Vector3()
 let world,parts,elapsed=0,steps=0,quiet=0,sleeping=true,heading=0,still=0
 function start(player){
  world=new R.World({x:0,y:-9.81,z:0})
  world.timestep=dt
  world.numSolverIterations=5
  const slab=(x,y,z,w,h,d,pitch=0)=>{
   const c=R.ColliderDesc.cuboid(w*.5,h*.5,d*.5).setTranslation(x,y,z)
    .setFriction(.68).setCollisionGroups(0x00040001)
   if(pitch)c.setRotation({x:0,y:0,z:Math.sin(pitch/2),w:Math.cos(pitch/2)})
   world.createCollider(c)
  }
  // Surrounding concrete and the rear hall wall also catch ejected blocks.
  slab(0,-.2,0,80,.4,21)
  slab(38.04,2,.5,.32,4,20)
  for(const z of [-9.24,10.21])slab(30,2,z,16,4,.34)
  slab(30.771,.073,.56,13.17,.148,10.43)
  slab(29.105,.073,-6.47,4.976,.148,3.47)
  // Split the west cushion around the one-metre jump entrance.
  slab(24.29,.32,-4.282,.285,.64,.736)
  slab(24.29,.1545,-3.417,.31,.309,.994)
  slab(24.29,.32,1.425,.285,.64,8.69)
  slab(37.21,.32,.56,.285,.64,10.42)
  for(const z of [-4.58,5.696])slab(30.77,.32,z,13.19,.64,.284)
  for(const x of [26.717,31.493])slab(x,.284,-6.465,.235,.568,3.69)
  slab(29.105,.284,-8.202,4.98,.568,.22)
  slab(29.105,2.083,-6.475,5.6,.2,3.65,.449)
  // Column shoes, diagonal bracing, landing undersides, piston bases
  // and the chute wedge follow the clearances of the saved pile.
  for(const z of [-5.375,-7.575])slab(28.426,.80,z,.42,1.60,.42)
  for(const x of [28.863,32.641])for(const z of [-4.07,2.04])slab(x,1.5,z,.632,3,.632)
  for(const [x,z] of [[28.514,4.115],[30.584,4.514],[32.735,4.038]])
   world.createCollider(R.ColliderDesc.cylinder(.79,.754).setTranslation(x,.79,z).setCollisionGroups(0x00040001))
  slab(35.54,.61,4.38,3.50,1.22,3.20)
  slab(25.985,1.06,1.79,1.48,2.12,2.64)
  slab(25.986,1.92,4.274,3.01,.39,2.39)
  for(const [x,zs,span] of [[25.985,[.135,-2.165],2.45],[35.542,[.135,-2.165,-2.86],2.45],[25.986,[5.092,3.456],2.254]]){
   for(const z of zs){
    slab(x,1.15,z,span,1.93,.20)
    for(const d of [-1,1])slab(x+d*span/2,1.24,z,.52,2.48,.52)
   }
  }
  // Park distant blocks as solid neighbours of the awake pile. A block
  // promoted to dynamic keeps its own orientation, mass and collider.
  for(const b of blocks){
   const p=b.pos
   b.body=world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(p.x,p.y,p.z)
    .setRotation(b.rest).setLinearDamping(1.08).setAngularDamping(2.1))
   const r=.024,u=b.half-r-.004
   world.createCollider(R.ColliderDesc.roundCuboid(u,u,u,r).setFriction(.64)
    .setRestitution(.055).setMass(.39*(b.half/.173)**3).setCollisionGroups(0x00010007),b.body)
  }
  bind(player)
  windowCentre.setScalar(Infinity)
 }
 function bind(player){
  parts=links(player,world,parts)
  for(const link of parts)link.collider.setActiveEvents(R.ActiveEvents.NONE)
 }
 function sync(place){
  for(const link of parts){
   const {bone,offset,rigid}=link
   point.copy(offset).applyMatrix4(bone.matrixWorld)
   rot.setFromRotationMatrix(bone.matrixWorld).normalize()
   if(place){rigid.setTranslation(point,true);rigid.setRotation(rot,true)}
   rigid.setNextKinematicTranslation(point)
   rigid.setNextKinematicRotation(rot)
  }
 }
 function updateWindow(p){
  if(windowCentre.distanceToSquared(p)<.0324)return
  windowCentre.copy(p)
  for(const b of blocks){
   const dx=p.x-b.pos.x,dz=p.z-b.pos.z,d2=dx*dx+dz*dz
   if(d2<1.66*1.66&&p.y<2&&!live.has(b)){
    b.body.setBodyType(R.RigidBodyType.Dynamic,true)
    b.body.sleep()
    live.add(b)
   }else if(d2>2.28*2.28&&live.has(b)&&b.body.isSleeping()){
    b.body.setBodyType(R.RigidBodyType.Fixed,false)
    live.delete(b)
   }
  }
 }
 function step(h,player){
  const root=player.root,p=root.position
  const near=p.y<1.92&&((p.x>23.78&&p.x<37.65&&p.z> -5.02&&p.z<6.12)||
    (p.x>26.2&&p.x<31.97&&p.z> -8.65&&p.z< -4.2))
  if(world&&parts.avatar!==player.crew?.active){
   bind(player)
   sync(true)
   last.setScalar(Infinity)
  }
  if(sleeping){
   if(!near){
    let close=false
    for(const b of spills)if(b.pos.distanceToSquared(p)<1.65){close=true;break}
    if(!close)return
   }
   if(!world)start(player)
   else if(last.distanceToSquared(p)<.000004&&abs(heading-root.rotation.y)<.012)return
   quiet=0;sleeping=false
  }
  elapsed+=h
  if(elapsed+1e-9<dt)return
  elapsed-=dt
  updateWindow(p)
  const delta=last.distanceToSquared(p)
  still=delta<.00000016&&abs(heading-root.rotation.y)<.002?still+dt:0
  // Stop feeding submillimetre idle sway back into a packed contact.
  if(still<.42)sync(steps===0||delta>.09)
  last.copy(p);heading=root.rotation.y
  world.step();steps++
  let peak=0,drift=0
  for(const b of live){
   const body=b.body
   if(body.isSleeping()){
    if(b.pos.distanceToSquared(p)>2.28*2.28){
     body.setBodyType(R.RigidBodyType.Fixed,false)
     live.delete(b)
    }
    continue
   }
   const q=body.translation(),v=body.linvel(),w=body.angvel()
   const speed=v.x*v.x+v.y*v.y+v.z*v.z,spin=w.x*w.x+w.y*w.y+w.z*w.z
   peak=max(peak,speed+.015*spin)
   // Limited rebound of compressible foam against kinematic shoes.
   if(still>.42&&speed<.36&&spin<12){
    body.setLinvel(point.copy(v).multiplyScalar(.74),false)
    body.setAngvel(point.copy(w).multiplyScalar(.67),false)
   }
   if(speed>8.41||v.y>2.05){
    const f=min(1,2.9/sqrt(speed))
    v.x*=f;v.z*=f;v.y=min(2.05,v.y*f)
    body.setLinvel(v,false)
   }
   if(spin>182.25)body.setAngvel(point.copy(w).setLength(13.5),false)
   const tray=inside(q.x,q.z)
   if(tray)spills.delete(b)
   else spills.add(b)
   const minimum=(tray?bottom:0)+b.half-.009
   if(q.y<minimum){
    q.y=minimum
    body.setTranslation(q,false)
    if(v.y<0){v.y=0;body.setLinvel(v,false)}
   }
   // Measure actual travel as well as velocity. Compressed blocks can
   // exchange opposing impulses forever after motion has died away.
   if(steps%18===0){
    drift=max(drift,b.sample.distanceToSquared(q))
    b.sample.copy(q)
   }
   b.pos.copy(q)
   matrix.compose(q,rot.copy(body.rotation()),scale)
   b.batch.mesh.setMatrixAt(b.i,matrix)
   b.batch.dirty=true
  }
  quiet=peak<(still>1?.048:.013)?quiet+1:0
  if(quiet>=22||(still>1&&steps%18===0&&drift<.03**2&&peak<.36)){
   for(const b of live){
    b.body.sleep()
    if(b.pos.distanceToSquared(p)>2.28*2.28){
     b.body.setBodyType(R.RigidBodyType.Fixed,false)
     live.delete(b)
    }
   }
   sleeping=true;elapsed=0
  }
 }
 function render(){
  for(const b of batches)if(b.dirty){
   b.mesh.instanceMatrix.needsUpdate=true
   b.mesh.boundingSphere=null
   b.dirty=false
  }
 }
 function reset(){
  if(!world)return
  world.free();world=parts=null
  steps=elapsed=quiet=still=0;sleeping=true;live.clear();spills.clear()
  for(const b of blocks){b.body=null;b.pos.copy(b.home);b.sample.copy(b.home)}
  for(const b of batches){
   b.mesh.instanceMatrix.array.set(b.home)
   b.dirty=true
  }
  render()
 }
 return {blocks,inside,bottom,step,reset,render,get sleeping(){return sleeping},
  get steps(){return steps},get active(){return live.size}}
}
