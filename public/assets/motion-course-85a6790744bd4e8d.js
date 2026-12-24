import {gallery} from 'motion-gallery'
import {crashPit} from 'motion-crash'
import {slalom} from 'motion-cones'
import {ballPit} from 'motion-balls'
import {activities,obstacle} from 'motion-props'
import * as T from 'three/webgpu'
import {limit} from 'motion-actor'
// Drive the original hinge keys, with a damped angular response to contact.
// The 8.805 kg robot and the padded mass exchange momentum along the normal.
function pendulum(joint){
 const pivot=joint.position,L=2.923,r=.838,mass=15,robot=8.805
 const ball=new T.Sphere(new T.Vector3(),r),p=ball.center
 let drive=joint.rotation.x,offset=0,omega=0,speed=0
 function place(){
  const angle=drive+offset
  joint.rotation.x=angle
  p.set(pivot.x,pivot.y-L*Math.cos(angle),pivot.z-L*Math.sin(angle))
 }
 function reset(){offset=omega=speed=0;place()}
 reset()
 function follow(dt){
  const next=joint.rotation.x
  speed=dt?(next-drive)/dt:0;drive=next
  omega-=(28*offset+6.8*omega)*dt
  offset=limit(offset+omega*dt,-.24,.24)
  place()
 }
 function resolve(pos,vx,vy,vz){
  if(Math.abs(pos.x-p.x)>1.16||pos.y<2.30||Math.abs(pos.z-p.z)>1.16)return
  const x=pos.x-p.x,z=pos.z-p.z
  const y=limit(p.y,pos.y+.232,pos.y+1.086)-p.y
  const d=Math.hypot(x,y,z),reach=r+(p.y>pos.y+.85?.288:.241)
  if(d>=reach)return
  const nx=x/Math.max(d,.0001),ny=y/Math.max(d,.0001),nz=z/Math.max(d,.0001)
  const lever=(pivot.z-p.z)*ny+(p.y-pivot.y)*nz
  const closing=Math.max(0,(speed+omega)*lever-(nx*vx+ny*vy+nz*vz))
  const dv=1.16*closing/(1+robot*lever*lever/(mass*L*L))
  omega=limit(omega-robot*dv*lever/(mass*L*L),-1.1,1.1)
  // A grounded foot cannot move down through the beam. Separate laterally
  // by the remaining chord of the sphere at shoulder or helmet height.
  const side=Math.hypot(x,z),penetration=Math.sqrt(reach*reach-y*y)-side
  const ax=side>.0001?x/side:0,az=side>.0001?z/side:1
  pos.x+=ax*penetration;pos.z+=az*penetration
  return {x:nx*dv,y:ny*dv,z:nz*dv,load:limit(closing/3.6),nx:ax,nz:az}
 }
 return {ball,reset,resolve,follow,unload(){joint.rotation.x=drive}}
}
// The carrier and pistons use the hall tracks. The rocker has its own
// revolute joint driven by shoe forces in the gameplay step.
export function hallAnimation(scene,clip){
 const lift=clip.tracks.filter(t=>t.name==='Summit_lift.position')
 if(lift.length!==1)throw Error('Expected one Summit lift track')
 const mixer=new T.AnimationMixer(scene)
 const action=tracks=>mixer.clipAction(new T.AnimationClip('',clip.duration,tracks)).play()
 const swings=scene.children[0].children.filter(o=>o.userData.name?.startsWith('Swing joint')).map(pendulum)
 const rollTrack=clip.tracks.find(t=>/^Roll_.*\.quaternion$/.test(t.name))
 if(!rollTrack)throw Error('Missing rocker joint')
 action(clip.tracks.filter(t=>!lift.includes(t)&&t!==rollTrack).map(t=>{
  if(!/^Lift_carriage\d*\.position$/.test(t.name))return t
  const track=t.clone(),v=track.values,heights=v.filter((_,i)=>i%3===1)
  const lo=Math.min(...heights),hi=Math.max(...heights),mid=(lo+hi)/2
  for(let i=1;i<v.length;i+=3)v[i]=mid+(v[i]-mid)*.24/(hi-lo)
  return track
 }))
 const carrier=action(lift)
 let dwell=0
 return {
  swings,
  reset(){for(const b of swings)b.reset()},
  setTime(t){
   carrier.paused=false;dwell=0
   for(const b of swings)b.reset()
   mixer.setTime(t)
   for(const b of swings)b.follow(0)
  },
  get phase(){return carrier.time},
  update(dt,pos){
   const top=carrier.time>=.4&&carrier.time<.8
   const near=pos&&pos.y>3.76&&pos.z<-4.32&&pos.z>-7.66
   const crossing=near&&pos.x>=-23.29&&pos.x<=-21.49
   const waiting=near&&pos.x>=-24.25&&pos.x<-18.91
   if(!top)dwell=0
   carrier.paused=!!(top&&(crossing||(waiting&&dwell<3.1)))
   if(carrier.paused)dwell+=dt
   for(const b of swings)b.unload()
   mixer.update(dt)
   for(const b of swings)b.follow(dt)
  }
 }
}
// A spring-centred axle. Inertia (kg m²), spring (N m/rad) and viscous
// damping (N m s/rad) are game tuning values. Positive roll lowers +Z.
function balanceDeck(roll){
 const pivot=roll.position,travel=Math.PI/18,top=.139
 const inertia=12.4,spring=406,damping=90
 let angle=0,omega=0,loadMoment=0
 function reset(){
  angle=omega=loadMoment=0
  roll.rotation.x=0
 }
 reset()
 function across(z){return (z-pivot.z-top*Math.sin(angle))/Math.cos(angle)}
 function contains(x,z){return Math.abs(x-pivot.x)<3.099&&Math.abs(across(z))<1.174}
 function height(z){return pivot.y+top/Math.cos(angle)-(z-pivot.z)*Math.tan(angle)}
 function supports(p){return contains(p.x,p.z)&&Math.abs(p.y-height(p.z))<.036}
 function step(h,p,grounded,legs){
  const aboard=grounded&&supports(p)
  if(!aboard&&!angle&&!omega)return 0
  const before=angle
  let torque=0,carried=0,total=0,borne=0
  if(aboard){
   // Sample the previous solved stance. Forces include the leg spring,
   // weight transfer and touchdown. Shift pressure forward at toe-off.
   for(const leg of legs){
    const m=leg.ankle.matrixWorld.elements
    const toe=.016+.065*limit(leg.flex/.27)
    const x=m[12]+m[0]*toe-m[4]*.104,z=m[14]+m[2]*toe-m[6]*.104
    total+=leg.load
    if(!contains(x,z))continue
    borne+=leg.load
    const arm=z-pivot.z
    torque+=arm*leg.load
    carried+=arm*arm*Math.min(leg.load/9.81,8.805)
   }
   // With one shoe past the long edge, the other carries the body.
   if(Math.abs(across(p.z))>.90&&borne>1&&borne<total){
    torque*=total/borne
    carried*=total/borne
   }
  }
  // A short compression time spreads a heel impulse across several ticks.
  loadMoment=aboard?loadMoment+(torque-loadMoment)*(1-Math.exp(-h*29)):0
  const acceleration=(loadMoment-spring*angle-damping*omega)/(inertia+carried)
  omega=limit(omega+h*acceleration,-1.65,1.65)
  angle+=h*omega
  if(Math.abs(angle)>travel){
   angle=Math.sign(angle)*travel
   omega=0
  }
  if(!aboard&&Math.abs(omega)<.0004&&Math.abs(angle)<.0001)angle=omega=0
  roll.rotation.x=angle
  if(!aboard)return 0
  // Rotate the planted contact with the deck. Exclude this lateral ride
  // from gait speed so a stationary Pip stays in a two-foot stance.
  function shift(z){
   const local=(z-pivot.z-top*Math.sin(before))/Math.cos(before)
   return local*(Math.cos(angle)-Math.cos(before))+top*(Math.sin(angle)-Math.sin(before))
  }
  for(const leg of legs)if(leg.plant&&Math.abs(leg.pivot.x-pivot.x)<3.099)leg.pivot.z+=shift(leg.pivot.z)
  const dz=shift(p.z)
  p.z+=dz
  return dz
 }
 return {step,reset,contains,supports,height,get angle(){return angle},get rate(){return omega}}
}

