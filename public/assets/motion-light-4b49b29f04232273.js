import {mobile,bytes} from 'motion-profile'
import {visibility,robotShadows} from 'motion-visibility'
import * as T from 'three/webgpu'
import {controlRoom} from 'motion-monitors'
import {attribute,Loop,materialColor,materialRoughness,uv,time,pass,mrt,output,normalView,vec4,mix,pmremTexture,uniform,texture3D,texture,vec2,vec3,Fn,positionWorldDirection,dFdx,dFdy,screenCoordinate,getViewPosition,rtt,float,normalWorld,positionWorld,cameraPosition,If} from 'three/tsl'

import {denoise} from 'three/addons/tsl/display/DenoiseNode.js'

// Estimate the receiver plane in shadow space. Off-centre comparisons
// follow the surface instead of cutting parallel stripes into sloped
// mats and the top of the helmet. Bound the correction at silhouettes.
const grain=()=>screenCoordinate.xy.dot(vec2(.06711056,.00583715)).fract().mul(52.982).fract()
const shadowSize=mobile?2048:4096
const daylight=Fn(({depthTexture,shadowCoord})=>{
 const dx=dFdx(shadowCoord),dy=dFdy(shadowCoord)
 const determinant=dx.x.mul(dy.y).sub(dx.y.mul(dy.x))
 const slope=vec2(dx.z.mul(dy.y).sub(dy.z.mul(dx.y)),dx.x.mul(dy.z).sub(dx.z.mul(dy.x)))
  .mul(determinant.sign()).div(determinant.abs().max(1e-13)).clamp(-2.2,2.2).toVar()
 const z=shadowCoord.z.sub(slope.abs().dot(vec2(.54/shadowSize,.54/shadowSize)))
 if(mobile){
  const sum=float(0).toVar()
  for(const x of [-.68,.68])for(const y of [-.68,.68]){
   const off=vec2(x/shadowSize,y/shadowSize)
   sum.addAssign(texture(depthTexture,shadowCoord.xy.add(off)).compare(z.add(off.dot(slope))))
  }
  return sum.mul(.25)
 }
 // Compare 2.4 m towards the sun to distinguish nearby casters from
 // the window frames and roof. Distant shadows spread further. Keep
 // the kernel fixed in light space so panning can't scramble its taps.
 const phase=shadowCoord.xy.mul(4096).sub(.5).fract().toVar()
 const blockers=float(0).toVar()
 for(const [x,y] of [[-2.3,0],[2.3,0],[0,-2.3],[0,2.3]]){
  const off=vec2(x/4096,y/4096)
  blockers.addAssign(texture(depthTexture,shadowCoord.xy.add(off)).compare(z.add(off.dot(slope)).sub(2.4/101.9)).oneMinus())
 }
 const radius=mix(1.91,4,blockers.smoothstep(0,1.76)).toVar()
 // Pair adjacent texels into one bilinear comparison. The weighted
 // centroid gives the 8 x 8 separable kernel in 16 filtered lookups.
 const inv=radius.pow2().reciprocal().toVar(),pairs=[]
 const total=vec2(0).toVar()
 const falloff=d=>vec2(1).sub(d.mul(d).mul(inv)).max(0).pow2()
 for(let i=-3;i<=3;i+=2){
  const a=vec2(i).sub(phase),b=a.add(1)
  const w0=falloff(a),w1=falloff(b)
  const weight=w0.add(w1).toVar()
  const offset=a.add(w1.div(weight.max(.00001))).div(4096).toVar()
  pairs.push({offset,weight})
  total.addAssign(weight)
 }
 const sum=float(0).toVar()
 for(const x of pairs)for(const y of pairs){
  const off=vec2(x.offset.x,y.offset.y)
  const lit=texture(depthTexture,shadowCoord.xy.add(off)).compare(z.add(off.dot(slope)))
  sum.addAssign(lit.mul(x.weight.x).mul(y.weight.y))
 }
 return sum.div(total.x.mul(total.y))
})

// Walk uses one perspective projection. Work in inverse depth along
// each ray, so both sides of the horizon share one projection per axis.
// Match the original GTAO radius, three slices, six steps and falloff.
// TSL expands the fixed loops at shader creation, keeping all tap radii
// and weights constant while the camera projection changes with the view.
function horizonMap(view,depth,camera,renderer){
 const normal=view.getTextureNode('normal')
 const inv=uniform(camera.projectionMatrixInverse),proj=uniform(camera.projectionMatrix)
 const slices=3,taps=18,steps=Math.floor(taps/slices)
 // Three r180 derives the radial spacing before truncating the loop count.
 const spacing=(taps+slices-1)/slices
 const ambient=Fn(()=>{
  const p=uv(),d=depth.sample(p).x.toVar()
  const raw=normal.sample(p).xyz.toVar()
  const n=raw.normalize().toVar()
  const eye=getViewPosition(p,d,inv).toVar(),ray=eye.normalize().negate().toVar()
  const scale=vec2(proj[0].x,proj[1].y.negate()).mul(-.5).div(eye.z).toVar()
  const zScale=eye.z.pow2().mul(inv[2].w.negate()).toVar()
  const axis=eye.div(eye.z.negate()).toVar()
  const phi=grain().mul(Math.PI/slices).toVar()
  const sum=float(0).toVar()
  for(let i=0;i<slices;i++){
   const theta=phi.add(i*Math.PI/slices)
   const dir=vec3(theta.cos(),theta.sin(),0).toVar()
   const delta=dir.xy.mul(scale).toVar()
   const side=dir.cross(ray).normalize().toVar()
   const plane=n.sub(side.mul(n.dot(side))).normalize().toVar()
   const tangent=side.cross(ray).toVar()
   const initial=ray.dot(plane.cross(side)).toVar()
   const horizon=vec2(initial,initial.negate()).toVar()
   for(let j=0;j<steps;j++){
    const r=.48*((j+1)/spacing)**1.72
    const a=depth.sample(p.add(delta.mul(r))).r
    const b=depth.sample(p.sub(delta.mul(r))).r
    // For positive eye distances z and z1, c = z * (1 - z/z1).
    // Scaling the gap vector by z/z1 preserves its direction. The
    // thickness threshold (0.76 m) scales by the same factor.
    const c=vec2(a,b).sub(d).mul(zScale).toVar()
    const valid=c.abs().lessThan(vec2(1).add(c.div(eye.z)).mul(.76))
    const f=axis.mul(c.x).add(dir.mul(r)).normalize().dot(ray)
    const g=axis.mul(c.y).sub(dir.mul(r)).normalize().dot(ray)
    horizon.addAssign(vec2(f,g).sub(horizon).max(0).mul(vec2(valid)).mul(.12+.88*2/(j+2)))
   }
   const h=horizon.clamp(-1,1).toVar()
   const squared=h.mul(h).toVar()
   const segment=h.mul(squared.oneMinus().sqrt()).sub(h.acos()).toVar()
   sum.addAssign(plane.dot(tangent).mul(segment.x.sub(segment.y))
      .add(plane.dot(ray).mul(squared.x.add(squared.y).negate().add(2))))
  }
  const lit=sum.div(2*slices).clamp(0,1).pow(1.92)
  const empty=d.greaterThanEqual(1).or(raw.dot(raw).lessThan(1e-8))
  return vec4(vec3(empty.select(1,lit)),1)
 })()
 const map=rtt(ambient,1,1,{depthBuffer:false,type:T.UnsignedByteType})
 const size=new T.Vector2()
 map.updateBeforeType='frame'
 function resize(){
  renderer.getDrawingBufferSize(size)
  const x=Math.max(1,size.x),y=Math.max(1,size.y)
  if(depth.width!==x||depth.height!==y)depth.setSize(x,y)
  const w=Math.max(1,Math.round(x*.72)),h=Math.max(1,Math.round(y*.72))
  if(map.width!==w||map.height!==h)map.setSize(w,h)
 }
 return {map,resize}
}

