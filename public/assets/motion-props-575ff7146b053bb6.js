import {simulateFoam} from 'motion-foam'
import * as T from 'three/webgpu'
import {limit,approach} from 'motion-actor'

const {abs,max,min,hypot}=Math
const name=o=>o.userData.name||''
export const obstacle=o=>/^(Breakaway • row|Walk • (Contact|Breakaway|Block|Button|Status|Court|Signs|Socket))/.test(name(o))
const scratch=new T.Matrix4(),unit=new T.Vector3(1,1,1)

// Soft, local occlusion below displaced foam. Separate it from sunlight so
// the contacts move even where the windows throw the court into shade.
export function contacts(level,count,box){
 const pixels=new Uint8Array(96*96*4)
 for(let j=0;j<96;j++)for(let i=0;i<96;i++){
  const u=abs(i-47.5)/48,v=abs(j-47.5)/48
  const d=box?hypot(max(0,u-.482),max(0,v-.482))-.076:hypot(u,v)-.24
  const opacity=box?.45*Math.exp(-max(0,d)*7)+.37*limit(1-d*21):.46*limit(1-d/.71)**2
  pixels.set([255,255,255,Math.round(255*limit(opacity))],4*(j*96+i))
 }
 const tex=new T.DataTexture(pixels,96,96)
 tex.minFilter=tex.magFilter=T.LinearFilter;tex.needsUpdate=true
 const mat=new T.MeshBasicMaterial({color:0x111b28,transparent:true,depthWrite:false,map:tex})
 const batch=new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),mat,count)
 batch.userData.name='Walk • Contact'
 batch.frustumCulled=false;batch.renderOrder=1
 level.add(batch)
 const write=(i,x,y,z,width)=>{
  batch.setMatrixAt(i,scratch.makeScale(width,1,width).setPosition(x,y,z))
  if(i===count-1)batch.instanceMatrix.needsUpdate=true
 }
 // One optional, variable-size draw for balls that roll onto the track.
 write.show=n=>{
  batch.visible=n>0
  batch.count=n
  if(n)batch.instanceMatrix.needsUpdate=true
 }
 return write
}

// Original 7 by 9 foam wall. Share the geometry of the unprinted blocks,
// and give each section of the two continuous printed rows its own bone.
function foamWall(level){
 const pieces=[],carriers=new Set()
 function piece(home,body,mesh,index=0){
  const p={home,body,mesh,index,rest:body.quaternion.clone()}
  pieces.push(p)
  return p
 }
 for(const group of level.children.slice()){
  if(name(group).startsWith('Breakaway • row')&&group.isInstancedMesh){
   group.frustumCulled=false;carriers.add(group)
   for(let i=0;i<group.count;i++){
    const body=new T.Object3D()
    group.getMatrixAt(i,scratch)
    scratch.decompose(body.position,body.quaternion,body.scale)
    piece(body.position.clone(),body,group,i)
   }
  }else if(name(group).startsWith('Walk • Breakaway')){
   const parity=Number(name(group).slice(-1)),bones=[],ids=new Map()
   const batches=group.isMesh?[group]:group.children.slice()
   for(const batch of batches){
    const g=batch.geometry,p=g.attributes.position
    const indices=new Uint16Array(p.count*4),weights=new Float32Array(p.count*4)
    for(let j=0;j<p.count;j++){
     const row=parity+2*Math.round(((p.getY(j)-.119)/.15-parity)/2),col=Math.round(p.getZ(j)/.273)
     const id=row*7+col
     if(!ids.has(id)){
      const b=new T.Bone()
      b.position.set(0,.119+.15*row,.273*col)
      ids.set(id,bones.length)
      piece(b.position.clone(),b)
      bones.push(b)
      level.add(b)
     }
     indices[j*4]=ids.get(id);weights[j*4]=1
    }
    g.setAttribute('skinIndex',new T.BufferAttribute(indices,4))
    g.setAttribute('skinWeight',new T.BufferAttribute(weights,4))
   }
   for(const bone of bones)bone.updateMatrixWorld(true)
   const skeleton=new T.Skeleton(bones)
   for(const old of batches){
    const mesh=new T.SkinnedMesh(old.geometry,old.material)
    mesh.bind(skeleton,new T.Matrix4())
    mesh.frustumCulled=false;mesh.castShadow=mesh.receiveShadow=true
    level.add(mesh);mesh.userData.name='Walk • Breakaway skin'
   }
   group.removeFromParent()
  }
 }
 if(pieces.length!==63)throw Error('Expected the 63 Runway wall blocks, found '+pieces.length)
 const contact=contacts(level,pieces.length,false)
 function update(broken){
  for(const p of pieces)if(p.mesh){
   scratch.compose(p.body.position,p.body.quaternion,unit)
   p.mesh.setMatrixAt(p.index,scratch)
  }
  for(let i=0;i<pieces.length;i++){
   const q=pieces[i].body.position
   const y=abs(q.x)<.18&&abs(q.z)<1.02?.045:abs(q.z)<1.42?.031:q.z>3.71?.056:.002
   contact(i,q.x,y,q.z,!broken?0:.49*limit(1.22-(q.y-y)*1.67))
  }
  for(const obj of carriers)obj.instanceMatrix.needsUpdate=true
 }
 return simulateFoam(pieces,update)
}

