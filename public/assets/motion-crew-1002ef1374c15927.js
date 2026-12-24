import * as T from 'three/webgpu'
import {bytes} from 'motion-profile'
import {approach,limit} from 'motion-actor'
const {sin,cos,min,max,hypot,atan2,sqrt,acos,PI}=Math
const X=new T.Vector3(1,0,0),Y=new T.Vector3(0,1,0),Z=new T.Vector3(0,0,1)

// Racer's display pose has two different glove sizes and one closed fist.
// Refit its rigid panels once in bind space. The parked and moving variants
// share this lighter three-digit mesh, with the original wrist couplings.
function fitGloves(links,bones,rest,bind,size){
 const edits=new Map(),omit=new Set(),inverse=bind.clone().invert()
 for(const [side,sign] of [['R',1],['L',-1]]){
  const hand=links['Wrist.'+side],finger=name=>links[name+'.'+side+' 1']
  const scale=.91/finger('Outer').scale.x
  hand.scale.setScalar(scale)
  // Centre the two opposing pads on the shield. Both distal links must
  // stay on their own hinge axes when the spread changes.
  for(const [name,d] of [['Index',-1],['Outer',1]]){
   const joint=finger(name)
   joint.position.z=sign*d*.0098*size*joint.scale.x
   joint.position.y=-.0395*size*joint.scale.x
   joint.rotation.set(-sign*d*.085,0,.29,'XZY')
   joint.children[0].rotation.set(0,0,.53)
  }
  const thumb=finger('Thumb')
  thumb.rotation.set(-sign*.72,sign*.96,.43,'XZY')
  thumb.children[0].rotation.set(0,0,.62)
  const unused=finger('Middle')
  omit.add(bones.indexOf(unused));omit.add(bones.indexOf(unused.children[0]))
  hand.updateWorldMatrix(true,true)
  hand.traverse(b=>{
   const i=bones.indexOf(b)
   if(omit.has(i))return
   const local=rest[i].clone().invert().multiply(bind)
   const matrix=inverse.clone().multiply(b.matrixWorld).multiply(local)
   edits.set(i,{matrix,socket:b===hand?new T.Vector3().setFromMatrixPosition(local.clone().invert()):null})
   b.q0.copy(b.quaternion)
  })
 }
 const p=new T.Vector3()
 return (g,skin)=>{
  const {position,normal}=g.attributes
  let removed=false
  for(let j=0;j<position.count;j++){
   const id=skin[j*4],edit=edits.get(id)
   if(omit.has(id)){removed=true;continue}
   if(!edit)continue
   p.fromBufferAttribute(position,j)
   // The 12.32 mm ball remains at the machined bore diameter.
   if(edit.socket&&Math.abs(p.distanceTo(edit.socket)-.01232)<.000012)continue
   p.applyMatrix4(edit.matrix)
   position.setXYZ(j,p.x,p.y,p.z)
   p.fromBufferAttribute(normal,j).transformDirection(edit.matrix)
   normal.setXYZ(j,p.x,p.y,p.z)
  }
  if(!removed)return
  // Each rigid triangle is guaranteed a single owner by bind_guests.py.
  const index=g.index.array
  let count=0
  for(let i=0;i<index.length;i+=3){
   if(omit.has(skin[4*index[i]]))continue
   index[count++]=index[i];index[count++]=index[i+1];index[count++]=index[i+2]
  }
  g.setIndex(new T.BufferAttribute(index.slice(0,count),1))
 }
}