async function inflate(encoded){
 const stream=new Blob([bytes(encoded)]).stream().pipeThrough(new DecompressionStream('gzip'))
 return new Uint8Array(await new Response(stream).arrayBuffer())
}
// Both sides of the lane use one small distance atlas in the existing floor
// materials. Project in metres so the split UVs and the well never move a mark.
async function distanceAtlas(encoded){
 const [w,h,s]=encoded
 const data=await inflate(s)
 if(data.length!==w*h*2)throw Error('Incomplete sprint markings')
 const ink=new T.DataTexture(data,w,h,T.RGFormat,T.UnsignedByteType)
 ink.magFilter=T.LinearFilter;ink.minFilter=T.LinearMipmapLinearFilter
 ink.generateMipmaps=true;ink.anisotropy=4;ink.needsUpdate=true
 return ink
}
function printMetres(m,atlas,concrete){
 const mask=Fn(()=>{
  const along=positionWorld.x.add(14.5)
  const station=along.add(1).mul(.5).floor().clamp(0,15).toVar()
  const row=station.mul(.25).floor()
  const cell=vec2(station.sub(row.mul(4)),row.add(concrete?4:0))
  const z=positionWorld.z
  // Leave the shorter tick above 18 m clear of the hurdle bases.
  const centre=concrete?float(1.683):float(.949).add(station.equal(9).select(.049,0))
  const scale=concrete?vec2(.768,.384):vec2(.48,.24)
  const local=vec2(along.sub(station.mul(2)),z.abs().sub(centre)).mul(z.lessThan(0).select(-1,1)).div(scale).toVar()
  const coord=local.clamp(-.48,.48).add(.5).add(cell).div(vec2(4,8))
  // Keep neighboring cells out of the lower mips at grazing angles.
  const edge=local.x.abs().max(local.y.abs()).smoothstep(.39,.48).oneMinus()
  return texture(atlas,coord).rg.mul(edge)
 })().toVar()
 const base=materialColor.rgb.toVar()
 const backing=concrete?mix(base,vec3(.019,.031,.042).add(base.mul(.023)),mask.g):base
 const paint=concrete?vec3(.78,.8,.74):vec3(.70,.76,.75)
 m.colorNode=mix(backing,paint,mask.r)
 // Matte paint keeps the white digits legible in the skylight reflection.
 if(concrete)m.roughnessNode=mix(materialRoughness,.5,mask.g)
}

// Scene-linear RGB, log2 encoded from the original Cycles EXRs.
async function unpack([width,height,encoded,layout],floor=false){
 const raw=await inflate(encoded)
 if(raw.length!==width*height*3)throw Error('Incomplete lighting capture')
 const values=Uint16Array.from({length:256},(_,i)=>T.DataUtils.toHalfFloat(2**(i/15-10)))
 const data=new Uint16Array(width*height*4)
 if(layout==='delta'){
  // Invert the web transport directly into the original half-float lookup.
  // No intermediate RGB buffer, resampling or change in precision.
  const n=width*height
  let r=0,g=0,b=0
  for(let i=0,j=0;i<n;i++,j+=4){
   g=(g+raw[i])&255;r=(r+raw[n+i])&255;b=(b+raw[2*n+i])&255
   data[j]=values[(r+g)&255];data[j+1]=values[g]
   data[j+2]=values[(b+g)&255];data[j+3]=15360
  }
 }else{
  for(let i=0,j=0;i<raw.length;i+=3,j+=4){
   data[j]=values[raw[i]]
   data[j+1]=values[raw[i+1]]
   data[j+2]=values[raw[i+2]]
   data[j+3]=15360
  }
 }
 const tex=new T.DataTexture(data,width,height,T.RGBAFormat,T.HalfFloatType)
 tex.magFilter=T.LinearFilter
 tex.minFilter=T.LinearFilter
 if(floor){
  tex.channel=2
  tex.generateMipmaps=true
  tex.minFilter=T.LinearMipmapLinearFilter
 }else tex.mapping=T.EquirectangularReflectionMapping
 tex.needsUpdate=true
 return tex
}
// A single repeatable diffuse chip pattern complements the source EPDM
// normal and roughness textures. Mipmaps keep the aggregate quiet at range.
function granules(){
 const w=256,data=new Uint8Array(w*w*4)
 let seed=78349
 const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
 for(let k=0;k<data.length;k+=4){
  const n=Math.floor(166+rand()*64)
  data[k]=data[k+1]=data[k+2]=n;data[k+3]=255
 }
 for(let i=0;i<1730;i++){
  const p=Math.floor(rand()*w*w)
  const n=rand()<.43?62:253
  for(const offset of [0,1,w,rand()<.5?w+1:-1]){
   const j=((p+offset+w*w)%(w*w))*4
   data[j]=data[j+1]=data[j+2]=n
  }
 }
 const tex=new T.DataTexture(data,w,w)
 tex.wrapS=tex.wrapT=T.RepeatWrapping
 tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter
 tex.generateMipmaps=true;tex.anisotropy=4;tex.needsUpdate=true
 return tex
}
// Fine pores and small compression marks on the impact foam. Bake the
// occlusion once in the block's grain UVs so it follows each falling piece.
function expandedFoam(){
 const w=256,grain=new Uint8Array(w*w*4)
 let seed=827
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 for(let i=0;i<grain.length;i+=4){
  const value=213+42*random()
  grain[i]=grain[i+1]=grain[i+2]=value;grain[i+3]=255
 }
 for(let i=0;i<3500;i++){
  const x=random()*w,y=random()*w,r=.48+1.92*random()**2,d=.145+.57*random()
  for(let u=Math.ceil(x-r);u<=x+r;u++)for(let v=Math.ceil(y-r);v<=y+r;v++){
   const q=((u-x)**2+(v-y)**2)/(r*r)
   if(q<1){
    const k=((u&255)+(v&255)*w)*4
    grain[k]=grain[k+1]=grain[k+2]=grain[k]*(1-d*(1-q))
   }
  }
 }
 const map=new T.DataTexture(grain,w,w)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.generateMipmaps=true;map.anisotropy=4;map.needsUpdate=true
 const band=map.clone();band.channel=1
 return [map,band]
}
// The slices are horizontal measurements of reflected light, spaced 80 cm
// apart. Trilinear filtering follows moving parts without a per-frame bake.
async function bounceVolume(pack){
 const slices=await Promise.all(Array.from({length:8},(_,i)=>unpack(pack['bounce'+i])))
 const {width:w,height:h}=slices[0].image
 const data=new Uint16Array(w*h*4*slices.length)
 for(const [i,t] of slices.entries()){
  data.set(t.image.data,i*w*h*4)
  t.dispose()
 }
 const volume=new T.Data3DTexture(data,w,h,slices.length)
 volume.type=T.HalfFloatType
 volume.minFilter=volume.magFilter=T.LinearFilter
 volume.needsUpdate=true
 return volume
}

// The floor needs Pip in its reflection even when the rest of the lab
// comes from a static capture. Trace a rough reflection cone against
// broad regions of the live pose. Only the polished floor runs this code.
// The cone widens with distance, so the shoes stay better defined than
// the shell. There is no second view, mirrored scene or history buffer.
function floorReflection(player){
 const neck=player.root.getObjectByName('Neck')
 const part=()=>uniform(new T.Vector3())
 const head=part(),chest=part(),left=part(),right=part()
 const paint=part(),sole=part()
 // Mobile has no screen-space occlusion buffer. Reuse the moving
 // reflection centres to estimate how much sky each body section hides.
 const pelvis=player.root.getObjectByName('Pelvis'),hips=part(),radii=part()
 const shade=mobile?Fn(()=>{
  function coverage(center,radius){
   const delta=center.sub(positionWorld).toVar()
   const radius2=radius.pow2()
   const inverse=delta.dot(delta).max(radius2).max(.00001).reciprocal().toVar()
   const facing=normalWorld.dot(delta).mul(inverse.sqrt()).saturate()
   return facing.mul(radius2).mul(inverse)
  }
  const upper=coverage(head,radii.x).add(coverage(chest,radii.y))
  return upper.add(coverage(hips,radii.z)).mul(.73).min(.68).oneMinus()
 })():null
 function update(){
  if(!player.root.visible){
   head.value.set(0,-100,0)
   return
  }
  const guest=player.crew?.displayed
  if(mobile){
   const b=guest?.links
   const hip=b?.Pelvis??pelvis
   hip.getWorldPosition(hips.value)
   if(!b)radii.value.set(.212,.155,.125)
   else if(b.Thorax)radii.value.set(.194,.142,.104)
   else radii.value.set(.181,.115,.09)
   radii.value.multiplyScalar(player.root.scale.x)
  }
  if(guest){
   const b=guest.links
   if(b.Thorax){
    paint.value.set(.54,.87,.024);sole.value.set(.11,.16,.086)
   }else{
    paint.value.set(.85,.023,.043);sole.value.set(.49,.014,.017)
   }
   ;(b['Sensor beam']||b.Helmet).localToWorld(head.value.set(0,b.Thorax?.082:0,0))
   ;(b.Thorax||b.Waist).localToWorld(chest.value.set(0,.09,0))
   guest.legs[0].ankle.localToWorld(left.value.set(.052,-.036,0))
   guest.legs[1].ankle.localToWorld(right.value.set(.052,-.036,0))
   return
  }
  paint.value.set(1.21,1.14,1.03);sole.value.set(1.14,.17,.024)
  neck.localToWorld(head.value.set(0,.178,0))
  neck.localToWorld(chest.value.set(0,-.174,0))
  player.legs[0].ankle.localToWorld(left.value.set(.077,-.033,0))
  player.legs[1].ankle.localToWorld(right.value.set(.077,-.033,0))
 }
 function reflect(room,level){
  const reflected=room.mul(1.32).toVar()
  const delta=head.sub(positionWorld)
  const distance2=delta.dot(delta).toVar()
  If(distance2.lessThan(12),()=>{
   const ray=positionWorld.sub(cameraPosition).normalize().reflect(normalWorld).toVar()
   const blur=level.pow2().mul(.49).add(.065)
   function coverage(center,r){
    const p=center.sub(positionWorld)
    const along=ray.dot(p).max(0)
    const width=along.mul(blur).add(r)
    const miss=p.dot(p).sub(along.pow2()).max(0)
    return miss.div(width.pow2()).oneMinus().max(0).pow2().mul(float(r).div(width))
   }
   const shell=coverage(head,.32)
   const core=coverage(chest,.32)
   const shoe=coverage(left,.185).max(coverage(right,.185))
   let c=mix(reflected,paint,shell)
   c=mix(c,vec3(.078,.084,.095),core)
   c=mix(c,sole,shoe)
   reflected.assign(mix(reflected,c,distance2.smoothstep(4,12).oneMinus()))
  })
  return reflected
 }
 return {reflect,update,shade}
}

