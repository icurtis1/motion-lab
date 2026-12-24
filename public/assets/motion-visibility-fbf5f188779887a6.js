import * as T from 'three/webgpu'

// The GLB merges fixed parts by finish across the 74 m hall. A single
// bounding sphere can therefore include most of the building. Work on
// render indices only, after the original collision grid has been built.
const fixed=/^(Envelope and services|Frame 01|Main hall|Building • floor|Tracking 01|Contour seat|Console chair|Walk • (Climb|Crossing|Foam entry|Ramp shoe|Consoles|Gallery fittings|Signs|Photogates|Gates|Drums|Bank|Bay|Court|Incline|Socket|Summit displays|Transfer)|Dock 0[23]|Dock 01 • Pip|Dock 01 • enclosure|Gauntlet|Summit$|Sprint and slalom|Slalom 01|Weave •|Rung •|Travel mark)/
const volume=(x,y,z,a,b,c)=>new T.Box3(new T.Vector3(x,y,z),new T.Vector3(a,b,c))

// Small spatial runs share the original vertex buffers, materials and
// draw call. Only rewrite a batch when its visible set actually changes.
function split(mesh,box){
 const geometry=mesh.geometry,idx=geometry.index
 if(!idx||idx.count<4200||mesh.material.transparent||box.min.distanceToSquared(box.max)<7)return
 const source=idx.array,position=geometry.attributes.position
 const cells=new Map(),v=new T.Vector3()
 for(let i=0;i<source.length;i+=3){
  v.fromBufferAttribute(position,source[i]).applyMatrix4(mesh.matrixWorld)
  const id=Math.floor(v.x/2.5)+128*(Math.floor(v.z/2.5)+32*Math.floor(v.y/2))
  let cell=cells.get(id)
  if(!cell){cell={box:new T.Box3(),list:[]};cells.set(id,cell)}
  cell.box.expandByPoint(v)
  for(let j=1;j<3;j++)cell.box.expandByPoint(v.fromBufferAttribute(position,source[i+j]).applyMatrix4(mesh.matrixWorld))
  cell.list.push(source[i],source[i+1],source[i+2])
 }
 if(cells.size<2)return
 const chunks=Array.from(cells.values())
 for(const cell of chunks)cell.list=new source.constructor(cell.list)
 const index=new T.BufferAttribute(new Uint32Array(idx.count),1)
 geometry.setIndex(index)
 return {chunks,upload(){
  let n=0
  for(const cell of chunks)if(cell.used){index.array.set(cell.list,n);n+=cell.list.length}
  geometry.setDrawRange(0,n)
  if(n){
   index.clearUpdateRanges();index.addUpdateRange(0,n)
   index.needsUpdate=true
  }
 }}
}
function instances(mesh){
 if(mesh.instanceColor||mesh.count<3||mesh.count>64)return
 const chunks=[],matrix=new T.Matrix4()
 const src=mesh.instanceMatrix.array
 for(let i=0;i<mesh.count;i++){
  mesh.getMatrixAt(i,matrix);matrix.premultiply(mesh.matrixWorld)
  chunks.push({box:mesh.geometry.boundingBox.clone().applyMatrix4(matrix),list:src.slice(i*16,i*16+16)})
 }
 return {chunks,upload(){
  let n=0
  for(const cell of chunks)if(cell.used)src.set(cell.list,16*n++)
  mesh.count=n
  if(n)mesh.instanceMatrix.needsUpdate=true
 }}
}