// Racer has a 40 cm leg and a rigid shoe. Drive its contacts by the
// distance travelled instead of stretching the longer training stride.
function sprinter(){
 const smooth=x=>{x=limit(x);return x*x*(3-2*x)}
 let phase,stride,contact,run,drive,bend,thrust,brake,accel,lean,weight,air,last,settle,free,leadLeg,fly,dip
 let ramp,banked,gx,gz,plane,apron,deck,blend
 let stairs,climb,along,step,base,park,rest,shock,recoil,deflect
 const q=new T.Quaternion(),rot=new T.Euler()
 function reset(){
  phase=.08;stride=.92;contact=.31;leadLeg=1;fly=0
  dip=run=drive=bend=thrust=brake=accel=lean=air=last=settle=free=0
  weight=1;climb=shock=recoil=deflect=0;stairs=null;park=null
 }
 reset()
 function pose(h,v,on,turn,flat,input,reach,pelvis,torso,neck,head,root){
  const speed=hypot(input.vx||0,input.vz||0)
  const edge=input.edge
  stairs=edge?.flight||edge?.treads
  // Keep the running cycle through an impact. A hand brace, one
  // raised foot or a decaying impulse must never switch leg lengths.
  // The retaining shoe and vinyl mat are small enough to clear in a
  // normal stride. Keep the current cycle during that short loss of support.
  const shortDrop=!on&&input.walkOff&&input.landing<.14&&weight>.5
  // Keep Racer's own stride on continuous slopes. Summit's curved track
  // has a changing cross slope, so it has a terrain normal but no straight
  // ramp profile. Leave the balance deck and discrete steps to their solvers.
  const supported=on&&!edge&&!input.rocker
  ramp=supported&&input.ramp
  banked=supported&&!ramp&&!flat
  gx=gz=blend=0
  if(ramp){
   // Express the ramp and its two level landings in chassis coordinates.
   const {across,slope,start,rib}=ramp,{position,rotation}=root
   plane=ramp.base+rib+slope*((across?position.z:position.x)-start)-position.y
   apron=ramp.apron-position.y;deck=ramp.deck-position.y
   gx=slope*(across?-sin(rotation.y):cos(rotation.y))
   gz=slope*(across?cos(rotation.y):sin(rotation.y))
   blend=smooth(.5+min(plane-apron,deck-plane)/(.72*Math.abs(slope)))
  }else if(banked){
   const cy=cos(root.rotation.y),sy=sin(root.rotation.y)
   gx=cy*input.plane.x-sy*input.plane.y
   gz=sy*input.plane.x+cy*input.plane.y
   blend=smooth(hypot(gx,gz)/.20)
  }
  const target=(flat||ramp||banked||shortDrop)&&!input.preload&&!input.charge?1:0
  const push=limit(input.push||0)
  shock=max(shock*Math.exp(-h*14),input.loadHit||0,input.hit||0)
  recoil=approach(recoil,shock,shock>recoil?32:15,h)
  deflect=input.sideHit||deflect*Math.exp(-h*12)
  weight=approach(weight,target,target>weight?17:39,h)
  if(!on&&!shortDrop)weight=0
  drive=approach(drive,limit(speed/1.32),speed>1?25:20,h)
  run=approach(run,limit((v-1.96)/4.24),18,h)
  air=approach(air,on||shortDrop?0:1,on?25:19,h)
  thrust=approach(thrust,input.burst>0?1:0,input.burst>0?30:15,h)
  bend=approach(bend,-turn*drive,Math.abs(turn)>.1?18:8,h)
  accel=approach(accel,limit((v-last)/max(.001,h*24),-1,1),14,h)
  last=v
  brake=approach(brake,limit(-accel*1.4),17,h)
  settle=max(settle*Math.exp(-h*12),limit((input.impact||0)/3.9))
  // Cover the extra sprint distance in the air. Retain a constant
  // sweep speed under load, including while the dash motor is active.
  const rate=1.48+.19*min(v,2.54)+.105*limit(v-2.54,0,3.66)+.108*max(0,v-6.2)
  stride=limit(v/rate,.74,3.45)
  contact=.295+.032*run-.068*blend
  if(on||shortDrop)phase=(phase+h*min(speed/stride,2.88))%1
  // Number the centres of the real steps, including both landings.
  // Use the shared placement solver for side steps and jumping.
  climb=0
  if(on&&stairs&&!input.preload){
   along=cos(root.rotation.y)*edge.nx-sin(root.rotation.y)*edge.nz
   step=edge.distance/stairs.run+.5
   base=root.position.y
   climb=edge.weight*smooth((Math.abs(along)-.82)/.16)
   weight=min(weight,1-climb)
  }
  // Predict where braking will finish and hold that tread through the stop.
  rest=climb?limit((.96-drive)/.94):0
  if(!rest)park=null
  else{
   const coast=((input.vx||0)*edge.nx+(input.vz||0)*edge.nz)/22
   if(park===null)park=Math.floor(step+.56+coast/stairs.run)
   rest*=1-smooth((Math.abs(park-step)-.64)/.23)
   if(!rest)park=null
  }
  free=limit(weight+air+climb)
  if(on||shortDrop)leadLeg=phase<.5?-1:1
  fly=input.walkOff?0:air*smooth((input.landing-.025)/.17)
  // One continuous compression per footfall. Both the body and the
  // ankle pass through the support phase without a velocity break.
  const load=cos(4*PI*(phase-.5*contact/stride))
  const pulse=-drive*(.009+.004*run)*load
  const low=.466-.028*drive-.012*run-.036*thrust-.034*brake-.042*settle-.022*recoil-.022*push
  const side=.009*drive*sin(2*PI*phase)+.049*bend
  const height=low+pulse*(1-.74*thrust)
  // Keep the camera coupled to slow chassis weight shifts only.
  dip=approach(dip,weight*(low-.466)+(1-weight-climb)*(pelvis.position.y-.466)-.054*climb,8,h)
  pelvis.position.y+=weight*(height-pelvis.position.y)
  pelvis.position.x+=weight*(-.015+.011*drive+.031*thrust-.025*brake-.023*recoil-.018*push-pelvis.position.x)
  pelvis.position.z+=weight*(side-pelvis.position.z)
  let twist=cos((phase+.137)*PI*2)*drive*(1-reach)
  lean=.105+.105*drive+.139*run+.28*thrust+.138*accel-.11*brake+.045*settle
  lean+=.14*gx*blend+.072*recoil+.07*push+.035*reach
  if(climb){
   // The chassis moves along the mean grade while each foot tracks
   // discrete heights. Keep the knees flexed over the support shoe.
   const n=Math.floor(step),a=stairs.top(n),b=stairs.top(n+1)
   const rise=a+(b-a)*(step-n)-base
   const centre=.412+rise+.005*cos(2*PI*step)-.032*rest
   pelvis.position.y+=climb*(centre-pelvis.position.y)
   pelvis.position.x+=climb*(-.027-pelvis.position.x)
   pelvis.position.z+=climb*(-.017*cos(PI*step)-pelvis.position.z)
   twist+=climb*(drive*along*sin(PI*step)-twist)
   lean+=climb*(.13+drive*(.085+.126*along)-lean)
  }
  // A level visor, counter-rotating shoulders and a turn led by the
  // outside foot keep the silhouette quiet while the limbs cycle.
  pelvis.quaternion.slerp(q.setFromEuler(rot.set(.059*bend-.54*gz*blend,-.066*twist,-.19*lean)),free)
  torso.quaternion.slerp(q.setFromEuler(rot.set(.32*bend+.10*deflect+.36*gz*blend,.155*twist-.115*bend,-.81*lean)),free)
  neck.quaternion.slerp(q.setFromEuler(rot.set(-.11*bend,-.061*twist-.13*bend,.66*lean)),free)
  head.quaternion.slerp(q.setFromEuler(rot.set(0,-.035*twist,.11*lean)),free)
 }
 // Minimum ankle height for a rigid shoe on a plane. Project its heel,
 // toe and outer edge onto the surface normal after pitch and roll.
 function sole(h,x,z,pitch,cross){
  const a=cos(cross)-z*sin(cross),p=sin(pitch),q=cos(pitch)
  const dx=a*p-x*q
  return h*(a*q+x*p)+max(-.146*dx,.083*dx)+.080*Math.abs(sin(cross)+z*cos(cross))
 }
 // Fit a plane under each rigid sole through Summit's banked turns.
 // A probe beyond the lip must not pull a shoe down to the floor below.
 function sample(ground,px,py,pz,expected){
  const y=ground(px,pz)-py
  return Math.abs(y-expected)<.046?y:expected
 }
 function foot(leg,root,ground){
  const l=leg.base,s=l.sign,t=leg.target
  const k=(phase+(s>0?0:.5))%1,c=contact/stride
  if(weight>.5)leg.soleDown=k<c
  const u=limit((k-c)/(1-c)),push=smooth((k/c-.43)/.69)
  const tail=push*(1-smooth(u/.43))
  // Constant velocity in stance. The heel lifts over a fixed toe and
  // folds under the hip, then the front shoe uncurls before contact.
  const d=u*(1-u),roll=(.25+.10*run)*tail
  // The return stroke starts and ends at belt speed. Decelerate
  // before reaching full knee extension, especially on the downswing.
  const follow=d*(1-2*u)*Math.exp(-(6+2.8*run+4*thrust)*d)
  const x=contact*.38-stride*min(k,c)+contact*smooth(u)-(stride-contact)*follow
  const toe=.146*(1-cos(roll))+leg.clearance*sin(roll)
  const lift=sin(PI*u)**2
  const heel=.146*sin(roll)-leg.clearance*(1-cos(roll))
  const pitch=-roll-lift*(.41+.47*run)*(.43+cos(u*PI))
  const swing=heel+lift*(.12+.033*run)*(1+.46*cos(PI*u))
  const ax=x+toe-.133*lift*(1-u)
  const idle=.044*s-.02
  const width=.14-.019*drive-.016*run+.022*brake
  const aim=idle+drive*(ax-idle)+.105*gx*blend
  t.x+=weight*(aim-t.x)
  t.z+=weight*(s*(width+.012*lift*drive)+.023*bend*lift-t.z)
  let y=leg.clearance+drive*swing,angle=drive*pitch
  if(ramp||banked){
   // Account for toe splay. The leading shoe can reach a landing first.
   const ca=cos(.104),sa=s*sin(.104)
   let x=ca*gx+sa*gz,z=ca*gz-sa*gx
   let under=gx*t.x+gz*t.z,slope=1
   if(ramp){
    under+=plane
    const half=.116*Math.abs(x)+.08*Math.abs(z)
    const centre=under+.032*x
    slope=(limit(centre+half,apron,deck)-limit(centre-half,apron,deck))/(2*half)
   }else{
    // Transform the footprint into the world, including the toe splay.
    const a=s*.104-root.rotation.y,c=cos(a),d=sin(a)
    const cy=cos(root.rotation.y),sy=sin(root.rotation.y)
    const cx=.032+leg.clearance*x,cz=leg.clearance*z
    const px=root.position.x+cy*t.x+sy*t.z+c*cx-d*cz
    const pz=root.position.z-sy*t.x+cy*t.z+d*cx+c*cz
    const py=root.position.y,mid=under+cx*x+cz*z
    const fx=.11*c,fz=.11*d,lx=.06*d,lz=.06*c
    const front=mid+.11*x,back=mid-.11*x,side=.06*z
    const fr=sample(ground,px+fx-lx,py,pz+fz+lz,front+side)
    const fl=sample(ground,px+fx+lx,py,pz+fz-lz,front-side)
    const hr=sample(ground,px-fx-lx,py,pz-fz+lz,back+side)
    const hl=sample(ground,px-fx+lx,py,pz-fz-lz,back-side)
    x=(fr+fl-hr-hl)/.44;z=(fr+hr-fl-hl)/.24
    // On twisted sections keep the higher diagonal in contact.
    under=.5*max(fr+hl,fl+hr)-cx*x-cz*z
   }
   const roll=-atan2(slope*z,1)
   const tilt=atan2(slope*x*cos(roll),1)
   angle+=tilt
   leg.cross+=weight*(roll-leg.cross)
   const bank=sole(leg.clearance,x,z,angle,roll)
   if(ramp){
    const flat=sole(leg.clearance,0,0,angle,roll)
    const surface=limit(under,apron,deck)
    y=max(surface+y*Math.hypot(1,slope*ramp.slope),limit(under+bank,apron+flat,deck+flat))
   }else{
    y=under+max(y*hypot(1,x,z),bank)
   }
  }
  t.y+=weight*(y-t.y)
  leg.pitch+=weight*(angle-leg.pitch)
  // Hold an asymmetric sprint pose through flight, with the trailing
  // foot tucked and the other knee driving forward.
  if(fly>0){
   const lead=s*leadLeg
   t.x+=fly*(.157*lead-.071-t.x)
   t.z+=fly*(s*.118-t.z)
   t.y+=fly*(leg.clearance+.153-.037*lead-t.y)
   leg.pitch+=fly*(-.35+.30*lead-leg.pitch)
  }
  leg.pump=-cos((k+.141)*2*PI)*drive
  leg.pump+=fly*(-s*leadLeg-leg.pump)
  if(climb){
   // One contact per tread. Run the same path backwards for descent.
   // Lift over each lip before passing it, delaying toe travel on the
   // shallow gallery treads where the entire shoe only just fits.
   const depth=stairs.run,parity=s>0?1:0
   const n=2*Math.floor((step+.265-parity)*.5)+parity
   const u=limit((step-n-.21)/1.525),lag=depth<.4?.205:.163
   if(climb>.5)leg.soleDown=u===0||u===1
   const across=smooth((u-lag)/(1-lag))
   let offset=(n+2*across-step)*depth
   const first=stairs.top(n),next=stairs.top(n+1),last=stairs.top(n+2)
   let y=first+(next-first)*smooth(u/.235)+(last-next)*smooth((u-.34)/(depth<.4?.233:.299))
   const arc=sin(PI*u)**2*(1-rest)
   if(park!==null){
    // Finish the last step on release. Keep each shoe inside the
    // lip before lowering it. Reverse the order when starting again.
    const margin=max(0,depth*.5-.164)
    const goal=(park-step)*depth
    const stop=goal+limit(-goal,-margin,margin)
    const rise=stairs.top(park)-y
    const raise=smooth(rest/.516),place=smooth((rest-.484)/.516)
    const early=smooth((goal-offset)/.065)
    offset+=(stop-offset)*(raise+(place-raise)*early)
    y+=rise*(place+(raise-place)*early)
   }
   t.x+=climb*(offset*along-.033-t.x)
   t.z+=climb*(s*.117-t.z)
   t.y+=climb*(y+.010*arc+leg.clearance-base-t.y)
   leg.pitch+=climb*(.038*along*arc-leg.pitch)
   leg.pump+=climb*(drive*s*along*.67*sin(PI*step)-leg.pump)
  }
 }
 function arms(leg,sweep,elbow,spread){
  const pump=leg.pump
  const swing=-.29-.19*drive+(.60+.23*run)*pump+lean-.61*thrust
  const flex=.94+.37*drive+.11*run+.22*pump-.40*thrust
  const wide=.25+.039*drive+.08*Math.abs(bend)+.067*max(0,-pump)+.085*thrust
  leg.sweep=sweep+free*(swing-sweep)
  leg.flex=elbow+free*(flex-elbow)
  leg.spread=spread+free*(wide-spread)
 }
 return {pose,foot,arms,reset,dip:()=>dip}
}

