import * as T from 'three/webgpu'
import R from '@dimforge/rapier3d-compat'
import {links} from 'motion-foam'
import {contacts} from 'motion-props'

// The packed Runway liner is 616 mm below the track. Coordinates are Y-up.
const {abs,min,max,sqrt}=Math
const mid=8.22, hx=1.566, hz=1.014, corner=.158, bottom=-.586, radius=.0865
const tick=1/60
function inside(x,z){
 const a=abs(x-mid)-hx+corner,b=abs(z)-hz+corner
 if(a>=corner||b>=corner)return false
 return a<=0||b<=0||a*a+b*b<corner*corner
}
// Gradually engage the rounded rim as the shoes and shins pass below
// it. Otherwise the full capsule radius switches on in a single step.
function rim(p,radius){
 if(p.y>=.03||!inside(p.x,p.z))return
 const r=radius*min(1,(.03-p.y)/.187)
 const a=hx-r,b=hz-r,c=max(0,corner-r)
 const x=abs(p.x-mid),z=abs(p.z)
 const dx=max(0,x-a+c),dz=max(0,z-b+c)
 if(!dx&&!dz)return
 const weight=1-min(1,c/sqrt(dx*dx+dz*dz))
 p.x-=Math.sign(p.x-mid)*weight*dx
 p.z-=Math.sign(p.z)*weight*dz
}
export function ballPit(level){
 const batches=[],balls=[],moving=new Set(),spilled=new Set()
 const mat=new T.Matrix4(),pos=new T.Vector3(),rot=new T.Quaternion(),scale=new T.Vector3()
 for(const mesh of level.children){
  if(!mesh.userData.name?.startsWith('Spheres')||!mesh.isInstancedMesh)continue
  const batch={mesh,home:mesh.instanceMatrix.array.slice(),dirty:false}
  batches.push(batch)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  for(let i=0;i<mesh.count;i++){
   mesh.getMatrixAt(i,mat)
   mat.decompose(pos,rot,scale)
   if(!inside(pos.x,pos.z)||Math.abs(scale.x-1)>.001)throw Error('Unexpected pit placement')
   balls.push({batch,i,home:pos.clone(),rest:rot.clone(),body:null,awake:false,
    from:pos.clone(),to:pos.clone(),fromRot:rot.clone(),toRot:rot.clone()})
  }
 }
 if(balls.length!==620||batches.length!==6)throw Error('Runway ball bed is incomplete')
 // Keep each instanced matrix block under WebGL's 16 KiB minimum.
 // Only visible spill batches draw. The first covers 208 displaced balls.
 const capacity=208
 const shadows=Array.from({length:Math.ceil(balls.length/capacity)},()=>contacts(level,capacity,false))
 function showSpills(n){
  for(let i=0;i<shadows.length;i++)shadows[i].show(max(0,min(capacity,n-i*capacity)))
 }
 showSpills(0)
 const last=new T.Vector3()
 let world,parts,elapsed=0,quiet=0,sleeping=true,heading=0,steps=0,agitation=0
 let x0=mid-hx,x1=mid+hx,z0=-hz,z1=hz
 function start(player){
  world=new R.World({x:0,y:-9.81,z:0})
  world.timestep=tick
  world.numSolverIterations=4
  world.integrationParameters.normalizedAllowedLinearError=.0006
  const solid=(x,y,z,a,b,c,angle=0)=>{
   const shape=R.ColliderDesc.cuboid(a,b,c).setTranslation(x,y,z)
    .setFriction(.49).setRestitution(.21).setCollisionGroups(0x00040001)
   if(angle)shape.setRotation({x:0,y:Math.sin(angle/2),z:0,w:Math.cos(angle/2)})
   world.createCollider(shape)
  }
  solid(mid,bottom-.05,0,hx+.15,.05,hz+.15)
  // Four returns meet the padded lip. Balls can clear it, roll on the
  // surrounding track and fall back in. Corner planes follow the curved tub.
  for(const side of [-1,1]){
   solid(mid+side*(hx+.095),-.287,0,.095,.333,hz+.19)
   solid(mid,-.287,side*(hz+.095),hx,.333,.095)
   solid(mid+side*(hx+.19+24),-.295,0,24,.325,1.405)
   solid(mid,-.295,side*(hz+.19+.1005),hx+.19,.325,.1005)
   solid(mid,-.325,side*(1.405+5),48,.325,5)
   for(const other of [-1,1]){
    const inset=corner-(corner+.05)*Math.SQRT1_2
    solid(mid+side*(hx-inset),-.287,other*(hz-inset),.05,.333,.13,-side*other*Math.PI/4)
   }
  }
  // Nearby landing mats and course edge. The broad floor stays continuous.
  solid(3.869,.181,0,.486,.15,.89)
  solid(14.435,.053,-6.071,6.105,.054,2.355)
  solid(1.981,.026,6.59,5.995,.029,2.88)
  const shape=R.ColliderDesc.ball(radius).setMass(.048).setFriction(.34)
   .setRestitution(.34).setCollisionGroups(0x00010007)
  for(const b of balls){
   const p=b.home
   b.body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.x,p.y,p.z)
    .setRotation(b.rest).setSleeping(true).setLinearDamping(.75).setAngularDamping(2.45))
   world.createCollider(shape,b.body)
  }
  bind(player)
  sync(true)
 }
 function bind(player){
  parts=links(player,world,parts)
  for(const link of parts){
   link.collider.setActiveEvents(R.ActiveEvents.NONE)
   link.collider.setContactSkin(0)
  }
 }
 function sync(place){
  for(const {bone,offset,rigid} of parts){
   pos.copy(offset).applyMatrix4(bone.matrixWorld)
   rot.setFromRotationMatrix(bone.matrixWorld).normalize()
   if(place){rigid.setTranslation(pos,true);rigid.setRotation(rot,true)}
   rigid.setNextKinematicTranslation(pos)
   rigid.setNextKinematicRotation(rot)
  }
 }
 function reset(){
  if(world){
   world.free();world=parts=null
   moving.clear();spilled.clear()
   for(const b of balls){
    b.body=null;b.awake=false
    b.to.copy(b.home);b.toRot.copy(b.rest)
   }
   for(const b of batches){
    b.mesh.instanceMatrix.array.set(b.home)
    b.mesh.instanceMatrix.needsUpdate=true
    b.mesh.boundingSphere=null
    b.dirty=false
   }
  }
  showSpills(0)
  steps=elapsed=quiet=agitation=0;sleeping=true
  x0=mid-hx;x1=mid+hx;z0=-hz;z1=hz
 }
 function step(h,player){
  const root=player.root,p=root.position
  const near=p.x>x0-.72&&p.x<x1+.72&&p.z>z0-.72&&p.z<z1+.72&&p.y<1.1
  // No solver, transform upload or per-ball scan while the pile is at rest.
  if(world&&parts.avatar!==player.crew?.active){
   bind(player)
   sync(true)
   last.setScalar(Infinity)
  }
  if(sleeping){
   if(!near)return
   if(!world){
    if(abs(p.x-mid)>hx+.40||abs(p.z)>hz+.40||p.y>.36)return
    start(player)
   }else{
    const moved=last.distanceToSquared(p)
    if(moved<.000004&&abs(heading-root.rotation.y)<.012)return
    // Returning from outside the active area is a placement, not a
    // high-speed sweep from the previous side of the basin.
    if(moved>.09)sync(true)
   }
   sleeping=false;quiet=0
  }
  elapsed+=h
  if(elapsed+1e-9<tick)return
  elapsed-=tick
  last.copy(p);heading=root.rotation.y
  sync(false)
  world.step()
  steps++
  let peak=0,energy=0
  x0=mid-hx;x1=mid+hx;z0=-hz;z1=hz
  for(const ball of balls){
   const body=ball.body,awake=!body.isSleeping()
   const changed=awake||ball.awake
   const q=changed?body.translation():ball.to
   x0=min(x0,q.x);x1=max(x1,q.x);z0=min(z0,q.z);z1=max(z1,q.z)
   if(!changed)continue
   ball.awake=awake
   const inWell=inside(q.x,q.z)
   const base=inWell?bottom:abs(q.z)<1.405?.03:0
   const v=body.linvel()
   const speed=v.x*v.x+v.y*v.y+v.z*v.z
   peak=max(peak,speed);energy+=min(.1,speed)
   // Infinite-mass shoes can pinch a hollow ball against the liner. Cap
   // the release energy and keep its centre within the physical basin.
   if(speed>12.25||v.y>2.18){
    const f=min(1,3.5/sqrt(speed))
    v.x*=f;v.y=min(2.18,v.y*f);v.z*=f
    body.setLinvel(v,false)
   }
   // Rapier rests slightly inside the floor. Teleporting a rolling ball
   // back up at that tolerance creates a repeating vertical sawtooth.
   // Reserve the hard stop for actual compression under the shoes.
   if(q.y<base+radius-(inWell?.0008:.003)){
    q.y=base+radius
    body.setTranslation(q,false)
    if(v.y<0){v.y=0;body.setLinvel(v,false)}
   }
   ball.from.copy(ball.to);ball.fromRot.copy(ball.toRot)
   ball.to.copy(q);ball.toRot.copy(body.rotation())
   if(!inWell)ball.to.y=max(q.y,base+radius)
   moving.add(ball)
  }
  // A resting contact island may continue to receive tiny impulses from
  // the feet. Require both low total energy and no moving outlier.
  agitation=min(1,sqrt(peak)*.42,energy*.48)
  quiet=peak<.0144&&energy<.16?quiet+1:0
  if(quiet>=20){
   for(const b of balls){b.body.sleep();b.awake=false}
   sleeping=true;elapsed=0
  }
 }
 function render(){
  if(!moving.size)return
  // Interpolate the last two fixed steps, even on frames without a tick.
  // Each sleeping ball gets its final transform once and leaves the set.
  const alpha=max(0,min(1,elapsed/tick))
  for(const ball of moving){
   const t=ball.awake?alpha:1
   pos.lerpVectors(ball.from,ball.to,t)
   rot.slerpQuaternions(ball.fromRot,ball.toRot,t)
   ball.batch.mesh.setMatrixAt(ball.i,mat.compose(pos,rot,scale))
   ball.batch.dirty=true
   if(inside(pos.x,pos.z))spilled.delete(ball)
   else spilled.add(ball)
   if(!ball.awake)moving.delete(ball)
  }
  // Use the visible centres for contact shadows, including settled spills.
  let n=0
  for(const ball of spilled){
   const {x,y,z}=pos.fromArray(ball.batch.mesh.instanceMatrix.array,ball.i*16+12)
   const lip=abs(x-mid)<hx+.19&&abs(z)<hz+.19
   const surface=lip?.046:abs(z)<1.405?.03:0
   if(y>=surface+.30)continue
   shadows[Math.floor(n/capacity)](n%capacity,x,surface+.002,z,.31*min(1,(surface+.30-y)*4.6))
   n++
  }
  showSpills(n)
  for(const b of batches)if(b.dirty){
   b.mesh.instanceMatrix.needsUpdate=true
   b.mesh.boundingSphere=null
   b.dirty=false
  }
 }
 return {step,render,reset,inside,rim,bottom,get steps(){return steps},get agitation(){return agitation},get sleeping(){return sleeping},balls}
}