// Diffuse lighting uses the room's upper hemisphere and the measured
// return from below. Sample towards the surface normal to avoid borrowing
// black samples inside floors. Limit hot cells next to emissive panels.
function roomResponse(volume){
 const diffuse=(room,n,amount)=>{
  const p=positionWorld.add(n.mul(.22))
  const coord=vec3(p.x.add(37).div(76),float(10.5).sub(p.z).div(20),p.y.sub(.25).div(.8).add(.5).div(8))
  const returned=texture3D(volume,coord).rgb.min(1.15)
  const weight=n.y.negate().mul(.53).add(.40).clamp(0,.95).mul(amount)
  return mix(room,returned.mul(.92).add(.036),weight)
 }
 // Account for parallax in a finite hall using the distance to
 // the floor, overhead strips or side glazing along the reflected ray.
 // Bound the displacement outside a probe's neighbourhood so the window
 // pattern stays continuous even along the long axis of the building.
 function projected(map,origin,v,level){
  const d=positionWorld.sub(origin)
  const offset=d.mul(d.dot(d).mul(.048).add(1).inverseSqrt())
  const distance=vec3(10,v.y.greaterThan(0).select(float(9.8).sub(origin.y),origin.y),7)
  const inv=v.abs().div(distance.max(.8))
  const strength=inv.x.max(inv.y).max(inv.z).mul(level.smoothstep(.16,.76).oneMinus())
  const ray=v.add(offset.mul(strength)).normalize()
  return map.context({getUV:()=>ray})
 }
 const laneOrigin=vec3(-12.55,1.21,0)
 const fixed=(map,origin=laneOrigin,polish=null)=>Fn(builder=>{
  const v=builder.context.getUV(),level=builder.context.getTextureLevel()
  if(v===normalWorld)return diffuse(map,v,.64)
  const room=projected(map,origin,v,level)
  return polish?polish(room,level):room
 })()
 function moving(lane,probes){
  // A single local sampler plus the lane. All eight HDR maps are filtered
  // before the first draw. Change regions only where their weight is zero.
  const local=pmremTexture(probes[0].map),center=uniform(new T.Vector3())
  const fade=uniform(0),gain=uniform(1)
  const env=Fn(builder=>{
   const v=builder.context.getUV(),level=builder.context.getTextureLevel()
   if(v===normalWorld)return diffuse(mix(lane,local.mul(gain),fade),v,.8)
   const a=projected(lane,laneOrigin,v,level)
   const b=projected(local,center,v,level)
   return mix(a,b.mul(gain),fade)
  })()
  const smooth=T.MathUtils.smoothstep
  function update({x,y,z}){
   let index=0,w=0
   if(x< -18.8){
    // Cross between the two Summit captures through the neutral lane
    // when the local weight is zero, including on the vertical lift.
    const high=y>2.38
    index=high?3:5
    w=smooth(-x,18.8,23)*.82*smooth(Math.abs(y-2.38),0,1.16)
   }
   else if(x>20.5){index=4;w=smooth(x,20.5,26)*.87}
   else if(x< -7.2){
    if(z<0)index=6
    w=smooth(Math.abs(z),2.3,5.5)*smooth(x,-18.8,-16.6)*(1-smooth(x,-11,-7.2))
   }else{
    index=z>0?1:2
    w=smooth(Math.abs(z),1.1,4.7)*smooth(x,index===1?-7.2:4,index===1?-3:10)*(1-smooth(x,17,20.5))
   }
   const p=probes[index]
   if(local.value!==p.map)local.value=p.map
   center.value.fromArray(p.origin)
   fade.value=w;gain.value=p.scale
  }
  return {env,update}
 }
 return {fixed,moving}
}

// The original institute elevations are well beyond the glazing. Shade
// their flat faces once with the measured sun direction and a cool sky
// fill. Keep the distant ground in the same haze as the buildings.
function campus(mesh,sun){
 const g=mesh.geometry,{position:p,normal:n,color:c}=g.attributes
 const rgb=new Float32Array(p.count*3)
 const side=new T.Vector3(),day=new T.Vector3().fromArray(sun)
 for(let i=0;i<p.count;i++){
  side.fromBufferAttribute(n,i).normalize()
  const direct=Math.max(0,side.dot(day)),up=side.y
  const light=.78+up*.41+direct*1.44
  const air=T.MathUtils.smoothstep(Math.abs(p.getZ(i)),14,65)*.34+.115
  const glass=c.getZ(i)-c.getX(i)>.135
  const sky=glass?.09:0
  rgb[3*i]=(1-air)*(c.getX(i)*light+sky)+.84*air
  rgb[3*i+1]=(1-air)*(c.getY(i)*light+sky*1.38)+1.05*air
  rgb[3*i+2]=(1-air)*(c.getZ(i)*light+sky*2.02)+1.29*air
 }
 g.setAttribute('color',new T.BufferAttribute(rgb,3))
 mesh.material=new T.MeshBasicMaterial({vertexColors:true})
 mesh.castShadow=mesh.receiveShadow=false
}

// Satin panes reflect the hall more strongly at a glancing angle.
// Parallax-correct the reflection toward the ceiling and floor so a
// strip moves up the pane as the player climbs the Summit tower.
function highGlass(lane){
 const m=new T.MeshBasicNodeMaterial({transparent:true,depthWrite:false,side:T.FrontSide})
 const view=positionWorld.sub(cameraPosition).normalize()
 const ray=view.mul(vec3(1,1,-1))
 const reach=float(9.75).sub(positionWorld.y).div(ray.y.abs().max(.08)).clamp(4,24)
 const reflected=vec3(ray.x,ray.y.add(positionWorld.y.sub(1.21).div(reach)),ray.z.mul(.86)).normalize()
 const edge=view.z.abs().oneMinus().pow(5)
 const weight=edge.mul(.32).add(.066)
 const room=pmremTexture(lane,reflected,float(.13)).rgb.min(3.2)
 const tint=vec3(.14,.23,.31)
 m.opacityNode=weight.add(.1)
 m.colorNode=room.mul(weight).add(tint.mul(.1)).div(m.opacityNode)
 m.name='Satin clerestory'
 return m
}