// The docks use Blender's -Y forward. The game uses +X forward. Work in
// player metres, including the scales of the two enlarged display models.
function guest(dock,rig,frog,driver){
 const size=dock.scale.x,body=new T.Group()
 body.name=frog?'Frog 09':'Racer 02'
 const bind=new T.Matrix4().makeRotationY(PI/2)
 bind.scale(new T.Vector3(size,size,size))
 const bones=rig.links.map(([name])=>{const b=new T.Bone();b.name=body.name+' · '+name;return b})
 const links=Object.fromEntries(rig.links.map(([name],i)=>[name,bones[i]]))
 const rest=rig.links.map(([,,matrix])=>{
  const world=new T.Matrix4().fromArray(matrix)
  world.elements[12]*=size;world.elements[13]*=size;world.elements[14]*=size
  return world
 })
 for(const [i,[,parent]] of rig.links.entries()){
  const b=bones[i],m=parent<0?rest[i]:rest[parent].clone().invert().multiply(rest[i])
  m.decompose(b.position,b.quaternion,b.scale)
  b.q0=b.quaternion.clone()
  ;(parent<0?body:bones[parent]).add(b)
 }
 body.updateMatrixWorld(true)
 const gloves=frog?null:fitGloves(links,bones,rest,bind,size)
 const skeleton=new T.Skeleton(bones)
 const ids=bytes(rig.ids)
 const flex=new Map(rig.gaiter),pelvisID=bones.indexOf(links.Pelvis)
 let ptr=0
 dock.traverse(o=>{
  if(!o.isMesh)return
  const g=o.geometry,n=g.attributes.position.count
  const idx=new Uint16Array(4*n),weight=new Float32Array(4*n)
  for(let i=0;i<n;i++,ptr++){
   idx[i*4]=ids[ptr];weight[i*4]=1
   if(flex.size&&flex.has(ptr)){
    const w=flex.get(ptr)
    idx[i*4+1]=pelvisID;weight[i*4]=1-w;weight[i*4+1]=w
   }
  }
  gloves?.(g,idx)
  // Share the existing vertex, index, texture and normal buffers with the dock.
  g.setAttribute('skinIndex',new T.BufferAttribute(idx,4))
  g.setAttribute('skinWeight',new T.BufferAttribute(weight,4))
  const mesh=new T.SkinnedMesh(g,o.material)
  body.add(mesh);mesh.bind(skeleton,bind)
  mesh.name=body.name+' · '+o.material.name
  mesh.frustumCulled=false;mesh.castShadow=o.castShadow;mesh.receiveShadow=true
 })
 if(ptr!==ids.length)throw Error(body.name+' joint registration changed')
 const pelvis=links.Pelvis,torso=links.Thorax||links.Waist,head=links['Sensor beam']||links.Helmet
 const src=driver.root,hip=src.getObjectByName('Pelvis'),waist=src.getObjectByName('Waist')
 const neck=src.getObjectByName('Neck'),helmet=src.getObjectByName('Helmet')
 const restHeight=pelvis.position.y
 const legs=['R','L'].map((side,i)=>{
  const joint=name=>links[name+'.'+side]
  const l=joint('Knee'),hock=joint('Hock'),ankle=joint('Ankle')
  const fingers=(frog?['Index','Middle','Outer','Thumb']:['Outer','Index','Thumb']).map((name,k)=>{
   const first=links[name+'.'+side+(frog?' • base':' 1')]
   return {first,tip:first.children[0],thumb:name==='Thumb',offset:k}
  })
  return {hip:joint('Hip'),knee:l,hock,ankle,toe:joint('Forefoot')||ankle,
   a:l.position.length(),b:(hock||ankle).position.length(),
   clearance:ankle.matrixWorld.elements[13],target:new T.Vector3(),start:new T.Vector3(),
   arm:joint('Shoulder'),elbow:joint('Elbow'),wrist:joint('Palm')||joint('Wrist'),
   roll:joint('Radius')||joint('Forearm'),fingers,base:driver.legs[i]}
 })
 const q=new T.Quaternion(),hipQ=new T.Quaternion(),legQ=new T.Quaternion()
 const racer=frog?null:sprinter()
 let tuck=0,bank=0,sprint=0,reach=0,skip=0,crouch=0
 function reset(){
  tuck=bank=sprint=reach=skip=crouch=0
  for(const l of legs)l.give=0
  racer?.reset()
 }
 function animate(dt,speed,vy,grounded,turn,input,ground){
  // Use the same solved tread contacts, bank and wall reaction as Pip.
  // The different link lengths require independent leg and ankle solutions.
  sprint=approach(sprint,limit(speed/(frog?3.8:5.6)),15,dt)
  bank=approach(bank,turn*sprint,11,dt)
  tuck=approach(tuck,grounded?0:limit((input.landing-.09)*4)*(input.walkOff?.34:1),grounded?30:14,dt)
  reach=approach(reach,max(input.push||0,input.brace||0,input.ready||0),20,dt)
  const load=frog?.44*(input.charge||0):input.preload||0,drop=hip.position.y-.559
  const compact=frog?.044*sprint+.074*load+.057*tuck:.019*sprint+.017*load
  pelvis.position.set(hip.position.x,restHeight+drop*(frog?1:.77)-compact,hip.position.z*(frog?1:.84))
  // Frog takes a short loaded step, then releases both feet. Keep the
  // normal placement solver on steps, ramps, loose props and real jumps.
  const level=grounded&&!input.edge&&!input.ramp&&!input.rocker&&(input.plane?.lengthSq()||0)<.001
  let stance=0,compression=0,air=0
  if(frog){
   const {stride,cycle,stance:base}=legs[0].base
   const clear=level&&!load&&!input.preload&&
    !input.hit&&!input.push&&!input.loadHit&&!input.sideHit&&
    Math.abs(input.gradeForward||0)<.04&&Math.abs(turn)<.28&&
    legs[0].base.give<.001&&legs[1].base.give<.001
   const amount=clear?limit((speed-.42)/.78)*(1-reach):0
   skip=approach(skip,amount,amount>skip?14:35,dt)
   if(skip<.0001||!grounded)skip=0
   const run=limit((stride-.92)/1.06)
   // Centre the shorter contact on the same support as the base gait.
   stance=min(.37,(.266+.104*run)/stride)
   const beat=(cycle+1-(base-stance)*.5)%.5
   const u=limit(beat/stance),v=limit((beat-stance)/(.5-stance))
   compression=4*u*(1-u)*skip
   air=4*v*(1-v)*skip
   // Match the velocities of the loading and free arcs at toe-off.
   const rise=.036+.013*run
   const dip=rise*stance/(.5-stance)
   pelvis.position.y+=skip*(restHeight-.052-.03*run-pelvis.position.y)+rise*air-dip*compression
   pelvis.position.z*=1-.38*skip
  }
  pelvis.quaternion.copy(hip.quaternion)
  torso.quaternion.copy(waist.quaternion)
  const lean=(frog?.048:.147)*sprint+.13*load+(frog?.13:.04)*tuck
  torso.rotateZ(-lean-.074*compression+.035*air);torso.rotateX(bank*(frog?.085:.21))
  links.Neck.quaternion.copy(neck.quaternion)
  links.Neck.rotateZ(lean*.68+.06*compression-.032*air)
  head.quaternion.copy(helmet.quaternion)
  head.rotateY(bank*.21)
  if(racer){
   racer.pose(dt,speed,grounded,turn,level,input,reach,pelvis,torso,links.Neck,head,src)
  }else{
   crouch=approach(crouch,input.charge||0,input.charge?22:33,dt)
   // Lower the hips between the heels and wind the arms back. The
   // neck counter-rotates so the eyes stay on the intended landing.
   pelvis.position.y-=.138*crouch
   pelvis.position.x-=.067*crouch
   torso.rotateZ(-.30*crouch)
   links.Neck.rotateZ(.245*crouch)
  }
  for(const leg of legs){
   const {base:l,target:t,start:s,a,b}=leg
   const sign=l.sign
   s.copy(leg.hip.position).applyQuaternion(pelvis.quaternion)
   const alter=frog||grounded?1:.87
   const side=l.position.z+sign*(frog?.018:.034)
   t.set(l.position.x*alter+(frog?-.018:.015),l.position.y-.104+leg.clearance,side)
   leg.pitch=l.pitch;leg.cross=l.cross;leg.soleDown=l.soleDown
   if(frog){
    if(skip){
     const k=(l.cycle+1-(l.stance-stance)*.5)%1
     if(skip>.5)leg.soleDown=k<stance
     const phase=limit((k-stance)/(1-stance)),lift=sin(PI*phase)**2
     // Travel at ground speed in support, match that velocity again at
     // touchdown. The trailing foot folds back before the knee comes up.
     const x=l.stride*(stance*.5-k+phase*phase*(3-2*phase))
     const angle=-.60*lift*(1-phase)
     t.x+=skip*(x-.018-t.x)
     t.y+=skip*(leg.clearance+lift*(.14+.095*sprint)-t.y)
     t.z+=skip*(sign*(.154+.021*lift)-t.z)
     leg.pitch+=skip*(angle-leg.pitch)
    }
    t.x-=tuck*.092
    t.y+=tuck*.118
    t.z+=sign*(tuck*.071+.044*crouch)
   }else racer.foot(leg,src,ground)
   if(level||(racer&&(input.edge?.flight||input.edge?.treads)&&Math.abs(input.edge.u)>.28)){
    // Roll about this robot's sole, which reaches farther past the ankle
    // than Pip's flexible shoe. Keep the contact patch above the floor.
    const tip=leg.pitch<0?(frog?.187:.143):(frog?.051:.077)
    t.y=max(t.y,leg.clearance*cos(leg.pitch)+tip*Math.abs(sin(leg.pitch)))
   }
   if(racer&&input.foot){
    // Probe the visible sole once. Keep ankle travel below the hip
    // even when a loose block is wedged against a rising knee.
    const rise=input.foot(src,leg,t.x,t.y,t.z,dt)
    leg.give=min(rise,max(0,pelvis.position.y+s.y-t.y-.125))
    t.y+=leg.give
   }
   s.x+=pelvis.position.x;s.z+=pelvis.position.z
   const span=(a+b-.001)**2-(s.x-t.x)**2-(s.z-t.z)**2
   if(grounded&&span>0)pelvis.position.y=min(pelvis.position.y,t.y+sqrt(span)-s.y)
  }
  for(const leg of legs){
   const {base:l,target:t,start:s,a,b}=leg
   const sign=l.sign
   const forward=t.x-s.x,down=pelvis.position.y+s.y-t.y,lateral=t.z-s.z
   const depth=hypot(down,lateral),dist=limit(hypot(forward,depth),Math.abs(a-b)+.001,a+b-.00001)
   const bend=acos(limit((dist*dist-a*a-b*b)/(2*a*b),-1,1))
   const thigh=atan2(forward,depth)+atan2(b*sin(bend),a+b*cos(bend))
   hipQ.setFromAxisAngle(X,-atan2(lateral,down)).multiply(q.setFromAxisAngle(Z,thigh))
   leg.hip.quaternion.copy(pelvis.quaternion).invert().multiply(hipQ)
   leg.knee.quaternion.setFromAxisAngle(Z,-bend)
   legQ.copy(hipQ).multiply(leg.knee.quaternion).invert()
   legQ.multiply(q.setFromAxisAngle(Y,-sign*(frog?.134:.104))).multiply(q.setFromAxisAngle(X,leg.cross))
   if(leg.hock){
    leg.hock.quaternion.copy(legQ)
    leg.ankle.quaternion.setFromAxisAngle(Z,leg.pitch)
   }else{
    leg.ankle.quaternion.copy(legQ).multiply(q.setFromAxisAngle(Z,leg.pitch-.20*tuck))
    leg.toe.rotation.z=l.flex*(1-skip)-.29*leg.pitch*skip
   }
   // Balance the longer spring legs with an open arm sweep. The racer
   // runs with higher elbows, tucked wrists and a lean into the turn.
   const guard=max(reach,l.guard)
   let sweep=l.shoulderDrive*(frog?.87-.24*skip:1.02)+(frog?-.15*tuck-.4*load-.25*crouch+.17*air-.17*compression:-.17*sprint)
   let spread=(frog?.345+.135*air:.405+.048*sprint)+tuck*(frog?.63:.26)+.11*Math.abs(bank)+.1*sprint
   let elbow=(frog?.45+.12*air:.66)+l.elbowDrive*(frog?.7:.79)
   if(racer){
    racer.arms(leg,sweep,elbow,spread)
    sweep=leg.sweep;elbow=leg.flex;spread=leg.spread
   }
   const press=racer?input.push||0:0
   leg.arm.rotation.set(-sign*spread*(1-.75*guard),.06*sign,sweep+(1.12-sweep)*guard-.36*press,'XZY')
   leg.elbow.rotation.set(0,0,elbow+(.68-elbow)*guard+.56*press)
   // +X is the contact face and each thumb lies on its own ±Z side.
   // Pronate toward the ribs, then uncurl toward the surface when bracing.
   const pronation=sign*((frog?1.34:1.4)-.21*sprint)*(1-guard)
   leg.roll.rotation.set(0,pronation*.52,0)
   leg.wrist.rotation.set(0,pronation*.48,-.13-.99*guard-.54*press,'ZYX')
   const grip=limit((frog?.28:.37)+sprint*(frog?.36:.55)-.33*tuck)*(1-guard)
   for(const {first,tip,thumb,offset} of leg.fingers){
    if(thumb){
     first.quaternion.copy(first.q0)
     first.rotateX(sign*(.28*grip+.13*guard))
     first.rotateZ(.26*grip)
     tip.rotation.set(0,0,(frog?.26:.44)+.53*grip)
    }else{
     const curl=.07+.055*offset+grip*(frog?.58:.87)
     const splay=frog?sign*(offset-1)*(.18+.12*tuck-.095*grip):sign*(2*offset-1)*(.07-.04*grip)
     first.rotation.set(splay,0,curl,'XZY')
     tip.rotation.set(0,0,.13+.06*offset+grip*(frog?.76:1.13))
    }
   }
  }
  body.updateMatrixWorld(true)
 }
 return {body,animate,reset,legs,links,dip:racer?.dip}
}

