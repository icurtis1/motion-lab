import * as T from 'three/webgpu'
import R from '@dimforge/rapier3d-compat'
import {limit} from 'motion-actor'

// The compat build carries its own WASM. No fetch or external worker at play time.
await R.init()
const {abs,min,max,hypot}=Math
const C=R.ColliderDesc,B=R.RigidBodyDesc
const rounded=(x,y,z,r)=>C.roundCuboid(x-r,y-r,z-r,r)
const centre=new T.Vector3(),rotation=new T.Quaternion(),temp=new T.Vector3()

// Bind collision shapes to solved hardware pivots, in metres. All sample the
// same pose as the skinned player, including the two separate toe hinges.
export function links(player,world,previous){
 // On a change of pilot, replace only the avatar colliders. The balls,
 // broken wall and foam keep their positions, velocities and sleep state.
 if(previous)for(const part of previous)world.removeRigidBody(part.rigid)
 const parts=[]
 parts.avatar=player.crew?.active
 function attach(bone,shape,x,y,z){
  const rigid=world.createRigidBody(B.kinematicPositionBased().setSoftCcdPrediction(.06))
  const collider=world.createCollider(shape.setFriction(.23).setRestitution(0)
   .setContactSkin(.006).setCollisionGroups(0x00020001)
   .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS),rigid)
  parts.push({bone,offset:new T.Vector3(x,y,z),rigid,collider})
 }
 const guest=parts.avatar
 if(guest){
  const b=guest.links,frog=!!b.Thorax
  attach(b.Pelvis,rounded(.093,.075,.132,.045),0,0,0)
  attach(b.Thorax||b.Waist,rounded(.111,.108,.153,.052),0,frog?.066:.123,0)
  if(frog)attach(b['Sensor beam'],rounded(.166,.131,.316,.086),0,.088,0)
  else attach(b.Helmet,rounded(.207,.206,.218,.117),0,.008,0)
  for(const l of guest.legs){
   attach(l.hip,C.capsule(l.a/2,.061),0,-l.a/2,0)
   attach(l.knee,C.capsule(l.b/2,frog?.042:.066),0,-l.b/2,0)
   attach(l.ankle,rounded(.114,.059,.077,.032),-.005,-.045,0)
   attach(l.toe,rounded(.066,.046,.074,.03),frog?.049:.116,frog?.003:-.058,0)
   attach(l.arm,C.capsule(.088,.052),0,-.088,0)
   attach(l.elbow,C.capsule(.084,.048),0,-.084,0)
   attach(l.wrist,rounded(.065,.075,.05,.028),0,-.064,0)
  }
  return parts
 }
 const find=n=>player.root.getObjectByName(n)
 attach(find('Pelvis'),rounded(.106,.082,.17,.052),0,.013,0)
 attach(find('Chest'),rounded(.179,.125,.171,.063),-.031,.068,0)
 attach(find('Helmet'),rounded(.213,.158,.279,.094),0,.008,0)
 for(const l of player.legs){
  attach(l.hip,C.capsule(l.a/2,.063),0,-l.a/2,0)
  attach(l.knee,C.capsule(l.b/2,.074),.008,-l.b/2,0)
  attach(l.ankle,rounded(.105,.071,.085,.04),-.006,-.034,0)
  attach(l.toe,rounded(.064,.049,.083,.032),.045,.021,0)
  attach(l.arm,C.capsule(.1,.069),0,-.1,0)
  attach(l.elbow,C.capsule(.091,.056),0,-.097,0)
  attach(l.wrist,rounded(.079,.04,.055,.029),.063,0,0)
 }
 return parts
}