// Integrate the window light along each view ray, ending at the same
// depth as the opaque scene. Both passes read the existing sun shadow.
// The light is orthographic, so its coordinates advance linearly.
function hallSunlight(scene,camera,renderer,sun,pack,depth){
 const native=renderer.backend.isWebGPUBackend
 const shadow=sun.shadow.map.depthTexture,sm=uniform(sun.shadow.matrix)
 const inv=uniform(camera.projectionMatrixInverse),orient=uniform(camera.matrixWorld),eye=uniform(camera.position)
 const towards=uniform(new T.Vector3(...pack.sun))
 const lightUV=s=>vec2(s.x,s.y.oneMinus())
 const litAt=s=>texture(shadow,lightUV(s)).compare((native?s.z.mul(2).sub(1):s.z).sub(.0001))
 const paneWeight=p=>p.smoothstep(-8.25,-6).mul(p.smoothstep(8.6,9.3).oneMinus())
 const slope=pack.sun[2]/pack.sun[1]

 // A single draw of camera-facing motes. Seed the field once. The
 // nearest periodic copy of a mote only changes past the fade distance.
 const count=mobile?1800:7300,origins=new Float32Array(count*3),motion=new Float32Array(count*3)
 let seed=53
 const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 for(let i=0;i<count;i++){
  origins.set([random()*36-26,random()*7.8+.17,random()*16.8-7.85],i*3)
  motion.set([random()*6.28,.005+random()**3*.022,random()],i*3)
 }
 const plane=new T.PlaneGeometry(),g=new T.InstancedBufferGeometry()
 g.index=plane.index;g.attributes=plane.attributes;g.instanceCount=count
 g.setAttribute('moteOrigin',new T.InstancedBufferAttribute(origins,3))
 g.setAttribute('moteMotion',new T.InstancedBufferAttribute(motion,3))
 const material=new T.MeshBasicNodeMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending})
 const t=uniform(0),still=matchMedia('(prefers-reduced-motion: reduce)')
 material.positionNode=Fn(()=>{
  const start=attribute('moteOrigin','vec3'),motion=attribute('moteMotion','vec3')
  const x=start.x.add(t.mul(.062)).add(t.mul(.8).add(motion.x).sin().mul(.094))
  const dx=x.sub(eye.x).div(36).add(.5).fract().sub(.5).mul(36)
  const y=start.y.sub(motion.z.mul(.04).add(.028).mul(t)).div(8).fract().mul(8)
  const bob=t.mul(.88).add(motion.x).sin().mul(.083)
  const z=start.z.sub(y.mul(slope)).add(t.mul(.71).add(motion.x).cos().mul(.093))
  const corner=orient.mul(vec4(uv().sub(.5).mul(motion.y),0,0)).xyz
  return vec3(eye.x.add(dx),y.add(bob),z).add(corner)
 })()
 material.colorNode=vec3(1.55,1.34,1.02)
 material.opacityNode=Fn(()=>{
  const delta=uv().sub(.5).mul(2).toVar(),dist=positionWorld.sub(eye).length().toVar()
  const pane=positionWorld.z.add(positionWorld.y.mul(slope))
  const fall=dist.smoothstep(.6,1.8).mul(dist.smoothstep(5.8,10.8).oneMinus())
  const height=positionWorld.y.smoothstep(.06,.3).mul(positionWorld.y.smoothstep(7.5,7.9).oneMinus())
  const s=sm.mul(vec4(positionWorld,1)).xyz.toVar()
  return delta.dot(delta).mul(-5.9).exp().mul(1.09*1.22).mul(litAt(s)).mul(paneWeight(pane)).mul(fall).mul(height)
 })()
 const motes=new T.Mesh(g,material)
 motes.name='Daylight • dust';motes.frustumCulled=false;motes.renderOrder=8
 scene.add(motes)
 let last=performance.now()
 function drift(){
  const now=performance.now()
  if(!still.matches)t.value+=Math.min(.1,(now-last)*.001)
  last=now
 }
 // The direct-render fallback has no floating-point colour pass.
 if(!depth)return {update:drift}

 const shafts=Fn(()=>{
  const p=uv(),d=depth.sample(p).x.toVar()
  const ray=orient.mul(vec4(getViewPosition(p,d,inv),0)).xyz.toVar()
  const direction=ray.normalize().toVar(),dist=ray.length().min(18).toVar()
  // Let light scatter along either end of the lane. Only the viewing
  // response changes. The sun still occludes every tap against the hall.
  const along=direction.x.mul(towards.x).abs().add(direction.yz.dot(towards.yz))
  const phase=along.mul(.5).add(.5).pow(3).mul(1.7).add(.24).toVar()
  const origin=sm.mul(vec4(eye,1)).xyz.toVar(),axis=sm.mul(vec4(direction,0)).xyz.toVar()
  const samples=mobile?18:54,step=dist.div(samples).toVar(),offset=grain().toVar(),sum=float(0).toVar()
  Loop(samples,({i})=>{
   const r=step.mul(offset.add(float(i))).toVar()
   const loc=direction.yz.mul(r).add(eye.yz).toVar()
   const pane=loc.y.add(loc.x.mul(slope)).toVar()
   const inRoom=loc.y.smoothstep(9.35,9.92).oneMinus().mul(loc.x.smoothstep(8.2,9.95).oneMinus())
   const falloff=r.smoothstep(9,18).oneMinus().mul(r.smoothstep(.12,1.1))
   const s=origin.add(axis.mul(r)).toVar()
   sum.addAssign(litAt(s).mul(paneWeight(pane)).mul(inRoom).mul(falloff))
  })
  return vec4(sum.mul(step).mul(phase),0,0,1)
 })()
 const size=new T.Vector2(),texel=uniform(new T.Vector2())
 const vol=rtt(shafts,1,1,{type:T.HalfFloatType,format:T.RedFormat,depthBuffer:false})
 vol.updateBeforeType='frame'
 const scattering=Fn(()=>{
  const light=vol.x.mul(.24).toVar()
  for(const x of [-1,1])for(const y of [-1,1])light.addAssign(vol.sample(uv().add(texel.mul(vec2(x,y)))).x.mul(.19))
  return vec3(1,.839,.636).mul(light).mul(.032*.45)
 })()
 function update(){
  drift()
  renderer.getDrawingBufferSize(size)
  // Half linear resolution with a ceiling on high-DPI screens.
  const k=Math.min(mobile?.33:.5,Math.sqrt((mobile?96000:520000)/Math.max(1,size.x*size.y)))
  const w=Math.max(1,Math.round(size.x*k)),h=Math.max(1,Math.round(size.y*k))
  if(vol.width!==w||vol.height!==h){vol.setSize(w,h);texel.value.set(.68/w,.68/h)}
 }
 return {update,scattering}
}

// The controls are independent. Neither needs a new shader when toggled.
function blurSwitch(id,key,initial=true){
 const button=document.getElementById(id),enabled=uniform(0)
 function select(on){
  enabled.value=on?1:0
  button.setAttribute('aria-checked',String(on))
 }
 button.hidden=false
 let saved
 try{saved=localStorage.getItem(key)}catch{}
 select(saved==null?initial:saved==='on')
 button.onclick=()=>{
  select(!enabled.value)
  try{localStorage.setItem(key,enabled.value?'on':'off')}catch{}
 }
 return enabled
}

// Reuse the far-focus taps for a short directional exposure. The streak
// follows the pan, falls off in the centre and starts behind the robot.
function cameraFocus(rgb,depth,camera,player){
 const inverse=uniform(camera.projectionMatrixInverse)
 const aspect=uniform(1).onRenderUpdate(()=>camera.aspect)
 const focus=mobile?float(0):blurSwitch('farFocus','motionlab.backgroundBlur')
 const motion=blurSwitch('turnBlur','motionlab.turnBlur',!matchMedia('(prefers-reduced-motion: reduce)').matches)
 const sweep=uniform(new T.Vector4(0,0,0,0))
 player.turnBlur=(dx,dy,dt)=>{
  const length=Math.hypot(dx,dy)
  const amount=motion.value*T.MathUtils.smoothstep(length/Math.max(dt,.003),.78,3.55)
  if(!amount){sweep.value.set(0,0,0,0);return}
  const guard=player.root.visible?camera.position.distanceTo(player.root.position)+.95:.35
  const scale=amount*(mobile?3.1:5.2)/(810*length)
  sweep.value.set(dx*scale/camera.aspect,dy*scale,amount,guard)
 }
 return Fn(()=>{
  const result=rgb.rgb.toVar()
  If(focus.greaterThan(.5).or(sweep.z.greaterThan(0)),()=>{
   const p=uv(),d=depth.sample(p).x.toVar()
   const range=getViewPosition(p,d,inverse).z.negate().toVar()
   const radius=focus.mul(range.smoothstep(10,26)).toVar()
   const edge=p.sub(.5).length().smoothstep(.06,.53)
   const mask=edge.mul(range.sub(sweep.w).smoothstep(0,2.4)).toVar()
   const strength=mask.mul(sweep.z).toVar()
   const trail=sweep.xy.mul(mask).toVar()
   // Ease the circular kernel into a line as the pan accelerates.
   const pitch=radius.mul(1.65/810).mul(strength.oneMinus()).toVar()
   const offset=vec2(pitch.div(aspect),pitch).toVar()
   const colour=rgb.rgb.mul(1.2).toVar(),weight=float(1.2).toVar()
   const count=mobile?4:8
   for(let i=0;i<count;i++){
    const angle=(i+.5)*Math.PI*2/count
    // Opposite pairs keep thin lines centred when the direction reverses.
    const tap=(i<count/2?1:-1)*(1+i%(count/2))/(count/2)
    const q=p.add(offset.mul(vec2(Math.cos(angle),Math.sin(angle)))).add(trail.mul(tap)).toVar()
    const dz=depth.sample(q).x.toVar()
    const allowed=dz.sub(d).smoothstep(-.00071,-.00013).toVar()
    colour.addAssign(rgb.sample(q).rgb.mul(allowed))
    weight.addAssign(allowed)
   }
   result.assign(mix(rgb.rgb,colour.div(weight),radius.max(strength.mul(2.4).saturate())))
  })
  return result
 })()
}