// Broad phase in 60 cm squares. The grid keeps overlapping storeys separate.
const step=.6, nx=132,nz=38, ix=x=>Math.floor((x+38)/step),iz=z=>Math.floor((z+11)/step)
const key=(x,z)=>ix(x)+iz(z)*nx
const empty=[], min=Math.min,max=Math.max
// Sweep the lens along the arm. A triangle expanded by the lens radius
// has two planar faces, three round edges and three spherical corners.
// Scratch state belongs to a single controller, with no per-hit allocations.
function lensProbe(){
 const normal=new T.Vector3(),hit=new T.Vector3(),edge=new T.Vector3(),offset=new T.Vector3()
 let o,d,r,dist,invX,invY,invZ
 function start(origin,direction,length,radius){
  o=origin;d=direction;dist=length;r=radius
  invX=1/(d.x||1e-20);invY=1/(d.y||1e-20);invZ=1/(d.z||1e-20)
 }
 // Slab rejection also bounds conservative boxes for moving equipment.
 function entry(x0,y0,z0,x1,y1,z1){
  const ax=(x0-r-o.x)*invX,bx=(x1+r-o.x)*invX
  const az=(z0-r-o.z)*invZ,bz=(z1+r-o.z)*invZ
  const lo=max(min(ax,bx),min(az,bz)),hi=min(dist,max(ax,bx),max(az,bz))
  if(hi<0||lo>hi)return Infinity
  const ay=(y0-r-o.y)*invY,by=(y1+r-o.y)*invY
  const enter=max(lo,min(ay,by)),exit=min(hi,max(ay,by))
  return exit>=0&&exit>=enter?enter:Infinity
 }
 function box(x0,y0,z0,x1,y1,z1){
  const t=entry(x0,y0,z0,x1,y1,z1)
  if(t>=0){dist=min(dist,t);return}
  // The anchor can graze a box. Allow motion out through the nearest side.
  const gap=min(o.x-x0,x1-o.x,o.y-y0,y1-o.y,o.z-z0,z1-o.z)
  if((gap===o.x-x0&&d.x>0)||(gap===x1-o.x&&d.x<0)||
     (gap===o.y-y0&&d.y>0)||(gap===y1-o.y&&d.y<0)||
     (gap===o.z-z0&&d.z>0)||(gap===z1-o.z&&d.z<0))dist=0
 }
 function sphere(center,extra=0){
  offset.subVectors(o,center)
  const b=offset.dot(d)
  if(b>=0)return
  const disc=b*b+(r+extra)**2-offset.lengthSq()
  if(disc>=0)dist=min(dist,max(0,-b-Math.sqrt(disc)))
 }
 function capsule(a,b){
  sphere(a)
  edge.subVectors(b,a)
  const lengthSq=edge.lengthSq(),along=edge.dot(d),start=edge.dot(offset)
  const A=lengthSq-along*along
  const B=lengthSq*offset.dot(d)-start*along
  if(A<1e-12||B>=0)return
  const C=lengthSq*(offset.lengthSq()-r*r)-start*start
  const disc=B*B-A*C
  if(disc<0)return
  const t=max(0,(-B-Math.sqrt(disc))/A),u=start+t*along
  if(u>=0&&u<=lengthSq)dist=min(dist,t)
 }
 function triangle(a,b,c){
  T.Triangle.getNormal(a,b,c,normal)
  const h=normal.dot(offset.subVectors(o,a)),speed=normal.dot(d)
  if(Math.abs(h)>r&&(h*speed>=0||Math.abs(h)>r+dist*Math.abs(speed)))return
  if(h*speed<0){
   const t=max(0,((h<0?-r:r)-h)/speed)
   hit.copy(o).addScaledVector(d,t).addScaledVector(normal,-(h+t*speed))
   if(T.Triangle.containsPoint(hit,a,b,c)){dist=min(dist,t);return}
  }
  capsule(a,b);capsule(b,c);capsule(c,a)
 }
 return {start,entry,box,sphere,triangle,get distance(){return dist}}
}

