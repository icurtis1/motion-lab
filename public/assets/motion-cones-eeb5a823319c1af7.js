import * as T from 'three/webgpu'
import R from '@dimforge/rapier3d-compat'
import {links} from 'motion-foam'
import {contacts} from 'motion-props'
import {holidaySet} from 'motion-holiday'

const C=R.ColliderDesc,B=R.RigidBodyDesc

// A weighted rubber base and a hollow tapered PVC shell. A single
// rigid body keeps the number, reflective bands and bottom together.
function foot(){
 return C.roundCuboid(.3,.012,.3,.016).setTranslation(0,.028,0)
  .setMass(.73).setFriction(1.04).setRestitution(.05)
}
function sleeve(){
 const points=[]
 for(const [y,r] of [[.063,.244],[.113,.211],[.844,.039]])for(let k=0;k<16;k++){
  const angle=k*Math.PI/8
  points.push(Math.cos(angle)*r,y,Math.sin(angle)*r)
 }
 return C.roundConvexHull(new Float32Array(points),.006)
  // Place the plastic mass along the wall of the shell. The solid
  // hull's automatic inertia would concentrate it close to the foot.
  .setMassProperties(.43,{x:0,y:.382,z:0},{x:.023,y:.012,z:.023},{x:0,y:0,z:0,w:1}).setFriction(.43).setRestitution(.14)
}
function surroundings(world){
 const fixed=shape=>world.createCollider(shape.setFriction(.78).setCollisionGroups(0x00040001))
 const box=(x,y,z,w,h,d)=>fixed(C.cuboid(w/2,h/2,d/2).setTranslation(x,y,z))
 box(1,-.4,.5,75,.8,20)
 box(1,.015,0,34,.03,2.81)
 const walls=[box(1,1,-8.96,75,2,.20),
  box(-17.95,.55,-5.38,.21,1.1,6.93),box(.78,1.1,-6.28,6.94,2.2,5.08)]
 // Use a flat deck with separate end caps for reliable resting contacts.
 // A single broad convex hull can lose support under a thin moving base.
 box(-10.98,-.196,-6.072,10.752,.5,4.706)
 for(const x of [-16.356,-5.604]){
  box(x,-.196,-6.072,.998,.5,3.708)
  for(const z of [-7.926,-4.218])fixed(C.cylinder(.25,.499).setTranslation(x,-.196,z))
 }
 return walls
}