// The sun sees a depth silhouette. Keep the original materials, seams
// and every vertex on the colour pass. In the shadow pass, combine rigid
// parts with the same skeleton and merge nearby samples on the same
// link at 1/256 m, less than one quarter of a shadow texel. Never merge
// a blended toe, fingertip or joint with a rigid neighbour.
function shadowBatch(parts){
 const first=parts[0],skinned=first.isSkinnedMesh
 let vertices=0,indices=0
 for(const m of parts){
  vertices+=m.geometry.attributes.position.count
  indices+=m.geometry.index.count
 }
 const xyz=new Float32Array(vertices*3),faces=new Uint32Array(indices)
 const joints=skinned&&new Uint16Array(vertices*4),weights=skinned&&new Float32Array(vertices*4)
 const cell=new Map(),ids=new Uint32Array(vertices)
 let count=0,end=0
 for(const m of parts){
  const g=m.geometry,idx=g.index.array
  const {position:p,skinIndex:bone,skinWeight:w}=g.attributes
  for(let i=0;i<p.count;i++){
   const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
   const mixed=skinned&&w.getX(i)!==1
   // Within one robot each 11-bit grid axis spans 8 m. Reserve
   // the high bits above the position for the rigid joint index.
   const key=((Math.round(x*256)*2048+Math.round(y*256))*2048+Math.round(z*256))+
     (skinned?bone.getX(i)*(2**37):0)
   let id=mixed?undefined:cell.get(key)
   if(id===undefined){
    id=count++
    if(!mixed)cell.set(key,id)
    xyz[3*id]=x;xyz[3*id+1]=y;xyz[3*id+2]=z
    if(skinned){
     const k=i*4,j=id*4
     for(let a=0;a<4;a++){joints[j+a]=bone.array[k+a];weights[j+a]=w.array[k+a]}
    }
   }
   ids[i]=id
  }
  for(let j=0;j<idx.length;j+=3){
   const a=ids[idx[j]],b=ids[idx[j+1]],c=ids[idx[j+2]]
   if(a===b||a===c||b===c)continue
   faces[end++]=a;faces[end++]=b;faces[end++]=c
  }
  m.castShadow=false
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.BufferAttribute(xyz.slice(0,3*count),3))
 g.setIndex(new T.BufferAttribute(count<65536?new Uint16Array(faces.subarray(0,end)):faces.slice(0,end),1))
 const matte=new T.MeshBasicMaterial({side:first.material.side})
 let shadow
 if(skinned){
  g.setAttribute('skinIndex',new T.BufferAttribute(joints.slice(0,4*count),4))
  g.setAttribute('skinWeight',new T.BufferAttribute(weights.slice(0,4*count),4))
  shadow=new T.SkinnedMesh(g,matte)
  shadow.bind(first.skeleton,first.bindMatrix)
  shadow.frustumCulled=false
 }else shadow=new T.Mesh(g,matte)
 shadow.name='Rig shadow'
 shadow.layers.set(2)
 shadow.castShadow=true
 shadow.userData.shadowOnly=true
 // Visibility follows the source part when the player changes pilot.
 first.add(shadow)
}

export function robotShadows(player){
 const groups=new Map()
 function register(o){
  if(!o.isMesh||o.isInstancedMesh||!o.castShadow||!o.geometry.index||Array.isArray(o.material))return
  const key=o.parent.id+':'+o.material.side+':'+(o.skeleton?.uuid||'rigid')
  // Different local transforms may share a parent, especially at docks.
  if(o.matrixAutoUpdate)o.updateMatrix()
  const first=groups.get(key)?.[0]
  if(first&&!first.matrix.equals(o.matrix))return
  if(first&&o.isSkinnedMesh&&!first.bindMatrix.equals(o.bindMatrix))return
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(o)
 }
 player.root.traverse(register)
 for(const robot of player.crew?.parked||[])robot.traverse(register)
 for(const parts of groups.values())if(parts.length>1)shadowBatch(parts)
}