export function activities(level){
 const wall=foamWall(level)
 const button=level.children.find(o=>name(o)==='Walk • Button')
 const lamp=level.children.find(o=>name(o)==='Walk • Status')
 const cubes=level.children.filter(o=>name(o).startsWith('Walk • Block')).map(mesh=>{
  const center=new T.Box3().setFromObject(mesh,true).getCenter(new T.Vector3())
  return {mesh,x:center.x,z:center.z,start:center,vx:0,vz:0,pad:null}
 })
 const contact=contacts(level,cubes.length,true)
 const material=lamp.material=lamp.material.clone(),amber=material.emissive.clone(),green=new T.Color(0x43ff9b)
 // The Flex court has six columns and three rows. Use the tile centres
 // for both the flush LED inserts and the box capture points.
 const tile=(i,j)=>({x:-4.014+(i+.5)*11.99/6,z:3.71+(j+.5)*1.92})
 const panels=button.userData.panels=[tile(2,0),tile(1,2),tile(3,0)]
 const cap=[]
 button.traverse(o=>{
  if(!o.isMesh||!o.material.name.includes('Cherry'))return
  const m=o.material=o.material.clone()
  cap.push({m,red:m.color.clone(),lit:new T.Color(m.name.includes('lip')?0x04834b:0x09d46c)})
 })
 const denied=new T.Color(0xff1811)
 let depressed=0,pushing=0,pressed=false,complete=false,covered=0,count=0
 function finish(value){
  complete=value;button.userData.complete=value
  for(const {m,red,lit} of cap){
   m.color.copy(value?lit:red)
   m.emissive.copy(lit).multiplyScalar(value?.19:0)
  }
 }
 // Once most of the box is over a free panel, ease the last few cm
 // into the centre. A parked block is solid and can still be climbed.
 function settle(b,dt){
  if(!b.pad)for(const pad of panels){
   if(!pad.taken&&max(abs(b.x-pad.x),abs(b.z-pad.z))<.26){
    b.pad=pad;pad.taken=true;b.vx=b.vz=0;break
   }
  }
  if(!b.pad||b.pad.lit)return
  const p=b.pad
  b.x=approach(b.x,p.x,13,dt);b.z=approach(b.z,p.z,13,dt)
  if(max(abs(b.x-p.x),abs(b.z-p.z))<.012){
   b.x=p.x;b.z=p.z;p.lit=true;count++
   covered|=1<<panels.indexOf(p)
   button.userData.covered=covered;button.userData.count=count
  }
 }
 const bx=6.75,bz=6.59
 const size=.442
 function sync(){
  for(const b of cubes)b.mesh.position.set(b.x-b.start.x,0,b.z-b.start.z)
  for(let i=0;i<cubes.length;i++)contact(i,cubes[i].x,.059,cubes[i].z,1.53)
  button.position.y=-.094*depressed
  button.userData.pressed=pressed
  if(complete)material.emissive.copy(green)
  else material.emissive.copy(amber).lerp(denied,depressed)
  material.color.copy(material.emissive)
 }
 function reset(){
  wall.reset()
  depressed=pushing=count=covered=0;pressed=false;finish(false)
  button.userData.covered=button.userData.count=0
  for(const p of panels)p.taken=p.lit=false
  for(const b of cubes){b.pad=null;b.x=b.start.x;b.z=b.start.z;b.vx=b.vz=0}
  sync()
 }
 function support(x,z,foot=0){
  let h=(x>=-4.014&&x<=7.976&&z>=3.71&&z<=9.47)?.055:-Infinity
  for(const b of cubes)if(hypot(max(abs(x-b.x)-size,0),max(abs(z-b.z)-size,0))<=foot)h=.924
  const r=hypot(x-bx,z-bz)
  if(r<.764)h=r<.507?.498-.094*depressed:r<.661?.332:.247
  return h
 }
 function bounds(b){
  b.x=limit(b.x,-3.48,7.435);b.z=limit(b.z,4.24,8.54) // leave room to get behind a block
  const dx=b.x-bx,dz=b.z-bz
  const x=dx-limit(dx,-size,size),z=dz-limit(dz,-size,size),r=hypot(x,z)
  if(r<.763&&r>0){b.x+=x*(.763/r-1);b.z+=z*(.763/r-1)}
 }
 function tick(dt,pos,vx,vz,on){
  // The court sleeps when idle outside the play area. Finish any
  // in-flight movements and spring returns before skipping work.
  if((pos.z<3.26||pos.x< -4.53||pos.x>8.5)&&!pressed&&depressed<.0001&&pushing<.0001&&
     !cubes.some(b=>abs(b.vx)+abs(b.vz)>.0001||(b.pad&&!b.pad.lit)))return
  const r=hypot(pos.x-bx,pos.z-bz)
  const down=r<.504&&pos.y>=.375&&pos.y<.55&&on
  if(down&&!pressed&&!complete&&count===panels.length)finish(true)
  pressed=down
  depressed=approach(depressed,pressed?1:0,pressed?28:12,dt)
  let push=0
  for(const b of cubes){
   if(b.pad)continue
   const dx=pos.x-b.x,dz=pos.z-b.z
   const x=dx-limit(dx,-size,size),z=dz-limit(dz,-size,size),d=hypot(x,z)
   if(pos.y<.78&&d<.383&&d>.001){
    const request=max(0,-(vx*x+vz*z)/d)
    const speed=min(1.72,request*.79)
    push=max(push,limit(request/1.14))
    if(request>.03){
     b.vx=approach(b.vx,-x/d*speed,22,dt);b.vz=approach(b.vz,-z/d*speed,22,dt)
    }
   }
   if(abs(b.vx)+abs(b.vz)<.0001){b.vx=b.vz=0;continue}
   b.x+=b.vx*dt;b.z+=b.vz*dt
   b.vx*=Math.exp(-dt*7);b.vz*=Math.exp(-dt*7)
   bounds(b)
  }
  for(const b of cubes)if(!b.pad?.lit)settle(b,dt)
  for(let i=0;i<4;i++)for(const a of cubes)for(const b of cubes){
   if(a===b||a.pad)continue
   const x=2*size-abs(a.x-b.x),z=2*size-abs(a.z-b.z)
   if(min(x,z)<=0)continue
   const axis=x<z?'x':'z',shift=(a[axis]>b[axis]?1:-1)*min(x,z)*(b.pad?1:.5)
   a[axis]+=shift;bounds(a)
   if(!b.pad){b[axis]-=shift;bounds(b)}
  }
  pushing=approach(pushing,push,push>0?19:10,dt)
  if(!push&&pushing<.001)pushing=0
  sync()
 }
 function collide(p){
  // Keep a contact radius while descending past the top edge. A missed
  // landing must resolve outside even if the centre has crossed the face.
  if(p.y>=.889)return
  const radius=p.y<.78?.362:.115
  for(const b of cubes){
   const dx=p.x-b.x,dz=p.z-b.z
   const x=dx-limit(dx,-size,size),z=dz-limit(dz,-size,size),d=hypot(x,z)
   if(d<.00001){
    if(abs(dx)>=abs(dz))p.x=b.x+(Math.sign(dx)||1)*(size+radius)
    else p.z=b.z+Math.sign(dz)*(size+radius)
   }else if(d<radius){p.x+=x*(radius/d-1);p.z+=z*(radius/d-1)}
  }
 }
 function occlude(lens){
  if(!wall.broken)lens.box(-.11,.04,-.96,.11,1.4,.96)
  for(const b of cubes)lens.box(b.x-size,.055,b.z-size,b.x+size,.924,b.z+size)
 }
 return {wall,button,cubes,reset,support,tick,collide,occlude,get pushing(){return pushing},get pressed(){return pressed},get count(){return count},get complete(){return complete}}
}