// A short, foot-anchored projection. Only the renderer borrows the outgoing
// pose. The controller, charging pads and collisions already use the new pilot.
function pilotTransfer(scene,player){
 const {root,crew}=player
 const reduce=matchMedia('(prefers-reduced-motion: reduce)')
 const out=.218,into=.40
 let u=1,leaving=false,from=0,phase=0
 const strength=uniform(0),base=uniform(0),size=uniform(1),cut=uniform(0)
 const beam=vec3(.13,1.65,2.62)
 const surface=Fn(()=>{
  const shaded=vec4(output).toVar()
  If(strength.greaterThan(0),()=>{
   const h=positionWorld.y.sub(base).div(size).toVar()
   const d=h.sub(cut).toVar()
   const rim=normalView.z.abs().oneMinus().saturate().pow(2)
   const rows=h.mul(219).sin().mul(.5).add(.5)
   const fringe=d.abs().smoothstep(.007,.059).oneMinus()
   const field=beam.mul(rim.mul(1.18).add(rows.pow(3).mul(.34)).add(.095))
   const lit=field.add(shaded.rgb.mul(.36)).add(vec3(1.8,4.4,5.4).mul(fringe))
   const blend=strength.mul(d.smoothstep(-.105,.008).mul(.72).add(.28))
   shaded.rgb.assign(mix(shaded.rgb,lit,blend))
  })
  return shaded
 })()

 // Two thin sections of light and a single batch of rising pixels.
 // Compile them with the initial warm-up, then cull the entire group at rest.
 const fx=new T.Group()
 fx.name='Pilot transfer'
 fx.position.y=-80
 scene.add(fx)
 const light={transparent:true,depthWrite:false,blending:T.AdditiveBlending}
 const pulse=uniform(0)
 const plate=new T.PlaneGeometry(2,2)
 function ring(foot){
  const m=new T.MeshBasicNodeMaterial(light)
  const p=uv().sub(.5).mul(2),r=p.length(),d=r.sub(.81).abs()
  const core=d.smoothstep(.007,.022).oneMinus()
  const halo=d.smoothstep(0,.17).oneMinus().pow(2).mul(.24)
  const arc=r.sub(.94).abs().smoothstep(.004,.014).oneMinus()
  const gap=p.x.abs().min(p.y.abs()).smoothstep(.055,.068)
  m.colorNode=vec3(.4,2.75,4.2)
  const glow=r.smoothstep(0,.8).oneMinus().pow(2).mul(pulse)
  m.opacityNode=core.add(halo).add(foot?arc.mul(gap).mul(.68).add(glow):0).mul(strength)
  const mesh=new T.Mesh(plate,m)
  mesh.rotation.x=-Math.PI/2
  fx.add(mesh)
  return mesh
 }
 const pad=ring(true),scan=ring(false)
 const spark=new T.MeshBasicNodeMaterial(light)
 spark.colorNode=vec3(.83,3.4,4.8)
 spark.opacityNode=strength
 const bits=new T.InstancedMesh(new T.BoxGeometry(),spark,24)
 bits.frustumCulled=false
 fx.add(bits)
 const tile=new T.Object3D()
 const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
 function cancel(){
  u=1;leaving=false;strength.value=0
 }
 function begin(){
  if(!root.visible||reduce.matches)return cancel()
  // Extra taps redirect the collapse or reverse a partial reconstruction.
  if(leaving)return
  if(u===1)phase=0
  from=crew.id
  leaving=true
 }
 function step(dt){
  if(!leaving&&u===1)return 1
  phase+=dt
  if(leaving){
   u-=dt/out
   if(u<=0){leaving=false;u=-u*out/into}
  }else u=Math.min(1,u+dt/into)
  return smooth(u*1.9)
 }
 function restore(){
  if(leaving&&from!==crew.id)crew.display(crew.id)
  root.scale.setScalar(1)
  root.updateMatrixWorld(true)
 }
 function prepare(){
  if((!leaving&&u===1)||!root.visible||reduce.matches){
   fx.visible=false
   if(strength.value||leaving||u<1)cancel()
   return
  }
  if(leaving&&from!==crew.id)crew.display(from)
  const s=1-.96*(1-u)**2.8+.1*Math.sin(Math.PI*u)*(1-u)
  const y=.02+1.6*smooth(u)
  root.scale.setScalar(s)
  root.updateMatrixWorld(true)
  base.value=root.position.y
  size.value=s
  cut.value=y
  strength.value=1-smooth((u-.42)/.58)
  pulse.value=1.4*(1-smooth(u*3.8))
  fx.visible=true
  fx.position.copy(root.position)
  pad.position.y=.026
  pad.scale.setScalar(.55+.17*(1-s)+.16*u)
  pad.rotation.z=phase*2.6
  scan.position.y=.026*(1-s)+y*s
  scan.scale.setScalar(.21+.37*s)
  for(let i=0;i<bits.count;i++){
   const f=(i*.618034+phase*1.25)%1
   const a=i*2.4+phase*.96,r=.29+.18*Math.sin(i*34.1)**2
   const w=Math.sin(f*Math.PI)*.014
   tile.position.set(r*Math.cos(a),.016+f*1.51,r*Math.sin(a))
   tile.scale.set(w,w*(1.4+i%5),w)
   tile.updateMatrix()
   bits.setMatrixAt(i,tile.matrix)
  }
  bits.instanceMatrix.needsUpdate=true
  return restore
 }
 return {surface,begin,cancel,prepare,step}
}

// Restore the fine grain lost as the long print sheets are reduced.
// Use the existing granule tile in the authored grain coordinates. This
// keeps the material fixed to rocking platforms and the moving lift.
function mobileSurface(m,chips){
 const stock=m.normalMap?.name
 const stone=stock==='Stone-N',track=stock==='SBR-N'
 if(m.normalMap?.channel!==1||(!stone&&!track&&stock!=='EPDM-N'))return
 const sample=texture(chips,uv(1).mul(stone?1:track?.605:.516)).r.sub(.76).toVar()
 const base=(m.colorNode??materialColor.rgb).toVar()
 // Printed pigment partly fills the pores. Keep light stencils quiet.
 const gain=stone?float(.32):mix(track?1.98:1.16,.28,base.r.smoothstep(.06,.5))
 const detail=stone?sample:sample.negate()
 let reflectance=base.mul(detail.mul(gain).add(1))
 if(m.name.includes('burnished slab')){
  // Match the original 2 m saw cuts. The reduced colour map retains
  // their soft margins but loses the narrow contact line in the middle.
  const p=positionWorld.xz
  const delta=p.mul(.5).add(.5).fract().sub(.5).abs().mul(2)
  const pixel=dFdx(p).abs().add(dFdy(p).abs()).max(.0001)
  const joint=pixel.mul(.5).add(.004).sub(delta).min(.008).div(pixel).saturate()
  reflectance=reflectance.mul(joint.x.max(joint.y).mul(-.42).add(1))
 }
 m.colorNode=reflectance
 m.roughnessNode=(m.roughnessNode??materialRoughness).sub(sample.mul(stone?.12:.185)).clamp(.16,1)
}

