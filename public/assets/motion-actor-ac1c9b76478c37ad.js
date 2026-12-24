import * as T from 'three/webgpu'
import {bytes} from 'motion-profile'
const PI=Math.PI, tau=2*PI, sin=Math.sin,cos=Math.cos
export const pipSprint=4
export const approach=(v,t,k,dt)=>t+(v-t)*Math.exp(-dt*k)
export const limit=(t,l=0,h=1)=>Math.max(l,Math.min(h,t))
const soften=t=>t*t*(3-2*t)
const X=new T.Vector3(1,0,0),Y=new T.Vector3(0,1,0), Z=new T.Vector3(0,0,1)
export function articulate(group,rig){
 const root=new T.Group(), body=new T.Group()
 root.name='Pip 07'; root.add(body)
 const bones=rig.links.map(r=>{let j=new T.Bone(); j.name=r.name;return j})
 const B=Object.fromEntries(bones.map(o=>[o.name,o]))
 const rest=rig.links.map(r=>new T.Matrix4().fromArray(r.matrix))
 for(let i=0;i<bones.length;i++){
   const j=bones[i],p=rig.links[i].parent
   const local=p<0?rest[i]:rest[p].clone().invert().multiply(rest[i])
   local.decompose(j.position,j.quaternion,j.scale)
   j.q0=j.quaternion.clone();j.p0=j.position.clone()
   ;(p<0?body:bones[p]).add(j)
 }
 root.updateMatrixWorld(true)
 const skeleton=new T.Skeleton(bones)
 const ids=bytes(rig.vertexLinks)
 // Mirror the flex zone of the continuous upper in Training Day/shoes.py.
 // Only the pliable shoe shell blends with the toe. All hardware stays rigid.
 const flex={};const local=new T.Vector3()
 for(const side of ['R','L']){
   const ankle=bones.indexOf(B['Ankle.'+side]),toe=bones.indexOf(B['Toe.'+side])
   flex[ankle]={toe,inverse:skeleton.boneInverses[toe]}
 }
 const digits={}
 for(const b of bones)if(/^Digit \d\.[RL]$/.test(b.name)){
   const tip=bones.indexOf(B[b.name+' tip'])
   digits[bones.indexOf(b)]={tip,inverse:skeleton.boneInverses[tip]}
 }
 // Bind-space clearance is shared by the parked and playable meshes.
 // The index ranges come from the exact components in Pip Hardware.
 const seats=rig.seats
 let ptr=0,span=0
 group.traverse(o=>{
   if(!o.isMesh)return
   const g=o.geometry,n=g.attributes.position.count
   if(seats){
    const [x,y,z]=seats.offset,p=g.attributes.position
    while(span<seats.ranges.length&&seats.ranges[span][0]<ptr+n){
     const [first,end]=seats.ranges[span]
     for(let j=Math.max(0,first-ptr);j<Math.min(n,end-ptr);j++)
      p.setXYZ(j,p.getX(j)+x,p.getY(j)+y,p.getZ(j)+z)
     g.boundingSphere=g.boundingBox=null
     if(end>ptr+n)break
     span++
    }
   }
   const idx=new Uint16Array(n*4),wt=new Float32Array(n*4)
   const upper=/Flame orange \||Cushion|Track rubber|Ivory sidewall|Gunmetal bridge/.test(o.material.name)
   for(let j=0;j<n;j++){
    const link=ids[ptr++],f=flex[link]
    idx[4*j]=link;wt[4*j]=1
    const finger=digits[link]
    if(finger){
     local.fromBufferAttribute(g.attributes.position,j).applyMatrix4(finger.inverse)
     const blend=soften(limit(.5+local.x/.028))
     idx[4*j+1]=finger.tip;wt[4*j]=1-blend;wt[4*j+1]=blend
    }
    if(!upper||!f)continue
    local.fromBufferAttribute(g.attributes.position,j).applyMatrix4(f.inverse)
    const w=Math.min(.08,.0079+1.18*Math.max(0,local.y))
    const t=limit(.5+local.x/w),d=.142
    const k=t<d?t*t/(2*d*(1-d)):t>1-d?1-(1-t)**2/(2*d*(1-d)):(t-d*.5)/(1-d)
    idx[4*j+1]=f.toe;wt[4*j]=1-k;wt[4*j+1]=k
   }
   g.setAttribute('skinIndex',new T.BufferAttribute(idx,4))
   g.setAttribute('skinWeight',new T.BufferAttribute(wt,4))
   const mesh=new T.SkinnedMesh(g,o.material)
   mesh.name='Pip · '+o.material.name
   body.add(mesh);mesh.bind(skeleton,new T.Matrix4());mesh.frustumCulled=false
   mesh.castShadow=true;mesh.receiveShadow=true
 })
 if(ptr!==ids.length)throw Error('Joint registration mismatch')
 if(rig.trim?.points){
  const decode=(s,Type)=>new Type(bytes(s).buffer)
  const g=new T.BufferGeometry(),trim=rig.trim
  g.setAttribute('position',new T.BufferAttribute(decode(trim.points,Float32Array),3))
  g.setAttribute('color',new T.BufferAttribute(Float32Array.from(decode(trim.rgb,Uint8Array),c=>c/255),3))
  g.setIndex(new T.BufferAttribute(decode(trim.faces,Uint16Array),1))
  g.computeVertexNormals()
  const owners=decode(trim.owners,Uint8Array)
  const index=new Uint16Array(owners.length*4),weight=new Float32Array(index.length)
  for(let i=0;i<owners.length;i++){
   index[4*i]=owners[i];weight[4*i]=1
  }
  g.setAttribute('skinIndex',new T.BufferAttribute(index,4))
  g.setAttribute('skinWeight',new T.BufferAttribute(weight,4))
  const band=new T.SkinnedMesh(g,new T.MeshStandardMaterial({vertexColors:true,metalness:.49,roughness:.326}))
  band.name='Pip · casing seams, retainers and springs'
  band.material.name='07 • Hardware trim'
  band.userData.casing=trim.breaks
  band.receiveShadow=true;band.frustumCulled=false
  body.add(band);band.bind(skeleton,new T.Matrix4())
 }
 group.removeFromParent()
 let phase,drive,flight,clock=0,lastSpeed,load,bank,drop,rebound,headYaw,pitch,roll,supportY,lastY,anticipation
 let extension,correction,foreBalance
 let gradeLoad,touchdown,balance,drift,supportV,stepBlend,bankVelocity,landingSide,attitude,spin
 let kick,lead,previousVy,acceleration,handLoad,airTime,wallLoad,bump,deflect,liftOff,clearance
 const legs=['R','L'].map((side,i)=>{
   const get=k=>B[k+'.'+side]
   let hip=get('Hip'),knee=get('Knee'),ankle=get('Ankle')
   const fingers=Array.from({length:5},(_,j)=>[get('Digit '+(j+1)),B['Digit '+(j+1)+'.'+side+' tip']])
   return {hip,knee,ankle,sign:i?-1:1,toe:get('Toe'),arm:get('Shoulder'),elbow:get('Elbow'),antenna:get('Antenna'),
    roll:get('Forearm roll'),wrist:get('Wrist'),fingers,thumb:get('Thumb base'),low:get('Piston'),high:get('Return'),
    a:knee.position.length(),b:ankle.position.length(),z:i?-.145:.145,pivot:new T.Vector3(),joint:new T.Vector3(),position:new T.Vector3()}
 })
 const qa=new T.Quaternion(),rot=new T.Quaternion(),chest=new T.Quaternion(),inv=new T.Quaternion()
 const A=new T.Vector3(),D=new T.Vector3(),W=new T.Vector3(),rod=new T.Vector3()
 const {abs,sqrt,min,max,atan2,hypot}=Math
 // Reduced sagittal dynamics in a freely falling hip frame. Absolute
 // angles q and s run forward from vertical. The knee angle is q - s.
 // Link masses, rotor inertias, joint stops and motor ceilings come from
 // Pip - MuJoCo/up.xml. Heel + toe are lumped at the ankle. No gravity
 // torque here because the root is already accelerating under gravity.
 const trunkI=.62
 let momentum,releaseY,rise,lastLean,lastWalk,pushWalk,dropReach,gait,carryPhase,armBlend
 for(const l of legs){
   const {a,b}=l,thigh=.62,shin=.48,shoe=.30+.16
   l.I=thigh*(.113**2+.226**2/12)+(shin+shoe)*a*a+.012
   l.J=shin*(.095**2+.205**2/12)+shoe*b*b
   l.C=a*(shin*.095+shoe*b)
 }
 function legMomentum(l){
   const c=l.C*cos(l.q-l.s)
   return (l.I+c)*l.dq+(l.J+c)*l.ds
 }
 function release(vy,forward,dt){
   releaseY=root.position.y-vy*dt
   rise=max(0,vy)**2/19.62
   const [r,l]=legs
   // Estimate the swing leg from its projected advance and unloading.
   // A stationary push has no preferred side.
   const advance=(r.q-l.q)+.066*(r.dq-l.dq)+.008*(l.load-r.load)
   const carry=limit(advance,-1,1)*limit(abs(forward)/2.9)
   lead=Math.sign(carry)
   for(const leg of legs){
     leg.swing=leg.sign*carry
     leg.cant=leg.cross
     leg.toeRate=0
     leg.exitHip=leg.q;leg.exitKnee=leg.q-leg.s
     leg.exitHipV=leg.dq;leg.exitKneeV=leg.dq-leg.ds
     leg.exitPitch=leg.pitch
   }
   attitude=lastLean
   pushWalk=lastWalk
   carryPhase=0
   // A balanced push-off limits residual angular momentum. Once airborne
   // any change in leg momentum turns the upper body the other way.
   const residual=.035+.032*limit(abs(forward)/pipSprint)
   momentum=limit(legMomentum(r)+legMomentum(l)-trunkI*spin,-residual,residual)
 }
 // Track the normal swing exactly outside a jump. During the handoff
 // the motor ramps up to the new speed instead of resetting the angle.
 function armSpeed(x,v,goal,blend,dt){
   const accel=limit(1444*(goal-x)-70*v,-234,234)
   const rate=limit(v+accel*dt,-11,11)
   return (goal-x)/dt*(1-blend)+rate*blend
 }
 function driveLeg(l,h){
   const {q,s,dq,ds,I,J,C}=l,k=q-s
   const hip=limit(290*(l.hipGoal-q)-10*dq,-65,65)
   const knee=limit(270*(l.kneeGoal-k)-8*(dq-ds),-64,64)
   // Coupled mass matrix, including the relative knee rotor and
   // centrifugal terms. Integrate at >= 480 Hz, even on a slow frame.
   const u=I+.009,v=J+.009,w=C*cos(k)-.009,d=C*sin(k)
   const f=hip+knee-d*ds*ds,g=-knee+d*dq*dq
   const scale=h/(u*v-w*w)
   l.dq+=scale*(v*f-w*g)
   l.ds+=scale*(u*g-w*f)
   l.q=limit(q+l.dq*h,-1.4,2.36)
   if(l.q===-1.4||l.q===2.36)l.dq=0
   l.s=s+l.ds*h
   const bend=l.q-l.s
   if(bend<.04||bend>2.57){
     l.s=l.q-limit(bend,.04,2.57)
     l.dq=l.ds=legMomentum(l)/(I+J+2*C*cos(l.q-l.s))
   }
   const freePitch=l.s*.34*(1-l.planting)+l.groundPitch*l.planting
   const pitch=l.exitPitch+(freePitch-l.exitPitch)*l.transfer
   const torque=limit(220*(pitch-l.pitch)-6.9*l.toeRate,-41,41)
   l.toeRate+=h*torque/.018
   l.pitch=limit(l.pitch+h*l.toeRate,l.s-1.23,l.s+1.32)
 }
 function airborne(dt,vy,forward,lateral,eta,grade,cy,sy){
   const along=grade?cy*grade.x-sy*grade.y:0
   const across=grade?sy*grade.x+cy*grade.y:0
   const lift=limit((root.position.y-releaseY)/max(.16,rise))
   const tuck=lift*limit(rise*.97+.38)
   const contact=1-soften(limit((eta-.122)/.189))
   const width=limit(lateral*.029,-.064,.064)
   // Start the motor targets on the outgoing stride, with a short,
   // decaying continuation of the measured velocities. Don't command
   // extension on a knee already swinging up into the jump.
   const transfer=dropReach?1:soften(limit(airTime/.128))
   const coast=.038*(1-Math.exp(-airTime/.038))
   for(const l of legs){
     const {a,b}=l
     const swing=l.swing*limit(1+.176*vy,.15,1.24)
     // Retraction depends on vertical clearance and the free leg's
     // momentum. Catch the moving body just ahead of the hip on descent.
     const carry=tuck*(1-contact)
     const step=dropReach*lead*l.sign*limit(abs(forward)/1.26)
     const x=limit(.014*forward+.079*step+carry*(.083*swing-.033)+contact*(.012*forward+.022*swing)
       -.079*attitude-.018*spin,-.145,.158)
     const z=l.z+width*contact
     const slope=along*x+across*z+.055*(along*along+across*across)
     const down=.437-.032*max(0,-step)-carry*(.171+.038*swing)-contact*limit(slope,-.038,.118)
     const d=limit(hypot(x,down,z-l.hip.position.z),.159,a+b-.004)
     const bend=Math.acos(limit((d*d-a*a-b*b)/(2*a*b),-1,1))
     const thigh=atan2(x,down)+atan2(b*sin(bend),a+b*cos(bend))
     l.transfer=transfer
     l.hipGoal=thigh*transfer+(l.exitHip+coast*l.exitHipV)*(1-transfer)
     l.kneeGoal=bend*transfer+limit(l.exitKnee+coast*l.exitKneeV,.17,2.42)*(1-transfer)
     l.planting=contact
     l.groundPitch=atan2(along,1)
     l.cant=approach(l.cant,-atan2(across,1)*contact,28,dt)
     l.lateral=approach(l.position.z,z,29,dt)
   }
   const n=Math.ceil(dt*480-1e-6),h=dt/n
   for(let i=0;i<n;i++){
     for(const l of legs)driveLeg(l,h)
     spin=(legMomentum(legs[0])+legMomentum(legs[1])-momentum)/trunkI
     attitude+=spin*h
   }
 }
 function reset(){
   momentum=releaseY=rise=lastLean=lastWalk=pushWalk=dropReach=gait=carryPhase=armBlend=0
   clock=phase=drive=flight=lastSpeed=load=bank=drop=rebound=pitch=roll=headYaw=anticipation=0
   kick=previousVy=acceleration=handLoad=airTime=wallLoad=bump=deflect=liftOff=clearance=0;lead=1
   extension=correction=foreBalance=0
   gradeLoad=touchdown=balance=drift=supportV=stepBlend=bankVelocity=landingSide=attitude=spin=0
   supportY=lastY=root.position.y
   for(const l of legs){
    l.plant=false;l.contactU=null;l.stairPhase=null
    l.flex=l.load=0
    l.shoulderDrive=l.elbowDrive=l.shoulderV=l.elbowV=0
    l.q=.34;l.s=-.34;l.swing=l.groundPitch=l.pitch=l.dq=l.ds=l.catchX=l.catchPitch=l.catchY=0
    l.guard=l.give=l.up=l.slope=l.cross=l.ox=l.oz=l.spring=l.rate=0
   }
 }
 reset()
 // Solve the shoulder, elbow and roll separately. During a push the wrist
 // has a task in world space, independent of chest pitch and arm swing.
 function brace(l,weight,reach=.33,level=.637){
   if(weight<.0005)return
   const sign=l.sign
   A.copy(l.arm.p0).applyQuaternion(chest).add(W)
   D.set(reach,level,.204*sign).sub(A)
   const depth=hypot(D.x,D.y),distance=limit(D.length(),.138,.398)
   const bend=Math.acos(limit((distance*distance-.205**2-.194**2)/(.41*.194),-1,1))
   const shoulder=atan2(D.x,-D.y)-atan2(.194*sin(bend),.205+.194*cos(bend))
   rot.setFromAxisAngle(Z,atan2(D.x,-D.y))
   rot.multiply(qa.setFromAxisAngle(X,-atan2(D.z,depth)))
   rot.multiply(qa.setFromAxisAngle(Y,-sign*.54))
   rot.multiply(qa.setFromAxisAngle(Z,shoulder-atan2(D.x,-D.y)))
   l.arm.quaternion.slerp(qa.copy(chest).invert().multiply(rot),weight)
   qa.setFromAxisAngle(Z,bend)
   l.elbow.quaternion.slerp(qa,weight)
   rot.multiply(qa).multiply(l.roll.quaternion)
   l.wrist.quaternion.slerp(rot.invert().multiply(qa.setFromAxisAngle(Z,PI*.5)),weight)
 }
 function track(j,dir,base,stretch){
   const axis=A.copy(Y).applyQuaternion(j.q0)
   const target=D.copy(dir).applyQuaternion(inv.copy(base).invert()).normalize()
   j.quaternion.setFromUnitVectors(axis,target).multiply(j.q0)
   j.scale.y=stretch
 }
 // Real attachment points from Pip Hardware, as in the Training Day rig.
 function pistons(l){
   rod.copy(l.high.p0).applyQuaternion(chest).add(W)
   rod.sub(A.copy(l.low.p0).applyQuaternion(B.Pelvis.quaternion).add(B.Pelvis.position))
   const extension=rod.length()/.105
   track(l.low,rod,B.Pelvis.quaternion,extension)
   track(l.high,rod.negate(),chest,extension)
 }
 function pose(dt,speed,vy,grounded,turn,ground,input={}){
   const {push=0,brace:guard=0,hit=0,preload=0,impact=0,ready=0,loadHit=0,sideHit=0,launch=0}=input
   const {x:rx,y:ry,z:rz}=root.position
   const cy=cos(root.rotation.y),sy=sin(root.rotation.y)
   const edge=input.edge
   stepBlend=approach(stepBlend,edge?1:0,edge?64:37,dt)
   const stair=edge?.flight
   const progress=edge?edge.weight*(stair?1:stepBlend):0
   // Stay on the slope under the chassis. An outside shoe may overhang
   // the rail or look down into the gap between the two ramp modules.
   const plane=input.plane
   const gradeX=plane?cy*plane.x-sy*plane.y:0,gradeZ=plane?sy*plane.x+cy*plane.y:0
   const profile=input.ramp,t=profile?.across?rz:rx
   const blend=profile?soften(limit((min(t-profile.start,profile.end-t)+.44)/.48)):0
   const ramp=max(blend,soften(limit((hypot(gradeX,gradeZ)-.05)/.16)))
   const elevation=(x,z)=>{
    const px=rx+cy*x+sy*z,pz=rz-sy*x+cy*z
    // Both shoes follow the same section even at the lip of a ramp.
    const h=profile?(profile.across?ground(rx,pz):ground(px,rz)):ground(px,pz)
    const planeY=gradeX*x+gradeZ*z
    if(!Number.isFinite(h))return planeY
    const surface=limit(h-ry,edge?-.314:-.231,edge?.314:.24)
    if(edge||profile)return surface
    // Reject discontinuities beyond the tread. Keep both the crest
    // and the flat apron wherever they meet the current support.
    const error=surface-planeY
    const correction=error<0?1:ramp
    return surface-error*correction*soften(limit((abs(error)-.032)/.064))
   }
   gait=approach(gait,limit((speed-1.42+.52*min(0,gradeLoad))/1.6),20,dt)
   const run=gait
   gradeLoad=approach(gradeLoad,limit((input.gradeForward||0)*limit(speed/1.09),-.55,.55),10,dt)
   const climb=elevation(.268,0)-elevation(-.268,0)
   const camber=elevation(0,.183)-elevation(0,-.183)
   pitch=approach(pitch,grounded?limit(atan2(climb,.536),-.43,.43):0,12,dt)
   roll=approach(roll,grounded?limit(atan2(camber,.366),-.43,.43):0,12,dt)
   const speedDelta=limit((speed-lastSpeed)/max(.001,dt*11),-1,1)
   acceleration=approach(acceleration,speedDelta,17,dt)
   load=approach(load,acceleration,12,dt)
   lastSpeed=speed
   // Measure centripetal load as well as steering input. The helmet leads
   // the chassis when entering a bend, then stabilises against its bank.
   const sideVelocity=sy*(input.vx||0)+cy*(input.vz||0)
   bank=approach(bank,limit(turn*1.98-sideVelocity*.28,-1,1)*limit(speed/1.2),8,dt)
   headYaw=approach(headYaw,turn*.42,18,dt)
   handLoad=approach(handLoad,push,26,dt)
   kick=approach(kick,max(hit,guard*.58),guard?16:23,dt)
   // Horizontal collision response is separate from ordinary braking.
   // The hips lag, the elbows yield, then the head and trunk recover.
   bump=max(loadHit,bump*Math.exp(-dt*8.7))
   deflect=sideHit||deflect*Math.exp(-dt*10)
   wallLoad=approach(wallLoad,ready,ready>wallLoad?23:10,dt)
   const forwardSpeed=cy*(input.vx||0)-sy*(input.vz||0)
   if(!grounded&&(airTime===0||(previousVy<=0&&vy>1))){
     release(vy,forwardSpeed,dt)
     dropReach=input.walkOff?1-soften(limit(((input.landing??.5)-.30)/.19)):0
     if(dropReach>0){
       // On a step down, carry the front shoe through to first contact.
       const [r,l]=legs
       lead=Math.sign(r.position.x-l.position.x+.023*(r.dq-l.dq))||lead
     }
   }
   if(grounded&&airTime>0)for(const l of legs){
     l.catchX=l.position.x;l.catchPitch=l.pitch;l.catchY=limit(l.position.y-.104,0,.06)*dropReach
     l.slope=l.groundPitch;l.plant=false
   }
   airTime=grounded?0:airTime+dt
   const shock=impact||((grounded&&previousVy<-1)?-previousVy:0)
   previousVy=vy
   if(shock>0){
     rebound+=min(5.6,1.04*shock)
     touchdown=max(limit((shock-1.2)/1.79),.78*dropReach*limit(shock/1.3))
     if(touchdown>.75&&lead)phase=(lead===1?0:.5)+.063*dropReach
     landingSide=limit(sideVelocity*.28+lead*.18,-1,1)*limit(shock/6)
     drift+=.42*landingSide
   }
   touchdown=grounded?max(0,touchdown-dt*7.8):0
   landingSide*=Math.exp(-dt*8.8)
   if(loadHit)rebound+=loadHit*2.9
   // Slightly underdamped leg travel. A large landing gets a small
   // extension after the compression, a short drop barely moves the waist.
   const c=drop,omega=14.5,damp=13.7,e=Math.exp(-damp*dt)
   const a=cos(omega*dt),b=sin(omega*dt)/omega
   drop=limit(e*(c*a+(rebound+damp*c)*b),-.017,.15)
   rebound=e*(rebound*a-((omega*omega+damp*damp)*c+damp*rebound)*b)
   // Travel of the suspension over kerbs and stairs. Restore full extension
   // on takeoff. Absorb the landing at the soft joints, not the root.
   // Approximate the sprung mass with a vertical servo and a damped
   // lateral degree of freedom. Forces use the 8.805 kg Pip study mass.
   const mass=8.805
   if(!grounded||shock>0){supportY=ry;supportV=0}
   else if(progress>0){
     const speedY=limit((ry-lastY)/dt,-2.6,2.6)
     const force=mass*(920*(ry-supportY)+35*speedY-51*supportV)
     supportV+=dt*limit(force/mass,-49,49)
     supportY+=dt*supportV
   }else{
     supportY=approach(supportY,ry,14+7*run,dt);supportV=0
   }
   const verticalOffset=lastY-ry,vertical=limit((ry-lastY)/dt,-1.7,1.7)
   lastY=ry
   // A running stance already compresses the support knee. Keep the
   // stride alive and reserve the deep two-foot dip for a standing jump.
   const moving=drive*(.61+.39*run)
   const gather=soften(limit(preload/.44))
   const springOff=soften(limit((preload-.44)/.56))
   anticipation=gather*(1-springOff)*(1-.78*moving)
   if(preload)liftOff=springOff
   else liftOff*=Math.exp(-dt*8.3)
   if(preload||(!grounded&&!input.walkOff))armBlend=1
   else armBlend=max(0,armBlend-dt*4)
   const eta=input.landing??.5
   const prepare=grounded?0:1-soften(limit((eta-.044)/.21))
   if(!grounded)airborne(dt,vy,forwardSpeed,sideVelocity,eta,input.contactGrade,cy,sy)
   const fold=grounded?0:limit((legs[0].q-legs[0].s+legs[1].q-legs[1].s-1.68)/2.16)
   clearance=approach(clearance,prepare*(1-.72*dropReach),grounded?12:24,dt)
   clock+=dt
   drive=approach(drive,limit(speed/.85),15,dt)
   // Let the shoulders and pelvis finish the swing already in progress
   // as the leg motors take over. Start the blend at zero slope.
   flight=(!grounded&&!input.walkOff)?soften(limit(airTime/.182)):approach(flight,grounded?0:1,grounded?32:17,dt)
   const walk=lastWalk=(grounded?drive*(1-.12*springOff)*(1-soften(touchdown))*(1-.77*wallLoad):pushWalk)*(1-flight)
   const stairs=input.step&&!ramp&&edge?soften(limit((abs(pitch)-.08)/.12)):0
   // Vary cadence with speed but keep the distance covered by the
   // planted shoe within reach. Extra sprint distance goes into flight.
   // Load the downhill heel sooner and roll off later. Count actual
   // ground travel so the stance phase keeps up as gravity adds speed.
   const descent=soften(limit((-gradeLoad-.03)/.325))*run
   const stride=.92+1.06*run+.16*max(0,speed-pipSprint)-.136*ramp*(1-run)-.201*descent
   const stance=(.464-.036*run-.068*ramp+.064*descent)/stride
   const distance=descent&&grounded?hypot(input.vx??speed,input.vz??0):speed
   if(grounded)phase=(phase+dt*distance/stride)%1
   else if(!input.walkOff)carryPhase+=dt*speed/stride*(1-flight)
   // The opposite shoulder and the load transfer follow the same
   // two-tread period as the feet, including when walking downhill.
   const stairReach=stair ? .036+.142*abs(sy)+.037*sy+.086*abs(cy):0
   const stairPhase=stair?(edge.distance+stairReach)/stair.run-.5:0
   let armPhase=phase
   if(stair){
     const diff=(sy>0 ? .5+stairPhase*.5:-stairPhase*.5)-phase
     armPhase=(phase+1+progress*(diff-Math.round(diff)))%1
   }
   const step=(grounded?armPhase:phase+carryPhase)*tau,travel=sin(step),support=cos(2*step-tau*stance)
   // Match vertical velocity through stance and flight. Each free
   // interval follows a parabola under gravity. The loaded leg brakes
   // the descent and then returns the impulse at toe-off.
   const half=phase%.5,seconds=stride/max(speed,1.6)
   const airtime=max(0,.5-stance)*seconds
   const bounce=4.905*airtime*(half<stance?half*(half/stance-1)*seconds:
     (half-stance)*(.5-half)*seconds/max(.0001,.5-stance))
   const compression=limit(anticipation*.95+drop*6.6+kick*.35+.43*bump+.15*wallLoad)
   if(grounded){
     if(shock)spin+=min(1.84,.29*shock)*(.54+.46*launch)
     spin+=1.24*loadHit
     const angle=.042*acceleration+.057*anticipation+.155*gradeLoad
     spin+=dt*(238*(angle-attitude)-21*spin)
     attitude=limit(attitude+spin*dt,-.22,.42)
   }
   const lean=lastLean=limit(attitude+.067*progress+(grounded?walk*(.062+run*.177-.127*descent)+.196*load+.23*compression+.32*max(0,pitch):0)
     +.208*handLoad+.108*kick+.13*wallLoad+.147*bump,-.21,.48)
   // Estimate foot load from stance and transfer. A sloping support
   // or a side impact changes the balance target before the arms follow.
   const stanceLoad=cos(step-PI*stance)*walk+lead*(.54+.33*dropReach)*soften(touchdown)
   // A heel strike precedes the trunk crossing the lip. Permit the
   // trailing heel to leave as soon as the new contact carries the load.
   const transfer=stair?-sin(PI*stairPhase):edge?2*soften(limit((edge.u+.139)/.147))-1:0
   const bias=stanceLoad*(1-progress)+transfer*progress
   const normal=grounded?mass*max(0,9.81+supportV*1.8+shock/dt*.031):0
   let centre=0
   for(const l of legs){
     l.load=normal*limit(.5+.5*bias*l.sign)
     centre+=l.z*l.load/max(1,normal)
   }
   // The deck turns about world X. Resolve its tilt and angular rate
   // in Pip's frame, so facing back or across the beam reverses the
   // appropriate response. A quick roll elicits a faster arm catch.
   const rocker=input.rocker
   const tilt=rocker?rocker.angle:0,rate=rocker?rocker.rate:0
   const risk=rocker?limit(.085+4.7*abs(tilt)+.84*abs(rate)):0
   const downhill=limit(tilt*5.3+rate*.88,-1,1)
   extension=approach(extension,risk,risk>extension?12:5.8,dt)
   correction=approach(correction,cy*downhill,10,dt)
   foreBalance=approach(foreBalance,-sy*downhill,10,dt)
   const desired=grounded?(.295-.104*run+.12*progress)*centre-bank*.039+.051*roll-.042*deflect-.023*correction:0
   const sideLoad=limit(mass*(420*(desired-balance)-31*drift),-186,186)
   drift+=dt*sideLoad/mass;balance=limit(balance+dt*drift,-.098,.098)
   bankVelocity=approach(bankVelocity,drift,13,dt)
   const sway=balance
   const caution=limit(abs(roll)*1.52+abs(pitch)*.67+.63*progress+abs(bankVelocity)*.34)
   const braceTilt=limit(roll*.7+bankVelocity*.13+landingSide*.22,-.35,.35)
   const height=grounded?.559+walk*(-.032-.013*run+.014*support*(1-run)+run*bounce)+.0023*sin(clock*2.46)*(1-walk)*(1-gather)-progress*(.014+.031*(1-abs(transfer)))
    +limit(supportY-ry,-.183,.131)*(1-ramp)-.009*ramp*run-.031*abs(gradeLoad)-.018*flight-drop-.092*anticipation+.010*springOff-.034*handLoad-.037*kick-.028*wallLoad-.026*extension
     :approach(B.Pelvis.position.y,.541-.022*fold,19,dt)
   B.Pelvis.position.set(-.021*foreBalance-.046*compression-.023*load+.02*handLoad-.033*wallLoad-.041*bump,height,sway)
   B.Pelvis.rotation.set(.041*walk*travel-.27*roll-.062*bank,-.087*walk*cos(step)-.055*bank,-.024-.116*lean)
   B.Waist.rotation.set(-.078*correction+.19*braceTilt-.245*bank+.16*deflect-.033*travel*walk+.065*roll,.195*walk*cos(step)+.129*turn,-lean*.87+.081*foreBalance)
   B.Chest.quaternion.copy(B.Chest.q0)
   B.Neck.rotation.set(.063*correction-.15*braceTilt+bank*.232+.149*roll-.009*sin(clock*2.1),headYaw+.045*sin(clock*.97)*(1-drive)-.061*walk*cos(step),lean*.77+.028-.145*clearance-.12*handLoad+.23*pitch-.071*foreBalance)
   B.Helmet.rotation.set(bank*.035,.014*sin(clock*1.33),-.028*compression+.014*support*walk)
   B.Pelvis.updateMatrix()
   for(let i=0;i<2;i++){
     const l=legs[i],k=(phase+.5*i)%1,a=l.a,b=l.b
     // Other chassis can time their own takeoff and landing against this step.
     l.cycle=k;l.stride=stride;l.stance=stance
     const t=limit((k-stance)/(1-stance)),sw=sin(PI*t)
     const planted=k<stance,contact=k/stance
     l.soleDown=grounded&&planted
     const through=(1-stance)*t*(1-t)*(1-2*t)*Math.exp(-(7+10*run)*t*(1-t))
     const dx=stride*(planted?stance*.5-k:stance*(soften(t)-.5)-through*(1-.54*ramp))
     if(!grounded){
       // Forward kinematics for the simulated links. The existing IK
       // pass resolves lateral offsets and loose foam against this pose.
       const j=l.joint.copy(l.hip.position).applyMatrix4(B.Pelvis.matrix)
       const x=j.x+a*sin(l.q)+b*sin(l.s),z=l.lateral
       const down=a*cos(l.q)+b*cos(l.s)
       let y=j.y-sqrt(max(.001,down*down-(z-j.z)**2))
       l.cross=l.cant;l.flex*=Math.exp(-dt*30);l.plant=false;l.contactU=null;l.stairPhase=null
       l.ox=l.oz=l.up=0
       if(input.foot)y+=input.foot(root,l,x,y,z,dt)
       l.position.set(x,y,z)
       continue
     }
     let x=(dx+.203*gradeLoad*ramp)*walk+l.sign*.052*(1-drive)*(1-gather)-.047*l.sign*wallLoad
     const catchStance=soften(touchdown)
     x+=(l.catchX-x)*catchStance
     let z=l.z+l.sign*(.022*compression+.015*handLoad)-bank*.027*sw
     if(planted&&drive>.66){
       if(!l.plant){
         l.pivot.set(rx+cy*x+sy*z,0,rz-sy*x+cy*z)
         l.plant=true
       }
       const px=l.pivot.x-rx,pz=l.pivot.z-rz
       const slack=.084+.092*catchStance
       l.ox=limit(cy*px-sy*pz-x,-slack,slack)
       l.oz=limit(sy*px+cy*pz-z,-.066,.066)
     }else{
       l.plant=false;l.ox*=Math.exp(-dt*25);l.oz*=Math.exp(-dt*25)
     }
     x+=l.ox;z+=l.oz
     const mid=elevation(x,z),front=elevation(x+.115,z),back=elevation(x-.09,z)
     const side=elevation(x,z+.071)-elevation(x,z-.071)
     const grade=front-back
     const riser=abs(grade)>.134
     // Prefer a whole tread over straddling the edge. A trailing toe can
     // rest over a drop, but never poke through the next riser.
     const soleHeight=riser?max(front,mid,back):mid
     l.slope=approach(l.slope,grounded&&!riser?atan2(grade,.205):0,32,dt)
     l.cross=approach(l.cross,grounded&&abs(side)<.104?-atan2(side,.142):0,31,dt)
     let target=edge&&edge.weight>0?0:soleHeight
     if(profile&&!edge){
       // Support the actual ends of the tread at the concave entry.
       // At a crest the middle of the sole may still be the only contact.
       const c=cos(l.slope),s=sin(l.slope)
       const heel=elevation(x-.09*c+.104*s,z)+.09*s
       const toe=elevation(x+.175*c+.104*s,z)-.175*s
       target=max(target,max(heel,toe)+.104*(c-1)-.055*l.slope*l.slope)
     }
     l.up=grounded&&!shock?max(target,approach(l.up+verticalOffset,target,32,dt)):target
     // Follow the continuous support plane directly on descents. Delayed
     // downward tracking here makes the heel float and the knee snap.
     l.up+=(target-l.up)*max(ramp,progress)
     const rollOff=max(springOff*.19*(1-ramp)*(1-sw),walk*(.24+.16*run)*(1-.29*ramp)*(planted?soften(limit((contact-.54)/.46)):1-soften(limit(t/.38))))
     const heel=walk*.088*(1-.35*ramp)*(planted?1-soften(limit(contact/.29)):soften(limit((t-.78)/.22)))
     // At heel strike the ankle sits behind its flat-foot position.
     // Move it forward as the sole rolls flat, keeping the heel planted.
     const ax=.068*(1-cos(rollOff))+.077*sin(rollOff)-.104*sin(heel)-.078*(1-cos(heel))
     const ay=.068*sin(rollOff)-.077*(1-cos(rollOff))+.078*sin(heel)-.104*(1-cos(heel))
     // Ease into and out of the swing with a short toe push. On
     // a grade, keep the knee closer to the body's centre line.
     const arc=sw*sw*(1+.27*run*cos(PI*t))
     const lift=arc*(.085+.088*run+.059*stairs)*(1-.22*ramp)
     const lookAhead=input.step&&rz<0 ? .167 : .237
     const leadStep=grounded&&!edge&&!planted?max(0,elevation(x+lookAhead,z)-target)*sw*(1-ramp):0
     let y=.104+l.up+walk*lift+leadStep+catchStance*l.catchY
     const shift=ax*cos(l.slope)-ay*sin(l.slope)
     x+=shift*cos(.083);z+=l.sign*shift*sin(.083)
     y+=ay*cos(l.slope)+ax*sin(l.slope)+.055*(l.slope*l.slope+l.cross*l.cross)
     l.pitch=l.slope-rollOff+heel-walk*arc*(.29+.43*run)*(1-.36*ramp)*cos(t*PI)
     l.pitch+=(l.catchPitch-l.pitch)*catchStance
     l.flex=rollOff+walk*sw*.064
     if(!progress||stair)l.contactU=null
     if(!stair)l.stairPhase=null
     if(stair){
       // Short flights. Alternate the fixed contact on consecutive
       // treads. A full swing traverses two rises. Reverse this same
       // trajectory on descent, so the leading heel stays out of the lip.
       const {run:depth,top}=stair
       const forward=sy,side=-cy
       const along=edge.distance+l.z*side
       const cycle=stairPhase+l.z*side/depth
       const rest=soften(limit(1-drive/.7))
       const aim=cycle+(Math.floor(cycle+.665)-cycle)*rest
       if(l.stairPhase===null||abs(l.stairPhase-cycle)>.65)l.stairPhase=cycle
       const rate=dt*max(4.8,speed/depth+.5)
       const q=l.stairPhase=limit(aim,l.stairPhase-rate,l.stairPhase+rate)
       const j=Math.floor(q),t=q-j,held=(j&1)!==i
       if(progress>.5)l.soleDown=held
       const a=held?j+1:j
       const travel=held?0:soften(limit((t-.20)/.71))
       const dh=held?0:(top(a+1)-top(a))*soften(limit(t/.28))
            +(top(a+2)-top(a+1))*soften(limit((t-.29)/.27))
       const arc=held?0:sin(PI*t)**2
       const delta=(a+2*travel)*depth-stairReach-along
       const lift=top(a)+dh+.035*arc+.104-ry
       x+=(delta*forward-x)*progress
       z+=(l.z+delta*side-z)*progress
       y+=(lift-y)*progress
       l.pitch+=(.055*forward*arc-l.pitch)*progress
       l.flex*=1-progress
       l.cross*=1-progress
       // Shorten the last flat stride before the first riser.
       if(edge.distance<-.273){
         const over=max(0,edge.distance+x*forward+z*side+stairReach)
         x-=forward*over;z-=side*over
         // Keep the heel and toe clear during the blend to a flat stride.
         const pitch=sin(l.pitch)
         y=max(y,.104*cos(l.pitch)+max(.104*pitch,-.068*pitch-.11*min(0,sin(l.pitch+l.flex)))-ry)
       }
     }else if(progress>0){
       // Anchor each sole on its own tread. The lead shoe clears the
       // vertical face before swinging through. The rear heel unloads
       // after the load crosses to the upper shoe. Reverse for descent.
       const u=limit(edge.u,-.274,.274)
       const forward=cy*edge.nx-sy*edge.nz,side=sy*edge.nx+cy*edge.nz
       const through=soften(limit((abs(forward)-.32)/.55))
       // At walking speed contact follows distance. At a stop, finish
       // the nearest plant at a finite swing rate, including small nudges.
       const rest=soften(limit(1-drive/.68))
       const high=u>(i?.082:-.128)
       const aim=u+((high?(i?.274:0):(i?-.08:-.274))-u)*rest
       if(l.contactU===null||abs(u-l.contactU)>.371)l.contactU=u
       const rate=dt*max(1.51,speed+.24)
       const q=l.contactU=limit(aim,l.contactU-rate,l.contactU+rate)
       const climb=soften(limit(i?(q+.079)/.199:(q+.274)/.176))
       const across=soften(limit(i?(q-.069)/.205:(q+.218)/.205))
       const heel=(i?-.228:-.401)+.548*across-u+.043*(1-forward)
       const offset=limit(heel*forward,-.336,.336)
       const strideWeight=progress*through
       x+=(offset-x)*strideWeight
       z+=(l.z-z)*progress
       // On a traverse give the uphill foot its full height even if
       // the chassis is almost parallel to the riser.
       const lateral=soften(limit((u+z*side+.118)/.15))
       // Settle a half-finished swing when the stick is released.
       const plantedX=(1-across)*min(-.219-u,-.032)+across*max(.136-u,.035)
       x+=(plantedX*forward-x)*rest*strideWeight
       const portion=lateral+(climb-lateral)*through
       const lift=(.024*sin(PI*portion)+.012*sin(PI*across)*through)*(1-rest)
       const goal=edge.low+edge.rise*portion+.104+lift-ry
       y+=(goal-y)*progress
       l.pitch=l.pitch*(1-progress)-forward*.086*sin(PI*portion)*progress
       l.flex*=1-progress
       // Limit the final flat-running stride before the lift. Include
       // toe length, heel offset and the projected width on oblique entry.
       if(edge.u<-.222&&abs(forward)>.56){
         const nose=.174+.038*forward+.086*abs(side)
         const into=edge.u+forward*x+side*z+nose
         const release=soften(limit((-edge.u-.222)/.051))
         x-=release*max(0,into)/forward
       }
     }
     if(input.foot)y+=input.foot(root,l,x,y,z,dt)
     l.position.set(x,y,z)
     l.joint.copy(l.hip.position).applyMatrix4(B.Pelvis.matrix)
     const reach=(a+b-.0025-.004*run-.011*ramp-.011*progress)**2-(x-l.joint.x)**2-(z-l.joint.z)**2
     if(grounded&&reach>0){
       const cap=y+sqrt(reach)-l.joint.y+height
       const old=B.Pelvis.position.y,bound=max(height-.135,cap)
       const band=.046*run+.048*ramp+.034*progress
       const soft=max(0,band-abs(old-bound))
       B.Pelvis.position.y=min(old,bound)-soft*soft/max(.00001,4*band)
     }
   }
   B.Pelvis.updateMatrix()
   chest.copy(B.Pelvis.quaternion).multiply(B.Waist.quaternion)
   W.copy(B.Chest.p0).applyQuaternion(chest).add(A.copy(B.Waist.p0).applyMatrix4(B.Pelvis.matrix))
   for(const l of legs){
     const {x,y,z}=l.position,{a,b,sign}=l
     const j=l.joint.copy(l.hip.position).applyMatrix4(B.Pelvis.matrix)
     const fwd=x-j.x,down=j.y-y,lat=z-j.z
     const r=hypot(down,lat),len=limit(hypot(r,fwd),.142,a+b-.00002)
     const bend=Math.acos(limit((len*len-a*a-b*b)/(2*a*b),-1,1))
     const thigh=atan2(fwd,r)+atan2(b*sin(bend),a+b*cos(bend))
     if(grounded){
       // Carry measured joint velocities through takeoff, filtering
       // single-tick changes when a sole first encounters a riser.
       l.dq=approach(l.dq,limit((thigh-l.q)/dt,-9,9),34,dt)
       l.ds=approach(l.ds,limit((thigh-bend-l.s)/dt,-11,11),34,dt)
       l.q=thigh;l.s=thigh-bend
     }
     rot.setFromAxisAngle(X,-atan2(lat,down))
     rot.multiply(qa.setFromAxisAngle(Z,thigh))
     l.hip.quaternion.copy(B.Pelvis.quaternion).invert().multiply(rot)
     l.knee.quaternion.setFromAxisAngle(Z,-bend)
     l.ankle.quaternion.copy(rot.multiply(l.knee.quaternion)).invert()
     l.ankle.quaternion.multiply(qa.setFromAxisAngle(Y,-sign*.083)).multiply(qa.setFromAxisAngle(X,l.cross)).multiply(qa.setFromAxisAngle(Z,l.pitch))
     l.toe.rotation.z=l.flex
     // Swing opposite the leading foot, with outward balance on landings.
     const pump=-sign*cos(step-PI*stance+.28)*(.48+.31*run)*walk
     const counter=sign*limit(.83*(legs[0].q-legs[1].q)+.016*(legs[0].dq-legs[1].dq),-.69,.69)
     const jump=flight*(1-.7*dropReach)
     const reach=jump*(.29-counter+.32*lean)+.43*liftOff
     const regular=.28*max(0,-gradeLoad)+.58*caution+abs(roll)*.47+abs(bank)*.29+jump*(.27+.31*fold)+.53*clearance+drop*2.6+kick*.155+sign*braceTilt
     // Open the elbows, bias the uphill arm and keep the hands loose.
     // Retain arm swing on the centreline and blend back on release.
     const spread=regular+(1.14-.75*regular)*extension-sign*.087*correction
     const swingThrough=jump*(.26*fold-.21*prepare)+.17*caution+.049*limit(spin,-2,2)
     l.arm.quaternion.copy(l.arm.q0)
     l.arm.quaternion.premultiply(qa.setFromAxisAngle(X,-sign*spread))
     // Preserve angular velocity through the switch from stride to
     // free flight. Limit motor acceleration on the way into the catch.
     const shoulder=(pump*(1-.48*progress)-.39*walk)*(1-.79*extension)+reach+swingThrough-.36*anticipation+.29*kick-.18*foreBalance
     const elbow=.174+.21*caution+(walk*(.38+.66*run)+.18*pump)*(1-.82*extension)+.12*extension+jump*(.65+.33*fold)+kick*.53
     const blend=soften(limit(armBlend*2))
     l.shoulderV=armSpeed(l.shoulderDrive,l.shoulderV,shoulder,blend,dt)
     l.elbowV=armSpeed(l.elbowDrive,l.elbowV,elbow,blend,dt)
     l.shoulderDrive=blend?l.shoulderDrive+l.shoulderV*dt:shoulder
     l.elbowDrive=blend?l.elbowDrive+l.elbowV*dt:elbow
     l.arm.quaternion.premultiply(qa.setFromAxisAngle(Z,l.shoulderDrive))
     l.elbow.rotation.z=l.elbowDrive
     l.roll.quaternion.copy(l.roll.q0);l.roll.rotateY(sign*(.38*walk+.19*fold+.15*pump))
     l.wrist.quaternion.copy(l.wrist.q0);l.wrist.rotateZ(-.14*walk+.092*pump)
     const palm=input.palms?.[sign>0?0:1]??Infinity
     const front=input.palms?.[2]??Infinity
     const protect=ready*(Number.isFinite(palm)?1:Number.isFinite(front)?.78:.12)
     const raise=max(protect,guard*.85)
     l.guard=approach(l.guard,raise,raise>l.guard?31:12,dt)
     if(handLoad>.001)brace(l,handLoad)
     const gap=min(palm,front+.045)
     const wrist=limit(gap-.05,.112,.41)
     brace(l,l.guard*(1-handLoad),wrist,.792-.043*bump+.018*sign*deflect)
     const grip=limit(.31*walk+.45*run*walk+.23*flight-.32*handLoad+.2*kick-.55*l.guard-.35*extension,-.28,.81)
     l.thumb.quaternion.copy(l.thumb.q0);l.thumb.rotateY(-sign*.36*grip)
     for(let n=0;n<5;n++){
       const [first,tip]=l.fingers[n]
       first.quaternion.copy(first.q0);first.rotateZ(-(n===4?.28:.64)*grip)
       tip.quaternion.copy(tip.q0);tip.rotateZ(-(n===4?.33:.89)*grip)
     }
     pistons(l)
     const target=.052*walk*sin(step*2+.51)+.075*load-.121*kick-.19*bump+.065*vertical+.025*sin(clock*3.5+sign)
     const n=Math.ceil(dt*100),h=dt/n
     if(shock)l.rate-=min(shock,7)*.61
     for(let i=0;i<n;i++){
      l.rate+=h*((355+sign*36)*(target-l.spring)-10*l.rate)
      l.spring+=h*l.rate
     }
     l.antenna.quaternion.copy(l.antenna.q0)
     l.antenna.rotateZ(limit(l.spring,-.29,.29))
     l.antenna.rotateX(.091*bank)
   }
   root.updateMatrixWorld(true)
 }
 return {root,pose,legs,reset,dip:()=>limit(B.Pelvis.position.y-.559,-.15,.046)}
}