export function makeCourse(scene,swings=[],crew=null){
 scene.updateMatrixWorld(true)
 const level=scene.children[0]
 const play=activities(level),pit=ballPit(level),foam=crashPit(level),cones=slalom(level)
 const overhangs=Array.from({length:nx*nz},()=>[])
 const floors=Array.from({length:nx*nz},()=>[]), walls=Array.from({length:nx*nz},()=>[])
 let data=new Float32Array(550000*12),len=0
 const a=new T.Vector3(),b=a.clone(),c=a.clone(), m=new T.Matrix4()
 const active=level.children.filter(o=>/^(Summit lift|Lift carriage|Roll •|Swing joint)/.test(o.userData.name||''))
 const lift=active.find(o=>o.userData.name==='Summit lift')
 const roll=active.find(o=>o.userData.name.startsWith('Roll'))
 const rocker=balanceDeck(roll)
 const discs=active.filter(o=>o.userData.name.startsWith('Lift carriage'))
 const pad=lift.children.find(o=>o.material?.name.includes('deck palette'))
 const mount=new T.Box3().setFromObject(pad,true).max.y-lift.position.y+.008
 const span=level.children.find(o=>o.userData.name==='Walk • Transfer')
 if(!span)throw Error('Missing independent Summit transfer plate')
 const inSpan=z=>z>=-7.34&&z<=-4.69
 const docked=()=>Math.abs(lift.position.y+mount-4.078)<.02
 function crossing(x,z){
  if(x<-23.045||x>-21.8||!inSpan(z))return -Infinity
  return 4.270-.16*limit(x+23.02,0,1.2)
 }
 // Register the load-bearing planes of the straight runs. The climb
 // print is split at the expansion joints, so combine its coplanar faces.
 const ramps=[]
 function registerRamp(kind){
  const across=kind==='chute'
  const start=across?min(a.z,b.z,c.z):min(a.x,b.x,c.x)
  const end=across?max(a.z,b.z,c.z):max(a.x,b.x,c.x)
  const near=across?min(a.x,b.x,c.x):min(a.z,b.z,c.z)
  const far=across?max(a.x,b.x,c.x):max(a.z,b.z,c.z)
  if(end-start<(kind==='climb'?.35:2.5)||far-near<1.5)return
  const axis=across?'z':'x'
  const left=a[axis]===start?a:b[axis]===start?b:c,right=a[axis]===end?a:b[axis]===end?b:c
  const slope=(right.y-left.y)/(end-start)
  if(Math.abs(slope)<.15||Math.abs(slope)>.65)return
  const existing=ramps.find(r=>r.kind===kind&&(kind!=='incline'||Math.abs(r.start-start)<.001))
  if(existing){
   if(kind==='climb'){
    existing.end=max(existing.end,end)
    if(start<existing.start){existing.start=start;existing.base=left.y}
   }
   return
  }
  ramps.push({kind,across,start,end,near,far,slope,base:left.y,sign:Math.sign(slope)})
 }
 function triangle(incline,guard=false){
  const low=min(a.y,b.y,c.y),top=max(a.y,b.y,c.y)
  if(low>8.2||top<-.12)return
  const ux=b.x-a.x,uz=b.z-a.z,uy=b.y-a.y,vx=c.x-a.x,vz=c.z-a.z,vy=c.y-a.y
  const ny=uz*vx-ux*vz,xx=uy*vz-uz*vy,zz=ux*vy-uy*vx
  const sq=ny*ny+xx*xx+zz*zz
  if(sq<.00000016)return
  const walk=ny>0 && ny*ny>sq*.355
  if(incline&&walk&&ny>(incline==='climb'?1:3))registerRamp(incline)
  // On the Gauntlet a long tube has 9–14 mm of rise per facet. Retain
  // its sides in the collision grid without adding bolts and trim to it.
  const railSide=guard&&sq>.000025&&top-low>.007
  const side=ny*ny<sq*.355&&(top-low>.037||railSide)
  // Small trim and downward-facing soffits block only the lens.
  if(!side&&!walk&&sq<.000025)return
  const x0=max(0,ix(min(a.x,b.x,c.x))),x1=min(nx-1,ix(max(a.x,b.x,c.x)))
  const z0=max(0,iz(min(a.z,b.z,c.z))),z1=min(nz-1,iz(max(a.z,b.z,c.z)))
  if(x1<x0||z1<z0)return
  if(len===data.length){const next=new Float32Array(len*2);next.set(data);data=next}
  const i=len;len+=12
  data[i]=a.x;data[i+1]=a.y;data[i+2]=a.z
  data[i+3]=b.x;data[i+4]=b.y;data[i+5]=b.z
  data[i+6]=c.x;data[i+7]=c.y;data[i+8]=c.z
  data[i+9]=low;data[i+10]=top;data[i+11]=walk?-1/ny:0
  const grid=side?walls:walk?floors:overhangs
  for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++)grid[x+z*nx].push(i)
 }
 // Feed simple collision faces through the same grid as the rest of the hall.
 const lookout=gallery(level,(x0,x1,z0,z1,low,high,mode)=>{
  const v=[[x0,-z0],[x1,-z0],[x1,-z1],[x0,-z1]]
  function point(out,i){const [x,z]=v[i%4];out.set(x,i<4?low:high,z)}
  function face(i,j,k){point(a,i);point(b,j);point(c,k);triangle(false)}
  if(mode!=='sides'){face(4,5,6);face(4,6,7)}
  if(mode!=='top')for(let i=0;i<4;i++){
   const j=(i+1)%4
   face(i,j,j+4);face(i,j+4,i+4)
  }
 })
 lookout.install()
 for(let group of level.children){
   if(lookout.ignore(group)||crew?.parked.includes(group))continue
   if(group===span||obstacle(group)||active.includes(group)||/^(Walk • Ramp shoe|Walk • Campus |Walk • Cone |Crash foam|Spheres|Tracking|Travel mark|Weave •)/.test(group.userData.name))continue
   const part=group.userData.name
   const guard=part==='Walk • Climb'||part==='Walk • Crossing'
   group.traverse(o=>{
     if(!o.isMesh)return
     const mat=o.material?.name
     const incline=part==='Walk • Incline'?'incline':part==='Walk • Climb'&&mat.includes('deck palette')?'climb':
       mat==='Ribbed ramp • Chute'?'chute':mat==='Ribbed ramp • Return'?'return':null
     const g=o.geometry, p=g.attributes.position, ind=g.index.array
     for(let j=0;j<(o.isInstancedMesh?o.count:1);j++){
       if(o.isInstancedMesh){o.getMatrixAt(j,m);m.premultiply(o.matrixWorld)}
       else m.copy(o.matrixWorld)
       for(let k=0;k<ind.length;k+=3){
        a.fromBufferAttribute(p,ind[k]).applyMatrix4(m);b.fromBufferAttribute(p,ind[k+1]).applyMatrix4(m);c.fromBufferAttribute(p,ind[k+2]).applyMatrix4(m);triangle(incline,guard)
       }
     }
   })
 }
 data=data.slice(0,len)
 // Reference each straight ramp to its actual approach and landing.
 // Extend the plane over the rounded edges. Only the two Inclines
 // have raised grip strips that need to be included in the shoe height.
 for(const r of ramps){
  const middle=(r.near+r.far)/2,base=r.sign>0?r.start:r.end,crest=r.sign>0?r.end:r.start
  const probe=t=>r.across?sample(middle,t,5,-1):sample(t,middle,5,-1)
  r.apron=probe(base-r.sign*.26)
  r.deck=probe(crest+r.sign*.15)
  r.rib=0
  if(r.kind==='incline'){
   for(let x=r.start+.15;x<r.end-.15;x+=.005)
    r.rib=max(r.rib,probe(x)-r.base-r.slope*(x-r.start))
   r.rib=min(.018,r.rib)
  }
 }
 function rampAt(x,z,margin){
  for(const r of ramps){
   const t=r.across?z:x,w=r.across?x:z
   const bevel=r.kind==='climb'?.03:.012
   if(t>r.start-margin&&t<r.end+margin&&w>r.near-bevel&&w<r.far+bevel)return r
  }
 }
 function rampY(r,x,z){
  return r.base+r.slope*((r.across?z:x)-r.start)+r.rib
 }
 function rampProfile(p){
  const r=rampAt(p.x,p.z,.44)
  if(!r||Math.abs(p.y-limit(rampY(r,p.x,p.z),r.apron,r.deck))>.16)return
  return r
 }
 // Recover flat faces from the actual cap mesh. Lower fillet rings share
 // the same centre, so keep the highest complete circle at each location.
 const line=[],rings=new Map()
 level.children.find(o=>o.userData.name==='Walk • Drums')?.traverse(o=>{
  if(!o.material?.name.includes('Jump line'))return
  const p=o.geometry.attributes.position
  for(let i=0;i<p.count;i++){
   a.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld)
   const key=Math.round(a.y*10000)
   if(!rings.has(key))rings.set(key,new T.Box3())
   rings.get(key).expandByPoint(a)
  }
 })
 for(const box of [...rings.values()].sort((a,b)=>b.max.y-a.max.y)){
  const {x,y,z}=box.getCenter(a),r=(box.max.x-box.min.x)/2
  if(r>.5&&r<1.15&&!line.some(p=>Math.abs(p.x-x)<.2))line.push({x,y,z,r})
 }
 line.sort((a,b)=>a.x-b.x)
 const first=line[0]
 if(first)first.low=sample(first.x-first.r-.16,first.z,first.y-.05,-1)
 const entryDistance=(x,z)=>first?Math.hypot(first.x-x,first.z-z)-first.r:Infinity

 // Centres of the two Summit routes. Read height from the playable mesh.
 const summit=[[-29.78,-4.108],[-31.523,-2.061],[-29.41,.527],[-31.29,2.665],[-26.06,-.91],[-23.34,2.59]]
  .map(([x,z],i)=>({x,z,r:i>=4?.85:.63,y:sample(x,z,4.4,-1)}))
 const drums=discs.map(d=>({x:d.position.x,z:d.position.z,r:.692,get y(){return d.position.y+.046}}))
 // An assist can influence the launch impulse only. It never sets position.
 // Require a plausible approach, an unobstructed gap and a reachable rise.
 function landingPad(pos,fx,fz){
  if(pos.y<.24)return
  const targets=pos.x< -21?summit:pos.x>24?drums:pos.z<-3?line:empty
  const from=targets.find(p=>Math.abs(pos.y-p.y)<.074&&Math.hypot(pos.x-p.x,pos.z-p.z)<p.r+.12)
  let best=Infinity,target
  for(const pad of targets){
   const x=pad.x-pos.x,z=pad.z-pos.z,d=Math.hypot(x,z),rise=pad.y-pos.y
   if(pad===from||d<pad.r+.095||d>4.4||rise>.62||rise< -1.65)continue
   const alignment=(fx*x+fz*z)/d
   if(alignment<.66){
    if(!from||alignment<.42)continue
    const u=pad.x-from.x,v=pad.z-from.z
    if(fx*u+fz*v<.76*Math.hypot(u,v))continue
   }
   const score=d+1.1*(1-alignment)
   if(score>=best)continue
   const obstacle=sample(pos.x+x*.5,pos.z+z*.5,pos.y+1.6,-1)
   if(obstacle>max(pos.y,pad.y)+.19)continue
   best=score;target=pad
  }
  return target
 }
 // Plan from load-bearing faces, excluding handles, trim and loose props.
 // The 12 cm slot between the two mats is shorter than Pip's sole.
 const pads={cx:3.869,hx:.479,hz:.876,low:sample(3,0,1,-1),high:sample(3.596,0,1,-1)}
 const maxRise=.31
 const matDistance=(x,z)=>max(Math.abs(x-pads.cx)-pads.hx,Math.abs(z)-pads.hz)
 const steps=[]
 for(const [first,z,dir] of [[10.644,5.303,1],[18.986,7.879,-1]]){
  let low=sample(first-dir*.2,z,2,-1)
  const heights=[low]
  const treads={first,run:.548,count:6,top:i=>heights[limit(i,0,6)]}
  for(let i=0;i<treads.count;i++){
   const x=first+dir*treads.run*i,high=sample(x+dir*.24,z,2,-1)
   heights.push(high)
   steps.push({x,z,dir,low,high,treads})
   low=high
  }
 }
 const smooth=v=>{v=limit(v);return v*v*(3-2*v)}
 function edge(u,nx,nz,low,high,weight=1){
  const rise=high-low
  if(rise<.08||rise>maxRise)return
  // The load moves through the edge while each shoe still samples the
  // two distinct horizontal surfaces. u is positive on the upper side.
  const width=.118+rise*.24
  const mix=smooth(.5+u/(2*width))
  return {u,nx,nz,low,high,rise,mix,height:low+mix*rise,
    weight:weight*smooth((.46-Math.abs(u))/.187)}
 }
 function transition(x,z,fx=0,fz=0){
  // Allow the full 46 cm approach at the foot of the seating aisle.
  if(x>0.96&&x<7.27&&z<(crew?.id===1?-3.09:-3.39))return lookout.tread(x,z,edge)
  const rim=entryDistance(x,z)
  if(Math.abs(rim)<.46){
   const d=first.r+rim
   return edge(-rim,(first.x-x)/d,(first.z-z)/d,first.low,first.y)
  }
  const dx=Math.abs(x-pads.cx)-pads.hx,dz=Math.abs(z)-pads.hz
  if(max(dx,dz)<.46){
   // Crossing along the length of a pad must not switch to its parallel
   // side halfway through a stride. Inside the crown, favour travel.
   const across=dx<-.19&&Math.abs(fz)>.84
   const along=dz<-.19&&Math.abs(fx)>.84
   const end=across||(!along&&dz>dx)
   const d=end?dz:dx
   if(d<-.46)return
   return edge(-d,end?0:Math.sign(pads.cx-x),end?-Math.sign(z):0,pads.low,pads.high)
  }
  if(x<10||x>19.5||z<4||z>9.1)return
  let best=.46,nearest
  for(const r of steps){
   const dist=Math.abs(x-r.x)
   if(dist<best&&Math.abs(z-r.z)<1.055){nearest=r;best=dist}
  }
  if(nearest){
   const {x:lip,dir,z:centre,low,high,treads}=nearest
   const step=edge((x-lip)*dir,dir,0,low,high,smooth((1.055-Math.abs(z-centre))/.154))
   if(step){
    step.treads=treads
    step.distance=(x-treads.first)*dir
   }
   return step
  }
 }
 // Sample a finite sole across the tiny expansion gaps between the step cases.
 function floor(x,z,hi=9,lo=-1,foot=0){
  const rim=entryDistance(x,z)
  if(rim<.12){
   const h=rim<=0?first.y:first.low
   if(h<=hi&&h>=lo)return h
  }
  const d=matDistance(x,z)
  if(d<.06){
   const y=d<=0?pads.high:pads.low
   if(y<=hi&&y>=lo)return y
  }
  const r=rampAt(x,z,.18)
  if(r){
   const surface=limit(rampY(r,x,z),r.apron,r.deck)
   if(surface<=hi&&surface>=lo)return surface
  }
  const h=sample(x,z,hi,lo,foot)
  if(x<10.54||x>19.09||z<4.24||z>8.94)return h
  return max(h,sample(x-.018,z,hi,lo),sample(x+.018,z,hi,lo))
 }
 function sample(x,z,hi,lo,foot=0,receiver=false){
  const set=floors[key(x,z)]||empty
  let best=-Infinity
  for(let j=0;j<set.length;j++){
   const i=set[j]
   if(data[i+9]>hi||data[i+10]<max(lo,best))continue
   const x0=data[i],z0=data[i+2], px=x-x0,pz=z-z0,inv=data[i+11]
   const u=(px*(data[i+8]-z0)-pz*(data[i+6]-x0))*inv
   if(u<-.0001||u>1.0001)continue
   const v=((data[i+3]-x0)*pz-(data[i+5]-z0)*px)*inv
   if(v<-.0001||u+v>1.0001)continue
   const h=data[i+1]*(1-u-v)+data[i+4]*u+data[i+7]*v
   if(h<=hi&&h>=lo&&h>best)best=h
  }
  const extra=max(moving(x,z),play.support(x,z,foot),crossing(x,z))
  if(extra<=hi&&extra>=lo&&extra>best)best=extra
  // The floor grid intentionally omits geometry below -120 mm.
  // Match the continuous vinyl bottom, including its rounded corners.
  if(pit.inside(x,z)&&pit.bottom<=hi&&pit.bottom>=lo)best=max(pit.bottom,best)
  // Walk on the real tray. The loose blue blocks displace around the
  // shins, so the root never snaps from cube to cube as the pile turns.
  if(foam.inside(x,z)&&foam.bottom<=hi&&foam.bottom>=lo)best=max(foam.bottom,best)
  return best
 }
 function moving(x,z){
  if(x>-21.82&&x<-18.91&&z>-7.76&&z<-4.31)return lift.position.y+mount
  if(rocker.contains(x,z))return rocker.height(z)
  for(const {position:v} of discs){
   const r2=(v.x-x)**2+(v.z-z)**2
   if(r2<=.742**2)return v.y+(r2<=.492**2?.046:r2<=.651**2?.0285:r2<=.675**2?.025:.002)
  }
  return -Infinity
 }
 function collide(pos,rad=.211){
  play.collide(pos)
  cones.decor?.resolve(pos,rad)
  // Occupancy follows a swap. Never leave a static robot on an empty pad.
  if(crew&&pos.z>6.8&&pos.x< -11){
   for(let i=0;i<3;i++){
    if(i===crew.id||pos.y>crew.parked[i].position.y+[1.39,1.1,1.47][i])continue
    const dx=pos.x-crew.docks[i],dz=pos.z-7.65,d=Math.hypot(dx,dz),r=.36+rad
    if(d<r){pos.x+=dx*(r-d)/(d||1);pos.z+=d?dz*(r-d)/d:-r}
   }
  }
  pit.rim(pos,rad)
  lookout.resolve(pos,rad)
  // Separate against the moving drum and the narrower pedestal below.
  for(const {position:v} of discs){
   if(pos.y>=v.y-.15)continue
   const dx=pos.x-v.x,dz=pos.z-v.z,dist=Math.hypot(dx,dz)
   const radius=rad+(pos.y+1.245>v.y-.43?.758:.592)
   if(dist<radius){
    pos.x=v.x+radius*(dist?dx/dist:1);pos.z=v.z+radius*(dist?dz/dist:0)
   }
  }
  const h=pos.y+stepUp(pos),top=pos.y+1.245
  const x0=pos.x,z0=pos.z
  for(let j=iz(pos.z-rad);j<=iz(pos.z+rad);j++)for(let k=ix(pos.x-rad);k<=ix(pos.x+rad);k++){
   const set=walls[k+nx*j]||empty
   for(let t=0;t<set.length;t++){
    const i=set[t]
    if(data[i+10]<h||data[i+9]>top)continue
    for(let n=0;n<3;n++){
     const l=i+3*n, r=i+(n===2?0:3*n+3)
     let ax=data[l],az=data[l+2],dx=data[r]-ax,dz=data[r+2]-az
     let ay=data[l+1],dy=data[r+1]-ay
     if(max(ay,ay+dy)<h||min(ay,ay+dy)>top)continue
     let u=limit(((pos.x-ax)*dx+(pos.z-az)*dz)/(dx*dx+dz*dz+.0000001))
     if(Math.abs(dy)>.0001)u=limit(u,dy>0?(h-ay)/dy:(top-ay)/dy,dy>0?(top-ay)/dy:(h-ay)/dy)
     const ex=pos.x-ax-u*dx,ez=pos.z-az-u*dz,q=ex*ex+ez*ez
     if(q>rad*rad||q<.00000001)continue
     let f=rad/Math.sqrt(q)-1
     pos.x+=f*ex;pos.z+=f*ez
    }
   }
  }
  // Contact with either half of the curved end cap can steer a head-on
  // run sideways. Resolve it along the approach while preserving any
  // sideways travel the player actually made.
  const back=x0-pos.x,side=pos.z-z0
  if(side!==0&&back>Math.abs(side)){
   const r=rampAt(x0,z0,.16)
   if(r?.kind==='climb'&&x0>r.end-.24&&z0<r.near+.16&&Math.abs(pos.y-r.deck)<.06){
    pos.x-=side*side/back
    pos.z=z0
   }
  }
  // A fixed bridge ends at the carrier. Wait on the supported lip.
  if(inSpan(pos.z)&&!docked()){
   if(pos.x>=-21.82&&pos.x< -21.59&&Math.abs(pos.y-lift.position.y-mount)<.08)pos.x=-21.59
   if(pos.x>=-22.015&&pos.x<=-21.82&&pos.y>3.96&&pos.y<4.2)pos.x=-22.015
  }
  // Hold at the entrance until the carrier is level with the threshold.
  if(pos.x>-21.82&&pos.x<-18.91&&pos.z<-4.30&&pos.z>-7.76){
   const deck=lift.position.y+mount
   if(pos.y<deck-.19)pos.z=-4.30
   else if(pos.y<deck+.69){
    pos.x=min(pos.x,-19.26);pos.z=max(pos.z,-7.32)
   }
  }
  pos.x=limit(pos.x,-35.54,37.51);pos.z=limit(pos.z,-8.55,9.53)
 }
 const lens=lensProbe()
 const docks=crew?.parked.map(o=>new T.Box3().setFromObject(o))
 // Tracking cameras have thousands of decorative faces. Cache one box
 // around the head, bracket and mounting plate at each wall position.
 const housings=[],bounds=new T.Box3()
 for(const group of level.children)if(group.userData.name?.startsWith('Tracking ')){
  group.traverse(o=>{
   if(!o.isInstancedMesh)return
   if(!o.geometry.boundingBox)o.geometry.computeBoundingBox()
   for(let i=0;i<o.count;i++){
    o.getMatrixAt(i,m);m.premultiply(o.matrixWorld)
    const box=housings[i]??=new T.Box3()
    box.union(bounds.copy(o.geometry.boundingBox).applyMatrix4(m))
   }
  })
 }
 const grids=[walls,floors,overhangs]
 function cameraDistance(eye,dir,length,radius){
  lens.start(eye,dir,length,radius)
  // Dynamic shapes stay out of the static grid. The dock changes with
  // the pilot, the door slides and the lift carries its guards with it.
  if(docks)for(let i=0;i<docks.length;i++)if(crew.id!==i){
   const {min:l,max:h}=docks[i]
   lens.box(l.x,l.y,l.z,h.x,h.y,h.z)
  }
  if(eye.y+max(0,dir.y*length)>2.5)for(const {min:l,max:h} of housings){
   lens.box(l.x,l.y,l.z,h.x,h.y,h.z)
  }
  for(const {ball} of swings)lens.sphere(ball.center,ball.radius)
  for(const {position:p} of discs)lens.box(p.x-.758,p.y-.69,p.z-.758,p.x+.758,p.y+.046,p.z+.758)
  const rise=1.22*Math.abs(Math.sin(rocker.angle))
  lens.box(27.62,.83-rise,6.53,33.81,1.13+rise,8.97)
  const deck=lift.position.y+mount
  lens.box(-21.83,deck-.48,-7.87,-18.94,deck,-4.38)
  lens.box(-21.82,deck,-7.87,-18.94,deck+.95,-7.58)
  lens.box(-19.22,deck,-7.62,-18.94,deck+.95,-4.40)
  lens.box(-23.04,3.33,-7.36,-21.82,4.275,-4.67)
  lookout.occlude(lens)
  play.occlude(lens)
  cones.decor?.occlude(lens)
  // Visit cells touched by the whole swept sphere, including grazing
  // diagonals and neighbouring cells across seams. Reject by height
  // and expanded triangle bounds before doing the round-edge tests.
  const endX=eye.x+dir.x*lens.distance,endZ=eye.z+dir.z*lens.distance
  const x0=max(0,ix(min(eye.x,endX)-radius)),x1=min(nx-1,ix(max(eye.x,endX)+radius))
  const z0=max(0,iz(min(eye.z,endZ)-radius)),z1=min(nz-1,iz(max(eye.z,endZ)+radius))
  for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
   const left=x*step-38,near=z*step-11
   const t=lens.entry(left,-1,near,left+step,9,near+step)
   if(t===Infinity)continue
   const start=eye.y+dir.y*max(0,t),end=eye.y+dir.y*lens.distance
   const low=min(start,end)-radius,high=max(start,end)+radius
   for(let k=0;k<grids.length;k++){
    const set=grids[k][x+z*nx]
    if(!set)continue
    for(let u=0;u<set.length;u++){
     const i=set[u]
     if(data[i+9]>high||data[i+10]<low)continue
     const ax=data[i],az=data[i+2],bx=data[i+3],bz=data[i+5],cx=data[i+6],cz=data[i+8]
     if(lens.entry(min(ax,bx,cx),data[i+9],min(az,bz,cz),max(ax,bx,cx),data[i+10],max(az,bz,cz))===Infinity)continue
     a.fromArray(data,i);b.fromArray(data,i+3);c.fromArray(data,i+6)
     lens.triangle(a,b,c)
     if(lens.distance===0)return 0
    }
   }
  }
  return lens.distance<length?max(0,lens.distance-.003):length
 }
 const ray=new T.Ray(),rpt=new T.Vector3()
 // Hand-height rays use the triangles and driven spheres. They exclude
 // floors, camera clearance and the independently moving button blocks.
 const palm=new T.Vector3(),facing=new T.Vector3()
 function reach(pos,heading,distances){
  const dx=Math.cos(heading),dz=Math.sin(heading)
  facing.set(dx,0,dz)
  for(let j=0;j<3;j++){
   const offset=j===0?.205:j===1?-.205:0
   palm.set(pos.x-dz*offset,pos.y+(j===2?.94:.782),pos.z+dx*offset)
   distances[j]=handDistance(palm,facing,1.19)
  }
 }
 function handDistance(eye,dir,length){
  ray.set(eye,dir)
  let previous=-1,closest=lookout.sight(ray,length)
  const fir=cones.decor?.tree
  if(fir&&Math.abs(eye.x-fir.x)<2&&Math.abs(eye.z-fir.z)<2){
   const x=fir.x-eye.x,z=fir.z-eye.z,t=x*dir.x+z*dir.z
   const h=.72*.72-(x*x+z*z-t*t)
   if(h>0&&t>=0&&eye.y<1.67)closest=min(closest,max(0,t-Math.sqrt(h)))
  }
  for(const {ball} of swings)if(ray.intersectSphere(ball,rpt)){
   const dist=eye.distanceTo(rpt)
   closest=min(closest,dist)
  }
  for(let t=.04;t<closest+.23;t+=.193){
   const id=key(eye.x+dir.x*t,eye.z+dir.z*t)
   if(id===previous)continue
   previous=id
   const set=walls[id]||empty
   for(let u=0;u<set.length;u++){
    let i=set[u]
    if(data[i+9]>max(eye.y,eye.y+length*dir.y)||data[i+10]<min(eye.y,eye.y+length*dir.y))continue
    a.fromArray(data,i);b.fromArray(data,i+3);c.fromArray(data,i+6)
    if(ray.intersectTriangle(a,b,c,false,rpt))closest=min(closest,eye.distanceTo(rpt))
   }
  }
  return closest<length?closest:Infinity
 }
 // Estimate the tangent plane over a sole-length baseline. Reject ledges,
 // seams and isolated protrusions instead of accelerating down stair lips.
 function incline(p,out){
  out.set(0,0)
  const {x,y,z}=p,r=rampAt(x,z,0)
  if(r&&Math.abs(y-rampY(r,x,z))<.005)return r.across?out.set(0,r.slope):out.set(r.slope,0)
  if(y<.13||transition(x,z))return out
  if(rocker.supports(p))
   return out.set(0,-Math.tan(roll.rotation.x))
  function derivative(dx,dz){
   const a=floor(x-dx,z-dz,y+.141,y-.141),b=floor(x+dx,z+dz,y+.141,y-.141)
   if(!Number.isFinite(a+b)||Math.abs(a+b-2*y)>.028||Math.abs(b-a)<.013)return 0
   const slope=(b-a)/.384
   // The banked run can be approached diagonally.
   return Math.abs(slope)<.69?slope:0
  }
  return out.set(derivative(.192,0),derivative(0,.192))
 }
 function stepUp(p){
  if(p.z< -3.27&&p.z> -7.56&&((p.x>.87&&p.x<2.18)||(p.x>5.94&&p.x<7.34)))return .226
  if(entryDistance(p.x,p.z)<.42&&first.y-first.low<=maxRise&&p.y<first.y-.001)return maxRise
  if(matDistance(p.x,p.z)<.36&&pads.high-pads.low<=maxRise)return maxRise
  if(p.x>10.3&&p.x<19.35&&p.z>4&&p.z<9.2)return .226
  if(Math.hypot(p.x-6.75,p.z-6.59)<1.1)return .212
  return .185
 }
 return {lookout,play,pit,foam,cones,rocker,line,landingPad,incline,shadowFloor:(x,z,hi,lo)=>sample(x,z,hi,lo,0,true),get docked(){return docked()},rampProfile,transition,stepUp,floor,collide,reach,cameraDistance,moving,liftHeight:()=>lift.position.y+mount,triangles:len/12}
}