// One filtered emission atlas replaces the individual LED dies on Pip.
// The parked and moving robots share the original seven panel surfaces.
async function panelLights(player,bake){
 if(!bake)return
 const prefix='07 • Display • '
 const panel=player.root.getObjectByName('Pip · '+prefix+'black matrix')
 if(!panel)return
 const [coords,rgb]=await Promise.all(bake.map(inflate))
 if(coords.length!==panel.geometry.attributes.position.count*4||rgb.length!==256*256*3)
  throw Error('LED print does not match Pip')
 const pixels=new Uint8Array(256*256*4)
 for(let i=0,j=0;i<rgb.length;i+=3,j+=4){
  pixels[j]=rgb[i];pixels[j+1]=rgb[i+1];pixels[j+2]=rgb[i+2];pixels[j+3]=255
 }
 const light=new T.DataTexture(pixels,256,256)
 light.magFilter=T.LinearFilter;light.minFilter=T.LinearMipmapLinearFilter
 light.generateMipmaps=true;light.anisotropy=2;light.needsUpdate=true
 const uv=new T.BufferAttribute(new Uint16Array(coords.buffer,coords.byteOffset,coords.length/2),2,true)
 const dies=[]
 for(const root of [player.root,player.crew.parked[0]])root.traverse(o=>{
  if(!o.isMesh||!o.material.name.startsWith(prefix))return
  if(o.geometry===panel.geometry){
   o.geometry.setAttribute('uv',uv)
   o.material.emissive.setRGB(1,1,1)
   o.material.emissiveIntensity=3.9
   o.material.emissiveMap=light
  }else dies.push(o)
 })
 for(const o of dies)o.removeFromParent()
}

// At mobile resolution the original casing curves can fall between samples.
// Filter their actual widths in helmet space, before the display edge pass.
function mobileSeams(root){
 const trim=root.getObjectByName('Pip · casing seams, retainers and springs')
 const seams=trim?.userData.casing
 const shell=root.getObjectByName('Pip · 07 • Display housing • porcelain white')
 if(!shell?.isSkinnedMesh||seams?.length!==2)return
 const bone=shell.skeleton.bones.findIndex(b=>b.name==='Helmet')
 if(bone<0)return
 const inverse=shell.skeleton.boneInverses[bone]
 const {position,skinIndex}=shell.geometry.attributes
 // Exclude the ear inserts, which share the white ceramic finish.
 const span=Math.max(...seams.map(s=>s.extent))+.005
 const local=new T.Vector3(),x=new Float32Array(position.count).fill(1)
 let found=false
 for(let i=0;i<x.length;i++)if(skinIndex.getX(i)===bone){
  local.fromBufferAttribute(position,i).applyMatrix4(inverse)
  if(Math.abs(local.z)<span){x[i]=local.x;found=true}
 }
 if(!found)return
 shell.geometry.setAttribute('caseX',new T.BufferAttribute(x,1))
 const g=trim.geometry
 const kept=g.index.array.filter((_,i)=>!seams.some(s=>i>=s.first&&i<s.first+s.count))
 const ink=new T.Color().fromBufferAttribute(g.attributes.color,g.index.getX(seams[0].first))
 g.setIndex(new T.BufferAttribute(kept,1))
 shell.material.colorNode=Fn(()=>{
  const a=attribute('caseX','float')
  const pixel=vec2(dFdx(a),dFdy(a)).length().max(.00001).toVar()
  // Area of each seam within the projected pixel, including grazing views.
  const coverage=s=>pixel.mul(.5).add(s.width*.5).sub(a.sub(s.centre).abs()).min(s.width).div(pixel).clamp(0,1)
  return mix(materialColor.rgb,vec3(ink.r,ink.g,ink.b),coverage(seams[0]).max(coverage(seams[1])))
 })()
}

// These maps only need the renderer. Filter them while the hall is still
// arriving, before the first material or shadow pass touches a probe.
export async function prepareRoom(renderer){
 const el=document.getElementById('radiance')
 const pack=JSON.parse(el.textContent)
 el.remove()
 const [laneRaw,bayRaw,courtRaw,jumpRaw,floor,upperRaw,pitRaw,volume]=await Promise.all([unpack(pack.lane),unpack(pack.bay),unpack(pack.court),unpack(pack.jumps),unpack(pack.floor,true),unpack(pack.summit),unpack(pack.gauntlet),bounceVolume(pack)])
 // Generate maps before any shadow or colour pass. Some WebGL drivers
 // otherwise cache an empty probe when compiling the first material.
 const [groundRaw,slalomRaw]=await Promise.all([unpack(pack.lower),unpack(pack.slalom)])
 const metres=mobile?await distanceAtlas(pack.metres):null
 const pmrem=new T.PMREMGenerator(renderer)
 const lower=pmrem.fromEquirectangular(groundRaw).texture
 const slalom=pmrem.fromEquirectangular(slalomRaw).texture
 groundRaw.dispose();slalomRaw.dispose()
 const lane=pmrem.fromEquirectangular(laneRaw).texture
 const bay=pmrem.fromEquirectangular(bayRaw).texture
 const court=pmrem.fromEquirectangular(courtRaw).texture
 const jumps=pmrem.fromEquirectangular(jumpRaw).texture
 const summit=pmrem.fromEquirectangular(upperRaw).texture
 const gauntlet=pmrem.fromEquirectangular(pitRaw).texture
 upperRaw.dispose();pitRaw.dispose()
 courtRaw.dispose();jumpRaw.dispose();laneRaw.dispose();bayRaw.dispose();pmrem.dispose()
 const {sun,color,strength,grade,exposure,panels}=pack
 return {pack:{sun,color,strength,grade,exposure,panels},volume,floor,metres,lower,slalom,lane,bay,court,jumps,summit,gauntlet}
}