export function visibility(world,camera,sun){
 // Layer 0 is shared. Layers 1 and 2 select the colour and shadow
 // passes independently, including casters behind the player.
 camera.layers.enable(1)
 sun.shadow.camera.layers.enable(2)
 const frustum=new T.Frustum(),combined=new T.Matrix4(),previous=new T.Matrix4()
 const cast=sun.target.position.clone().sub(sun.position)
 cast.divideScalar(-cast.y)
 // Only two areas have receivers below the slab. Extending every
 // caster to the bottom of the lift well pulled both parked robots
 // into the shadow pass even from the far side of the start line.
 const liftWell=volume(-22.4,-2.5,-8.3,-18.3,.08,-3.9)
 const ballWell=volume(6.1,-.8,-1.6,10.3,.08,1.6)
 const drift=new T.Vector3()
 function sweep(box,out=new T.Box3()){
  const trial=Math.max(0,box.max.y+2.5)
  out.copy(box).translate(drift.copy(cast).multiplyScalar(trial)).union(box)
  const low=out.intersectsBox(liftWell)?-2.5:out.intersectsBox(ballWell)?-.8:-.06
  const depth=Math.max(0,box.max.y-low)
  out.copy(box).translate(drift.copy(cast).multiplyScalar(depth))
  out.min.y=Math.min(box.min.y,low)
  return out.union(box).expandByScalar(.15)
 }
 const room=volume(-2.84,2.24,-8.62,5.91,4.95,-5.28)
 const windows=[volume(-2.72,2.38,-5.59,5.8,4.77,-5.41),
  volume(-2.72,2.35,-8.53,-2.58,4.8,-5.41),volume(5.64,2.35,-8.53,5.79,4.8,-5.41)]
 const list=[],mobile=[],rail=world.trackingRail
 world.updateMatrixWorld(true)
 if(rail)for(const unit of rail.units)unit.shadow=sweep(unit.box)
 for(const group of world.children[0].children){
  if(rail&&(group===rail.sensors||group===rail.forks))continue
  const name=group.userData.name||''
  if(name.startsWith('Walk • Cone ')){
   const meshes=[],local=new T.Box3()
   group.traverse(o=>{
    if(!o.isMesh)return
    meshes.push(o)
    if(!o.geometry.boundingBox)o.geometry.computeBoundingBox()
    local.union(o.geometry.boundingBox)
   })
   mobile.push({group,meshes,local,box:new T.Box3(),shadow:new T.Box3()})
   continue
  }
  if(!fixed.test(name)){
   // Broad bounds cover the full travel of each mechanism. Its own
   // matrices, detailed frustum test and simulation are left alone.
   let box
   if(name.startsWith('Crash foam'))box=volume(22,-.25,-9.3,38,4.4,7.3)
   else if(/^Walk • (Block|Button)/.test(name))box=volume(-4.2,-.2,3.42,8.31,1.37,9.85)
   else if(/^(Roll •|Swing joint|Lift carriage)/.test(name))box=volume(23,-1,-10,38,11,10)
   else if(name==='Summit lift')box=volume(-30,-1,-10,-18,7,1)
   if(box)group.traverse(o=>{if(o.isMesh)list.push({o,box,shadow:sweep(box)})})
   continue
  }
  group.traverse(o=>{
   if(!o.isMesh||o.isSkinnedMesh||!o.visible)return
   const g=o.geometry
   if(!g.boundingBox)g.computeBoundingBox()
   if(!g.boundingSphere)g.computeBoundingSphere()
   const box=g.boundingBox.clone()
   if(o.isInstancedMesh){
    o.computeBoundingBox();o.computeBoundingSphere()
    box.copy(o.boundingBox)
   }
   box.applyMatrix4(o.matrixWorld)
   const parts=o.isInstancedMesh?instances(o):split(o,box)
   const margin=o.userData.motionMargin
   if(margin)box.expandByScalar(margin)
   if(parts)for(const c of parts.chunks){
    if(margin)c.box.expandByScalar(margin)
    c.shadow=sweep(c.box)
   }
   list.push({o,box,shadow:sweep(box),parts})
   o.matrixAutoUpdate=false;o.matrixWorldAutoUpdate=false
  })
 }
 let enclosed=false,first=true
 const sees=b=>first||(!enclosed||room.intersectsBox(b))&&frustum.intersectsBox(b)
 return ()=>{
  camera.updateMatrixWorld()
  combined.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
  const changedCamera=first||!previous.equals(combined)
  if(changedCamera)frustum.setFromProjectionMatrix(combined,camera.coordinateSystem)
  const p=camera.position
  enclosed=p.z< -5.59&&p.z> -8.4&&p.y>2.36&&p.y<4.72&&p.x> -2.58&&p.x<5.63&&!windows.some(b=>frustum.intersectsBox(b))
  // Free cones can move while the camera is stationary. They use
  // baked hall coordinates under a single moving rigid transform.
  for(const {group,meshes,local,box,shadow} of mobile){
   group.updateWorldMatrix(true,false)
   box.copy(local).applyMatrix4(group.matrixWorld)
   const mask=(sees(box)?2:0)|(sees(sweep(box,shadow))?4:0)
   for(const o of meshes)o.layers.mask=mask
  }
  rail?.present(sees,changedCamera)
  if(!changedCamera)return
  if(!first)previous.copy(combined)
  for(const {o,box,shadow,parts} of list){
   let draw=!o.userData.shadowOnly&&sees(box),shade=o.castShadow&&sees(shadow)
   if(parts&&(draw||shade)){
    let changed=false,any=false,lit=false
    for(const cell of parts.chunks){
     const inView=draw&&sees(cell.box),inSun=shade&&sees(cell.shadow)
     const used=inView||inSun
     if(used!==cell.used){changed=true;cell.used=used}
     any||=inView;lit||=inSun
    }
    if(changed)parts.upload()
    draw=any;shade=lit
   }
   o.layers.mask=(draw?2:0)|(shade?4:0)
  }
  first=false
 }
}