// One controller owns the course state. Only the selected guest is posed.
// The non-selected characters stay on their pads in their authored poses.
export function fitCrew(world,driver,pip,rigs){
 const level=world.children[0]
 const parked=[pip,...['Dock 02 • Racer','Dock 03 • Frog'].map(prefix=>level.children.find(o=>o.userData.name?.startsWith(prefix)))]
 const pipMeshes=[]
 driver.root.traverse(o=>{if(o.isMesh)pipMeshes.push(o)})
 const guests=[null,...rigs.map((rig,i)=>guest(parked[i+1],rig,i===1,driver))]
 for(const robot of guests.slice(1))driver.root.add(robot.body)
 pip.position.set(-16.52,.15,7.65)
 level.add(pip)
 const docks=parked.map(o=>o.position.x)
 const names=['Pip 07','Racer 02','Frog 09']
 let current=0,shown=0,lit=false
 function select(id){
  if(!Number.isInteger(id)||id<0||id>=names.length)return false
  current=id
  for(let i=0;i<3;i++)parked[i].visible=i!==id
  display(id)
  guests[current]?.reset()
  return true
 }
 // Swap rendered bodies independently of the input and physics driver.
 function display(id){
  shown=id
  for(let i=1;i<3;i++)guests[i].body.visible=i===id
  // The lighting pass visits all three once. After that keep only the
  // current guest hierarchy in the moving scene.
  if(lit)for(const robot of guests.slice(1)){
   if(robot.body.visible)driver.root.add(robot.body)
   else robot.body.removeFromParent()
  }
  for(const m of pipMeshes)m.visible=!id
 }
 const pose=driver.pose,reset=driver.reset,dip=driver.dip
 driver.dip=()=>guests[current]?.dip?.()??dip()
 driver.pose=(h,speed,vy,on,turn,ground,input)=>{
  // Racer samples obstacles after solving his own stride.
  pose(h,speed,vy,on,turn,ground,current===1?{...input,foot:null}:input)
  guests[current]?.animate(h,speed,vy,on,turn,input,ground)
 }
 driver.reset=()=>{reset();guests[current]?.reset()}
 select(0)
 driver.crew={select,display,get displayed(){return guests[shown]},names,docks,parked,ready(){lit=true;select(current)},get id(){return current},get active(){return guests[current]}}
 return driver
}