export function slalom(level){
 const pieces=[-9.7,7,-4.2,8.7].map((yaw,i)=>{
  const mesh=level.children.find(o=>o.userData.name==='Walk • Cone 0'+(i+1))
  const box=new T.Box3().setFromObject(mesh,true)
  const home=box.getCenter(new T.Vector3())
  home.y=.054
  const rest=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),yaw*Math.PI/180)
  return {mesh,home,rest,inverse:rest.clone().invert(),pos:home.clone(),rigid:null}
 })
 const decor=holidaySet(level),gifts=decor?.gifts??[],movers=pieces.concat(gifts)
 let world,walls,parts,pusher,awake=false,tracking=false,dirty=true
 const centre=new T.Vector3(),rotation=new T.Quaternion(),vel=new T.Vector3()
 // Share a single instanced contact pass. A tipped marker has separate
 // contacts under its edge and its sleeve. Do not extend into open air.
 const mark=contacts(level,pieces.length*2+5*gifts.length,false)
 const axisUp=new T.Vector3()
 function shadow(x,y,z,size,index){
  const dx=Math.max(0,Math.abs(x+10.98)-5.376),dz=Math.max(0,Math.abs(z+6.072)-1.854)
  const edge=.499-Math.hypot(dx,dz)
  const lane=1.405-Math.abs(z)
  const h=edge>0?.054:lane>0&&Math.abs(x-1)<17?.03:0
  const diameter=Math.min(size,Math.abs(edge)*2,Math.abs(lane)*2)
  if(diameter<.05||y-h>.18)return index
  mark(index,x,h+.002,z,diameter*(1-Math.max(0,y-h)/.2))
  return index+1
 }
 function render(){
  if(!dirty)return
  let n=0
  for(const p of pieces){
   const {x,y,z}=p.pos
   axisUp.set(0,1,0).applyQuaternion(p.mesh.quaternion)
   const side=Math.hypot(axisUp.x,axisUp.z)
   n=shadow(x,y-.31*side,z,1.05-.4*side,n)
   if(axisUp.y<.35)n=shadow(x+.51*axisUp.x,y+.51*axisUp.y-.12,z+.51*axisUp.z,.67,n)
  }
  // Follow the corners as parcels turn, in the same pass as the cones.
  for(const {pos:p,mesh,w,d} of gifts){
   n=shadow(p.x,p.y,p.z,w*2.05,n)
   for(const u of [-.32,.32])for(const v of [-.32,.32]){
    centre.set(u*w,0,v*d).applyQuaternion(mesh.quaternion).add(p)
    n=shadow(centre.x,p.y,centre.z,w*.98,n)
   }
  }
  mark.show(n);dirty=false
 }
 function start(){
  world=new R.World({x:0,y:-9.81,z:0})
  world.numSolverIterations=7
  world.maxCcdSubsteps=3
  world.integrationParameters.normalizedAllowedLinearError=.00045
  walls=surroundings(world)
  const shapes=[foot(),sleeve()]
  for(const p of pieces){
   const {x,y,z}=p.home
   p.rigid=world.createRigidBody(B.dynamic().setTranslation(x,y,z).setRotation(p.rest)
    .setLinearDamping(.84).setAngularDamping(.89).setCcdEnabled(true).setSleeping(true))
   p.colliders=shapes.map(shape=>world.createCollider(shape.setCollisionGroups(0x00010007),p.rigid))
  }
 }
 function startGifts(){
  // The parcels share the cones' sleeping world, slab, walls and robot links.
  const {x,z}=decor.tree
  walls.push(world.createCollider(C.cylinder(1.07,.65).setTranslation(x,1.07,z).setCollisionGroups(0x00040001)))
  walls.push(world.createCollider(C.cuboid(.099,.88,1.286).setTranslation(-2.77,.88,-7.26).setCollisionGroups(0x00040001)))
  pusher=world.createRigidBody(B.kinematicPositionBased())
  world.createCollider(C.cylinder(.112,.232).setFriction(.31).setCollisionGroups(0x00080001),pusher)
  for(const g of gifts){
   const {w,h,d,home}=g
   // Broad weighted bases slide and yaw. Keep the printed tags upright.
   g.rigid=world.createRigidBody(B.dynamic().setTranslation(home.x,0,home.z).setRotation(g.rest)
    .enabledRotations(false,true,false).setLinearDamping(2.8).setAngularDamping(5.3).setCcdEnabled(true).setSleeping(true))
   g.colliders=[world.createCollider(C.roundCuboid(w/2-.021,h/2-.021,d/2-.021,.021)
    .setTranslation(0,h/2,0).setMass(w*h*d*17+.42).setFriction(.53).setRestitution(.038)
    .setCollisionGroups(0x0001000f),g.rigid)]
  }
 }
 // Let a planted sole ride over the rubber lip instead of pinning
 // it beneath a driven foot. Side hits still transfer the full impulse.
 const sole=new R.RoundCuboid(.115,.031,.055,.029)
 const axis=new T.Vector3(0,0,1),tilt=new T.Quaternion()
 function lift(root,leg,x,y,z,dt){
  if(!tracking)return 0
  rotation.copy(root.quaternion).multiply(tilt.setFromAxisAngle(axis,leg.pitch))
  centre.set(x,y+leg.give,z).applyQuaternion(root.quaternion).add(root.position)
  centre.add(vel.set(.038,-.044,0).applyQuaternion(rotation))
  let rise=0
  for(const p of pieces){
   if(centre.distanceToSquared(p.pos)>1.32)continue
   for(const collider of p.colliders){
    const hit=collider.contactShape(sole,centre,rotation,.025)
    if(hit&&hit.normal1.y>.48)rise=Math.max(rise,leg.give+(.009-hit.distance)/hit.normal1.y)
   }
  }
  leg.give=Math.max(leg.give-dt*2,Math.min(.216,leg.give+dt*5.7,rise))
  return leg.give
 }
 function reset(){
  world?.free()
  world=walls=parts=pusher=null;tracking=awake=false;dirty=true
  for(const p of gifts){
   p.moved=false;p.rigid=p.colliders=null;p.pos.copy(p.home)
   p.mesh.position.copy(p.home);p.mesh.quaternion.copy(p.rest)
  }
  for(const p of pieces){
   p.moved=false;p.rigid=p.colliders=null;p.pos.copy(p.home)
   p.mesh.position.set(0,0,0);p.mesh.quaternion.identity()
  }
 }
 function step(dt,player){
  const root=player.root.position
  const near=movers.some(p=>root.distanceToSquared(p.pos)<4.84)
  if(!near&&!awake){tracking=false;return}
  if(!world)start()
  if(!parts||parts.avatar!==player.crew?.active){
   parts=links(player,world,parts)
   tracking=false
  }
  // Register the corner only when a robot or a loose cone can reach it.
  if(decor&&!pusher&&(root.distanceToSquared(decor.tree)<6.25||
      pieces.some(p=>p.pos.distanceToSquared(decor.tree)<4))){
   startGifts();tracking=false
  }
  for(const {bone,offset,rigid} of parts){
   centre.copy(offset).applyMatrix4(bone.matrixWorld)
   rotation.setFromRotationMatrix(bone.matrixWorld).normalize()
   // Reacquire in place to avoid a sweep from the previous visit.
   if(!tracking){rigid.setTranslation(centre,true);rigid.setRotation(rotation,true)}
   rigid.setNextKinematicTranslation(centre);rigid.setNextKinematicRotation(rotation)
  }
  if(pusher){
   centre.copy(root);centre.y+=.162
   if(!tracking)pusher.setTranslation(centre,true)
   pusher.setNextKinematicTranslation(centre)
  }
  tracking=true
  world.timestep=dt
  world.step()
  awake=false
  for(const p of movers){
   const body=p.rigid
   if(!body)continue
   const moving=!body.isSleeping()
   if(!moving&&!p.moved)continue
   dirty=true;p.moved=moving
   p.pos.copy(body.translation())
   if(moving){
    awake=true
    // Bound the exceptional pinches between two driven limbs and the mat.
    // At the two partitions, remove residual penetration when a
    // driven foot squeezes the marker against the wall and the floor.
    if(p.present||p.pos.x>-3.7||p.pos.x<-16.8||p.pos.z<-7.86){
     for(const wall of walls)for(const shape of p.colliders){
      const hit=wall.contactCollider(shape,0)
      if(hit&&hit.distance<-.003){
       p.pos.addScaledVector(hit.normal1,-hit.distance-.001)
       body.setTranslation(p.pos,false)
      }
     }
    }
    vel.copy(body.linvel())
    if(p.pos.y<-.001){
     p.pos.y=0
     body.setTranslation(p.pos,false)
     vel.y=Math.max(0,vel.y)
     body.setLinvel(vel,false)
    }
    if(p.present){
     const speed=Math.hypot(vel.x,vel.z)
     if(speed>2.22||vel.y>.82){
      const f=Math.min(1,2.22/Math.max(speed,.001))
      vel.x*=f;vel.z*=f;vel.y=Math.min(.82,vel.y);body.setLinvel(vel,false)
     }
    }else if(vel.y>1.85||vel.lengthSq()>25){
     vel.y=Math.min(vel.y,1.85)
     body.setLinvel(vel.clampLength(0,5),false)
    }
    if(vel.copy(body.angvel()).lengthSq()>100)body.setAngvel(vel.setLength(10),false)
   }
   if(p.present){p.mesh.position.copy(p.pos);p.mesh.quaternion.copy(body.rotation());continue}
   // Geometry in the shared GLB was baked in hall space. Rotate around
   // the physical foot, cancelling the original orientation exactly once.
   p.mesh.quaternion.copy(body.rotation()).multiply(p.inverse)
   p.mesh.position.copy(p.home).applyQuaternion(p.mesh.quaternion).negate().add(p.pos)
  }
 }
 render()
 return {pieces,decor,reset,step,lift,render,get tracking(){return tracking}}
}