export function simulateFoam(pieces,draw){
 let world,events,parts=[],broken=false,hit=0,touches=0
 function start(player){
  world=new R.World({x:0,y:-9.81,z:0})
  world.numSolverIterations=10
  world.integrationParameters.contact_natural_frequency=95
  world.maxCcdSubsteps=3
  world.integrationParameters.normalizedAllowedLinearError=.00045
  events=new R.EventQueue(true)
  const base=(x,y,z,hx,hy,hz,r=.004)=>world.createCollider(
   rounded(hx,hy,hz,r).setTranslation(x,y,z).setCollisionGroups(0x00040001).setFriction(.79))
  // Runway slab, indexing shoe and its two retaining lips, then nearby kit.
  base(0,-.101,0,40,.1,11)
  base(1,.01,0,17,.02,1.412)
  base(0,.037,0,.1815,.007,1.025)
  for(const side of [-1,1]){
   base(side*.14,.052,0,.03,.0105,.972)
   base(side*.121,.067,0,.0065,.0125,.97)
  }
  for(const x of [3.596,4.142])base(x,.18,0,.213,.15,.89,.035)
  base(1.981,.026,6.59,5.995,.029,2.88)
  base(1,.17,-4.1,4,.17,.4)
  for(const p of pieces){
   const {x,y,z}=p.home
   p.rigid=world.createRigidBody(B.dynamic().setTranslation(x,y,z).setRotation(p.rest)
    .setLinearDamping(.46).setAngularDamping(1.18).setSleeping(true).setCcdEnabled(true))
   p.collider=world.createCollider(rounded(.1035,.075,.1359,.009)
    .setMass(.135).setFriction(.63).setRestitution(.13).setCollisionGroups(0x00010007),p.rigid)
  }
  parts=links(player,world)
  sync(true)
 }
 function sync(place){
  for(const {bone,offset,rigid} of parts){
   centre.copy(offset).applyMatrix4(bone.matrixWorld)
   rotation.setFromRotationMatrix(bone.matrixWorld).normalize()
   if(place){rigid.setTranslation(centre,true);rigid.setRotation(rotation,true)}
   rigid.setNextKinematicTranslation(centre)
   rigid.setNextKinematicRotation(rotation)
  }
 }
 // A fixed kinematic foot can crush a block between itself and the
 // floor. Test the proposed sole and retract the knee on top contacts.
 // A toe striking the side of a block still transfers its full impulse.
 const sole=new R.RoundCuboid(.115,.031,.055,.029)
 const axis=new T.Vector3(0,0,1),tilt=new T.Quaternion()
 function foot(root,l,x,y,z,dt){
  if(!broken)return 0
  rotation.copy(root.quaternion).multiply(tilt.setFromAxisAngle(axis,l.pitch))
  centre.set(x,y+l.give,z).applyQuaternion(root.quaternion).add(root.position)
  centre.add(temp.set(.038,-.044,0).applyQuaternion(rotation))
  let target=0
  for(const p of pieces){
   if(centre.distanceToSquared(p.body.position)>.19)continue
   const c=p.collider.contactShape(sole,centre,rotation,.027)
   if(c&&c.normal1.y>.38)target=max(target,l.give+(.008-c.distance)/c.normal1.y)
  }
  l.give=limit(target,max(0,l.give-dt*1.95),min(.253,l.give+dt*5.7))
  return l.give
 }
 // Kinematic links have effectively infinite mass. At a pinch (typically
 // a turning toe, shoe lip and block), resolve residual overlap against the
 // moving link without imparting an extra kick or pushing through the floor.
 const shift=new T.Vector3(),offset=new T.Vector3()
 const axes=new T.Matrix4()
 function separate(){
  let moved=false
  for(const link of parts){
   const body=link.rigid.translation()
   for(const p of pieces){
    if(p.body.position.distanceToSquared(body)>.33)continue
    const c=p.collider.contactCollider(link.collider,0)
    if(!c||c.distance>=-.007)continue
    const pos=p.body.position
    shift.copy(c.normal1).negate()
    const depth=min(.042,-c.distance-.003)
    shift.multiplyScalar(depth)
    if(shift.y<0){
     const m=axes.makeRotationFromQuaternion(p.body.quaternion).elements
     const radius=abs(m[1])*.0945+abs(m[5])*.066+abs(m[9])*.1269+.009
     const support=abs(pos.x)<.18&&abs(pos.z)<1.02?.044:abs(pos.z)<1.42?.03:0
     const down=max(0,pos.y-radius-support)
     if(-shift.y>down){
      offset.subVectors(pos,body);offset.y=0
      if(offset.lengthSq()>.00001)shift.addScaledVector(offset,(-shift.y-down)/offset.length())
      shift.y=-down
     }
    }
    pos.add(shift.clampLength(0,depth))
    p.rigid.setTranslation(pos,true)
    moved=true
   }
  }
  if(moved)world.propagateModifiedBodyPositionsToColliders()
  return moved
 }
 function reset(){
  events?.free();world?.free()
  events=world=null;broken=false;parts=[];hit=touches=0
  for(const p of pieces){
   p.rigid=p.collider=null
   p.body.position.copy(p.home);p.body.quaternion.copy(p.rest)
  }
  draw(false)
 }
 // Only robot vs foam pairs report events. Floor and foam-to-foam impacts
 // must never start a second recoil in Pip's rig.
 function contact(a,b,begin){if(begin)touches++}
 function step(dt,player,speed){
  hit*=Math.exp(-dt*10)
  if(hit<.001)hit=0
  const {x,z}=player.root.position
  if(!world){
   if(abs(x)>1.24||abs(z)>2)return 0
   start(player)
  }else if(parts.avatar!==player.crew?.active){
   parts=links(player,world,parts)
   sync(true)
  }else sync(false)
  touches=0
  world.timestep=dt
  world.step(events)
  events.drainCollisionEvents(contact)
  const first=touches>0&&!broken
  if(first){
   broken=true
   hit=limit(speed*.29,.23,1)
   // A small kick travels along the retaining shoe when the wall releases.
   // The top-heavy stack tips. Only direct limb contacts launch blocks.
   const forward=Math.sign(-x||1)
   for(const p of pieces){
    const d=p.home.z-z
    const tip=(.48+.52*hit)*max(0,1-abs(d)*.42)*p.home.y
    p.rigid.applyImpulse({x:forward*.143*tip,y:0,z:.026*d*tip},true)
   }
  }else if(touches)hit=max(hit,min(.19,speed*.061))
  if(!broken)return 0
  // A fast runner must be able to shed a struck block. Capping a block
  // below the speed of the torso pins it against the next moving link.
  const cap=player.crew?.id===1?limit(speed+1.2,4.85,10.55):4.85
  for(const p of pieces){
   const r=p.rigid
   if(r.isSleeping())continue
   // Soft foam absorbs the fastest toe and wrist strikes. Leave normal
   // contact impulses, gravity, resting orientation and sleep to Rapier.
   const v=r.linvel(),w=r.angvel()
   if(v.y>2.42||hypot(v.x,v.y,v.z)>cap){
    temp.copy(v);temp.y=min(temp.y,2.42)
    r.setLinvel(temp.clampLength(0,cap),true)
   }
   if(hypot(w.x,w.y,w.z)>30)r.setAngvel(temp.copy(w).setLength(30),true)
   p.body.position.copy(r.translation())
   p.body.quaternion.copy(r.rotation())
  }
  if(pieces.some(p=>p.body.position.distanceToSquared(player.root.position)<2.8)){
   for(let pass=0;pass<3;pass++)if(!separate())break
  }
  return first?.15*hit:touches?min(.018,.004*touches):0
 }
 reset()
 return {step,foot,reset,pieces,render(){if(broken)draw(true)},get parts(){return parts},
  get hit(){return hit},get broken(){return broken}}
}