export async function roomLighting(scene,world,player,renderer,camera,prepared){
 const {pack,volume,floor,metres,lower,slalom,lane,bay,court,jumps,summit,gauntlet}=await prepared
 if(mobile)await panelLights(player,pack.panels)
 scene.backgroundNode=mix(vec3(1.16,1.39,1.67),vec3(.32,.58,.93),positionWorldDirection.y.smoothstep(-.06,.68))
 const response=roomResponse(volume)
 const laneMap=pmremTexture(lane)
 scene.environment=lane
 scene.environmentNode=response.fixed(laneMap)
 const gloss=floorReflection(player)
 const slabEnv=response.fixed(laneMap,undefined,gloss.reflect)
 const zones=new Map([
  [lane,scene.environmentNode],
  [bay,response.fixed(pmremTexture(bay),vec3(-13.78,1.19,5.94))],
  [court,response.fixed(pmremTexture(court),vec3(7.9,1.54,5.42))],
  [jumps,response.fixed(pmremTexture(jumps),vec3(13.31,1.46,-4.34))],
  [lower,response.fixed(pmremTexture(lower),vec3(-23.60,1.33,1.70))],
  [slalom,response.fixed(pmremTexture(slalom),vec3(-11.16,.94,-6.10))],
  [summit,response.fixed(pmremTexture(summit),vec3(-25.1,4.98,0))],
  [gauntlet,response.fixed(pmremTexture(gauntlet),vec3(29.4,3.52,-2.3))]
 ])
 scene.environmentIntensity=.945
 scene.fog=new T.FogExp2(0xbad0e8,.0034)
 const sun=new T.DirectionalLight(new T.Color(...pack.color),pack.strength*.44)
 sun.target.position.set(1,3,.5)
 sun.position.fromArray(pack.sun).multiplyScalar(53).add(sun.target.position)
 sun.castShadow=true
 sun.shadow.filterNode=input=>{
  input.depthTexture.magFilter=input.depthTexture.minFilter=T.LinearFilter
  return daylight(input)
 }
 sun.shadow.mapSize.set(shadowSize,shadowSize)
 Object.assign(sun.shadow.camera,{left:-34,right:34,top:37,bottom:-37,near:.1,far:102})
 sun.shadow.camera.updateProjectionMatrix()
 sun.shadow.normalBias=.014;sun.shadow.bias=-.000067;sun.shadow.radius=1.65
 scene.add(sun,sun.target)
 const overhead=new T.HemisphereLight(0xecf3ff,0xe7d6c4,.21)
 const strip=new T.DirectionalLight(0xe1edff,.64)
 strip.position.set(.2,5,-2.45)
 scene.add(overhead,strip)
 // The three strips are aimed down the faces of the charging cabinets.
 for(const x of [-16.52,-14.41,-12.30]){
  const lamp=new T.PointLight(0xdaf4ff,1.36,2.25,2)
  lamp.position.set(x,1.66,7.17)
  scene.add(lamp)
 }
 const glass=highGlass(lane)
 const pores=expandedFoam(),chips=granules()
 world.traverse(o=>{
  if(!o.isMesh)return
  let m=o.material
  const area=o.userData.name||o.parent?.userData.name||''
  const zone=area+' '+o.name
  if((o.userData.name||'').startsWith('Walk • Campus ')||zone.includes('Walk • Campus '))return campus(o,pack.sun)
  if(m.name==='Satin clerestory'){o.material=glass;return}
  if(/Breakaway/.test(zone)&&m.normalMap?.name==='Pore-N'){
   m=o.material=m.clone()
   m.roughness=1;m.metalness=0
   m.normalScale.setScalar(1.16)
   m.aoMap=pores[m.normalMap.channel];m.aoMapIntensity=o.isInstancedMesh?.66:.48
   if(o.isInstancedMesh){
    // Preserve a small dye variation across the four shared shells.
    const tint=o.geometry.attributes.color
    m.vertexColors=false
    m.color.setRGB(.96+.36*(tint.getX(0)-.84),.151+.44*(tint.getY(0)-.11),.016)
   }
  }
  // The loose pieces move independently. Sample in the original UVs
  // so the porous surface turns with the cube, even after a spill.
  if(area.startsWith('Crash foam')&&m.normalMap){
   m=o.material=m.clone()
   m.roughness=.96;m.metalness=0
   m.normalScale.multiplyScalar(1.25)
   m.aoMap=pores[m.normalMap.channel];m.aoMapIntensity=.49
   m.envMap=gauntlet;m.envMapIntensity=1.33
  }
  if(area.startsWith('Spheres •')){
   m=o.material=m.clone()
   // Reconstruct the smooth mould normal on the decimated sphere,
   // including both sides of UV splits. No new vertices or triangles.
   const g=o.geometry,pos=g.attributes.position
   const n=new T.BufferAttribute(new Float32Array(pos.count*3),3),v=new T.Vector3()
   for(let i=0;i<n.count;i++)v.fromBufferAttribute(pos,i).normalize().toArray(n.array,i*3)
   g.setAttribute('normal',n)
   m.envMap=jumps;m.envMapIntensity=1.94
   m.color.multiplyScalar(1.13)
   m.normalScale.multiplyScalar(.70)
   m.roughness=.344
  }
  if(m.name==='Walk • Service flooring'){
   const p=o.geometry.attributes.position,uv=new Float32Array(2*p.count)
   for(let i=0;i<p.count;i++){uv[i*2]=p.getX(i)*.83;uv[i*2+1]=p.getZ(i)*.83}
   o.geometry.setAttribute('uv',new T.BufferAttribute(uv,2))
   m.map=chips;m.color.multiplyScalar(1.13)
  }
  // The high steelwork sees a smaller fraction of the windows than the
  // lane probe. Darken the underside of the roof, leaving the strips lit.
  if(/Envelope and services|19 m span|19_m_span/.test(zone)&&!m.transparent&&!m.emissive.getHex()){
   const range=new T.Box3().setFromObject(o,true)
   if(range.max.y>6){
    const p=o.geometry.attributes.position
    const rgb=new Float32Array(p.count*3),base=o.geometry.attributes.color
    const v=new T.Vector3(),mat=new T.Matrix4()
    if(o.isInstancedMesh)o.getMatrixAt(0,mat)
    mat.premultiply(o.matrixWorld)
    for(let i=0;i<p.count;i++){
     v.fromBufferAttribute(p,i).applyMatrix4(mat)
     const t=T.MathUtils.smoothstep(v.y,4.9,10.4)
     rgb[i*3]=(base?base.getX(i):1)*(1-.51*t)
     rgb[i*3+1]=(base?base.getY(i):1)*(1-.48*t)
     rgb[i*3+2]=(base?base.getZ(i):1)*(1-.445*t)
    }
    o.geometry.setAttribute('color',new T.BufferAttribute(rgb,3))
    o.material=m=m.clone()
    m.vertexColors=true
    m.envMap=lane;m.envMapIntensity=.82
   }
  }
  // Sweep the timing trace on the actual LED matrix. The two legends stay
  // at constant intensity. No dynamic texture uploads or extra render pass.
  if(m.name==='Gallery • LED ribbon'&&m.emissiveMap){
   m.roughness=.63;m.envMapIntensity=.14
   m.emissiveIntensity=1.85
   if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    m=o.material=renderer.library.fromMaterial(m)
    const u=uv().x,led=texture(m.emissiveMap).rgb
    const head=time.mul(.29).fract().mul(.29).add(.386)
    const pulse=u.sub(head).abs().smoothstep(.003,.037).oneMinus()
    const trace=u.smoothstep(.422,.432).mul(u.smoothstep(.63,.64).oneMinus())
    m.emissiveNode=led.mul(trace.mul(pulse).mul(led.b.add(led.r).smoothstep(.045,.24)).mul(3.1).add(1.85))
   }
  }
  if(/diagnostic atlas/.test(m.name)){m.roughness=.59;m.metalness=0;m.emissiveIntensity=1.48}
  if(/burnished slab|track rubber|concrete • (east|west)|slalom tread|dock mat|ML • Court|ML • Grades|ML • Agility/.test(m.name)){
   const p=o.geometry.attributes.position, tex=new Float32Array(p.count*2)
   for(let i=0;i<p.count;i++){
    tex[i*2]=(p.getX(i)+37)/76
    tex[i*2+1]=(10.5-p.getZ(i))/20
   }
   o.geometry.setAttribute('uv2',new T.BufferAttribute(tex,2))
   m.lightMap=floor;m.lightMapIntensity=1.84
   m.envMap=lane;m.envMapIntensity=.92
   if(m.roughnessMap)m.roughness*=.9
   m.normalScale.multiplyScalar(.7)
  }
  if(zone.includes('Walk •')&&!/Signs|Breakaway|Status|Gallery|Consoles|Cone /.test(zone)){
   m=o.material=m.clone()
   const drums=zone.includes('Drums')
   m.envMap=drums?jumps:zone.includes('Walk • Bay')?bay:/Walk • (Court|Block|Button|Socket|Incline)/.test(area)?court:lane
   m.envMapIntensity=drums?1.12:1.13
   if(m.name.includes('Court')){
    m.roughness=.58
    if(m.lightMap)m.lightMapIntensity=1.03
    m.normalScale.multiplyScalar(.67)
    m.color.setRGB(.64,.89,.99)
   }
   if(m.name.includes('Traction sheet')){
    m.map=chips;m.color.multiplyScalar(1.29)
   }
   if(m.name.includes('Grades'))m.lightMapIntensity=1.02
   if(m.name.includes('Cherry')){m.clearcoatRoughness=.153;m.normalScale.multiplyScalar(.32)}
   if(m.name.includes('Foam')){m.clearcoatRoughness=.185;m.normalScale.multiplyScalar(.68);m.roughness=.35}
   if(zone.includes('Incline')&&!m.lightMap&&m.roughnessMap){
    m.roughness*=.84
    m.normalScale.multiplyScalar(.82)
   }
  }
  // Assign location-specific light to the static courses as well as
  // the pilot. Several surfaces share a finish across different rooms.
  const west=/^(Summit$|Summit lift|Walk • (Bank|Transfer|Summit displays))/.test(area)
  const east=/^(Gauntlet|Swing joint|Lift carriage|Roll •|Walk • (Climb|Foam entry|Crossing|Ramp shoe))/.test(area)
  if((west||east)&&!m.transparent&&!m.emissiveMap&&!m.emissive?.getHex()){
   m=o.material=m.clone()
   const stock=m.map?.name
   const upstairs=area==='Walk • Transfer'||area==='Walk • Summit displays'||stock==='LiftTread'||stock==='SummitDeck'||stock==='Decks'
   m.envMap=west?(upstairs?summit:lower):gauntlet
   m.envMapIntensity=west?(upstairs?1.09:1.10):1.29
   if(/^(Decks|SummitDeck|LiftBridge|LiftTread|Transfer(Top|Far|Low|Turn)|Chute|Return|Rocker|Bank|Board|Catch)$/.test(stock)){
    m.roughness*=stock==='Bank'?.84:.76
    m.normalScale.multiplyScalar(.66)
    m.color.multiplyScalar(1.08)
   }
  }
  if(m.name.includes('printed urethane')){
   m.roughness=.49;m.normalScale.multiplyScalar(.65)
  }
  if(area.startsWith('Walk • Cone ')&&!m.name.includes('EPDM')){
   m=o.material=m.clone()
   m.envMap=slalom;m.envMapIntensity=1.17
   m.normalScale.multiplyScalar(.64)
   if(m.name.includes('printed PVC')){
    m.roughness=.308;m.clearcoat=.30;m.clearcoatRoughness=.157
    m.color.multiplyScalar(1.09)
   }
   if(m.name.includes('Microprismatic')){
    m.roughness=.29;m.clearcoatRoughness=.15
    m.color.multiplyScalar(1.15)
   }
  }
  if(area.startsWith('Contour seat')&&m.name.endsWith('Fabric')){
   m=o.material=m.clone()
   m.color.multiplyScalar(1.46)
   m.normalScale.multiplyScalar(.67)
   m.roughness*=.86
   m.envMap=lane;m.envMapIntensity=1.14
  }
  if(m.name.includes('PVC top')){
    m=o.material=m.clone()
    m.envMap=lane;m.envMapIntensity=1.14
    m.color.multiplyScalar(1.04)
    m.roughness=.353;m.clearcoat=.29;m.clearcoatRoughness=.183
    m.normalScale.multiplyScalar(.49)
  }
  if(m.name.includes('dock mat'))m.lightMapIntensity=.32
  if(m.name.includes('Observation •')){m.opacity=zone.includes('Walk • Bay')?.225:.58;m.metalness=.43}
  if(o.parent?.userData.name?.startsWith('Dock 0')||m.name.includes('dock mat')){
   m=o.material=m.clone()
   m.envMap=bay;m.envMapIntensity=.985
  }
  // Explicit environment maps bypass scene.environmentNode in Three.
  // Keep the button cap as a regular physical material. The puzzle
  // clones its original red finish to switch between idle and solved.
  if(zones.has(m.envMap)&&!m.name.includes('Cherry')){
   m=o.material=renderer.library.fromMaterial(m.clone())
   m.envNode=zones.get(m.envMap)
   if(/burnished slab|concrete • (east|west)/.test(m.name)){
    m.envNode=slabEnv
    m.roughness*=m.name.includes('slab') ? .55 : .72
    m.envMapIntensity=.99
   }
   if(m.name.includes('track rubber')){m.roughness*=.6;m.envMapIntensity=1.06}
   if(metres&&/burnished slab|track rubber/.test(m.name))printMetres(m,metres,m.name.includes('slab'))
   if(mobile)mobileSurface(m,chips)
  }
 })
 const responsePip=response.moving(laneMap,[
  {map:bay,origin:[-13.78,1.19,5.94],scale:1.56},
  {map:court,origin:[7.90,1.54,5.42],scale:1.19},
  {map:jumps,origin:[13.31,1.46,-4.34],scale:1.08},
  {map:summit,origin:[-25.1,4.98,0],scale:1.04},
  {map:gauntlet,origin:[29.4,3.52,-2.3],scale:1.45},
  {map:lower,origin:[-23.60,1.33,1.70],scale:1.09},
  {map:slalom,origin:[-11.16,.94,-6.10],scale:1.1}
 ])
 const transfer=player.transfer=pilotTransfer(scene,player)
 player.root.traverse(o=>{
  if(!o.isMesh)return
  const m=renderer.library.fromMaterial(o.material.clone())
  m.envMap=null
  if(m.name.includes("Clear optical")){m.opacity=.235;m.roughness=.087}
  if(m.name.includes("porcelain white")){m.roughness=.223;m.clearcoatRoughness=.126}
  if(gloss.shade&&!m.transparent&&!m.aoMap)m.aoNode=gloss.shade
  m.envNode=responsePip.env
  m.outputNode=transfer.surface
  o.material=m
 })
 if(mobile)mobileSeams(player.root)
 robotShadows(player)
 renderer.toneMapping=T.AgXToneMapping
 renderer.toneMappingExposure=2**pack.exposure*1.03
 const native=!!renderer.backend.isWebGPUBackend
 const post=new T.PostProcessing(renderer)
 const grade=native||renderer.backend.gl?.getExtension('EXT_color_buffer_float')
 let resizeAO,resizeAA,depth,air,gradeScene,prepare
 if(grade){
  const fxaa=mobile?(await import('three/addons/tsl/display/FXAANode.js')).fxaa:null
  const view=pass(scene,camera,{samples:mobile?0:4}),rgb=view.getTextureNode('output')
  // Match the colour and normal attachments of the real pass. In r180
  // compileAsync captures these synchronously once renderer.init resolves.
  // Restore them before yielding so overlapping batches cannot restore a
  // stale target when their pipeline promises resolve out of order.
  if(native)prepare=()=>{
   const target=renderer.getRenderTarget(),outputs=renderer.getMRT()
   try{
    renderer.setRenderTarget(view.renderTarget)
    renderer.setMRT(view.getMRT())
    return renderer.compileAsync(scene,camera)
   }finally{
    renderer.setRenderTarget(target)
    renderer.setMRT(outputs)
   }
  }
  else if(renderer.backend.parallel)prepare=()=>view.compileAsync(renderer)
  let hdr=rgb.rgb
  depth=view.getTextureNode('depth')
  if(native&&!mobile){
   view.setMRT(mrt({output,normal:normalView}))
   // Resolve the exact depth sample used by Three once. Both the horizon
   // search and the denoiser then read a single-channel texture instead
   // of repeatedly fetching from the multisampled depth attachment.
   depth=rtt(vec4(depth.r,0,0,1),1,1,{
    format:T.RedFormat,type:T.FloatType,minFilter:T.NearestFilter,magFilter:T.NearestFilter,depthBuffer:false
   })
   depth.updateBeforeType='frame'
   const shade=horizonMap(view,depth,camera,renderer)
   resizeAO=shade.resize
   const occlusion=denoise(shade.map,depth,view.getTextureNode('normal'),camera)
   occlusion.radius.value=3.2;occlusion.depthPhi.value=.075;occlusion.normalPhi.value=3
   hdr=cameraFocus(rgb,depth,camera,player).mul(mix(.12,1,occlusion.r))
  }
  else hdr=cameraFocus(rgb,depth,camera,player)
  // Convert scene-linear light through Blender's actual AgX look, just once.
  const [n,encoded]=pack.grade
  const raw=atob(encoded),table=new Uint8Array(n*n*n*4)
  for(let i=0,j=0;i<raw.length;i+=3,j+=4){
   table[j]=raw.charCodeAt(i);table[j+1]=raw.charCodeAt(i+1);table[j+2]=raw.charCodeAt(i+2);table[j+3]=255
  }
  const lut=new T.Data3DTexture(table,n,n,n)
  lut.minFilter=lut.magFilter=T.LinearFilter;lut.needsUpdate=true
  post.outputColorTransform=false
  gradeScene=scattering=>{
   const colour=scattering?hdr.add(scattering):hdr
   const index=colour.max(.00024414).log2().add(12).div(18).clamp(0,1).mul((n-1)/n).add(.5/n)
   const graded=vec4(texture3D(lut,index).rgb.add(grain().sub(.5).div(255)),1)
   // The first warm draw creates the sun shadow. Wait for the final
   // lighting graph so we only allocate one 8-bit buffer for mobile FXAA.
   if(fxaa&&scattering){
    const size=new T.Vector2()
    const display=rtt(graded,1,1,{type:T.UnsignedByteType,depthBuffer:false})
    display.updateBeforeType='frame'
    resizeAA=()=>{
     renderer.getDrawingBufferSize(size)
     if(display.width!==size.x||display.height!==size.y)display.setSize(size.x,size.y)
    }
    // FXAA expects display colour. Retain some original detail on small type.
    post.outputNode=mix(display,fxaa(display),.8)
   }else post.outputNode=graded
   post.needsUpdate=true
  }
  gradeScene()
  renderer.toneMapping=T.NoToneMapping
 }
 // Only the light direction is needed after setup. Let the compressed
 // panoramas and light maps leave memory when the loading screen closes.
 const sunlight={sun:pack.sun}
 let visible
 const refreshMonitors=controlRoom(scene,camera)
 const draw=(warming=false)=>{
  visible??=visibility(world,camera,sun)
  if(!warming)visible()
  refreshMonitors()
  resizeAO?.()
  // Three creates the shadow texture lazily during the first warm batch.
  if(!air&&sun.shadow.map){
   air=hallSunlight(scene,camera,renderer,sun,sunlight,depth)
   gradeScene?.(air.scattering)
  }
  air?.update()
  resizeAA?.()
  responsePip.update(player.root.position)
  const restore=warming?null:transfer.prepare()
  try{
   gloss.update()
   if(grade)post.render()
   else renderer.render(scene,camera)
  }finally{restore?.()}
 }
 draw.prepare=prepare
 return draw
}
