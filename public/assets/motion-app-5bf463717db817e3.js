import {mobile,bytes} from 'motion-profile'
import {fitCrew} from 'motion-crew'
import {mapView} from 'motion-minimap'
import {screens} from 'motion-screens'
import {gameEffects} from 'motion-sound'
import {decorate} from 'motion-holiday'
import * as T from 'three/webgpu'
import {mrt,vec4,uv,uniform,materialOpacity} from 'three/tsl'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {articulate,limit,approach,pipSprint} from 'motion-actor'
import {prepareRoom,roomLighting} from 'motion-light'
import {makeCourse,hallAnimation} from 'motion-course'
const $=id=>document.getElementById(id)
const {PI,sin,cos,min,max,hypot}=Math
const turn=(a,b)=>Math.atan2(sin(a-b),cos(a-b))
const frame=()=>new Promise(r=>requestAnimationFrame(r))
const message=(txt,p)=>{
 if(p)p=54+Math.round(46*(p-18)/82)
 if($('status').textContent!==txt)$('status').textContent=txt
 $('percent').textContent=p+'%'
 $('bar').firstElementChild.style.transform='scaleX('+p/100+')'
}
let tt
function say(s){$('toast').textContent=s;$('toast').style.opacity=1;clearTimeout(tt);tt=setTimeout(()=>$('toast').style.opacity=0,1850)}
function fail(e){
 console.error(e);$('load').classList.remove('leaving');$('load').hidden=false
 message('The 3D view could not start. Try compatibility mode or open this file in a browser with hardware acceleration.',0)
 $('retry').hidden=false;$('retry').onclick=()=>{location.hash='compatibility';location.reload()}
}
function pixels(){
 const block=$('asset');block.remove();return block.model
}
export function softSpot(scene){
 const dim=128,pix=new Uint8Array(dim*dim*4)
 for(let j=0;j<dim;j++)for(let i=0;i<dim;i++){
  let r=((i-63.5)/63.5)**2+((j-63.5)/63.5)**2
  pix.set([255,255,255,Math.round(255*max(0,1-r)**(mobile?2.38:3.3))],(j*dim+i)*4)
 }
 const tex=new T.DataTexture(pix,dim,dim);tex.magFilter=T.LinearFilter;tex.needsUpdate=true
 return function(width,depth,alpha){
  const m=new T.Mesh(new T.PlaneGeometry(width,depth,width>1?16:10,width>1?12:8),new T.MeshBasicMaterial({vertexColors:true,color:0x050f1b,map:tex,opacity:alpha,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetUnits:-2}))
  const colors=new T.BufferAttribute(new Float32Array(4*m.geometry.attributes.position.count).fill(1),4)
  m.geometry.setAttribute('color',colors.setUsage(T.DynamicDrawUsage))
  m.userData.coverage=new Float32Array(colors.count)
  m.rotation.x=-PI/2;m.renderOrder=2;scene.add(m);return m
 }
}
// The four corners share one mesh. UVs encode distance along each arm
// and height in the projection. Animate the reveal without texture uploads.
export function footmark(scene,camera,native){
 camera.layers.enable(1)
 const points=[],colors=[],coords=[],indices=[]
 const blue=[.016,1.22,1.98],ice=[.28,1.88,2.5],white=[2.42,3.65,3.8],ink=[.002,.039,.067]
 function strip(sx,sz,rows){
  const start=points.length/3,count=8
  for(const [y,offset,rgb,alpha] of rows){
   const w=.375+offset,d=w-.029
   for(const [x,z,fade,t] of [[.139,w,0,1],[.163,w,.57,.88],[.188,w,1,.76],[d,w,1,0],
      [w,d,1,0],[w,.188,1,.76],[w,.163,.57,.88],[w,.139,0,1]]){
    points.push(x*sx,y,z*sz)
    colors.push(...rgb,alpha*fade)
    coords.push(t,limit((y-.041)/.104))
   }
  }
  for(let row=1;row<rows.length;row++)for(let j=0;j<count-1;j++){
   const i=start+(row-1)*count+j
   indices.push(i,i+1,i+count,i+1,i+count+1,i+count)
  }
 }
 for(const sx of [-1,1])for(const sz of [-1,1]){
  // A faint curtain of light between luminous strokes, clear of the floor.
  strip(sx,sz,[[.038,0,blue,0],[.085,0,blue,.22],[.134,0,blue,.45]])
  for(let i=0;i<6;i++){
   const y=.045+.015*i,a=.32+i*.095
   strip(sx,sz,[[y,0,blue,0],[y+.002,0,ice,a],[y+.006,0,ice,a],[y+.009,0,blue,0]])
  }
  strip(sx,sz,[[.129,0,blue,.46],[.133,0,white,.94],[.145,0,white,1]])
  strip(sx,sz,[[.145,-.071,blue,0],[.145,-.04,blue,.095],[.145,-.024,blue,.4],[.145,-.019,ink,.47],[.145,-.014,white,1],
   [.145,.014,white,1],[.145,.019,ink,.47],[.145,.024,blue,.4],[.145,.04,blue,.095],[.145,.071,blue,0]])
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(points,3))
 g.setAttribute('color',new T.Float32BufferAttribute(colors,4))
 g.setAttribute('uv',new T.Float32BufferAttribute(coords,2))
 g.setIndex(indices);g.computeVertexNormals()
 const m=new T.MeshBasicNodeMaterial({side:T.DoubleSide,vertexColors:true,depthWrite:false,transparent:true,toneMapped:false})
 m.forceSinglePass=true
 // Keep the underlying surface normals for the ambient occlusion pass.
 if(native)m.mrtNode=mrt({normal:vec4(0)})
 const trace=uniform(0),scan=uniform(0)
 const delay=uv().x.mul(.48).add(uv().y.mul(.29))
 const draw=trace.sub(delay).smoothstep(0,.23)
 const beam=uv().y.sub(scan).abs().smoothstep(.02,.21).oneMinus()
 m.opacityNode=materialOpacity.mul(draw).mul(beam.mul(.54).add(.94)).min(1)
 const mark=new T.Mesh(g,m)
 mark.name='Pip · landing guide';mark.visible=false
 mark.layers.set(1);mark.renderOrder=3;scene.add(mark)
 let current=null,time=0,lock=0,level=0,departure=1
 return (pad,active,dt,landing,x,z)=>{
  if(!dt){current=null;level=0;mark.visible=false;return}
  if(pad&&current!==pad){
   current=pad
   mark.position.set(x,pad.y,z)
   time=level=lock=0
   departure=1
  }
  if(!current)return
  time+=dt
  // Reverse the trace before touchdown. A moving piston can change ETA
  // during descent. Never light a cleared corner a second time.
  if(active)departure=min(departure,limit((landing-.055)/.195))
  level=limit(level+(pad?dt/.205:-dt/.115))
  trace.value=min(level,departure)
  mark.visible=trace.value>0
  if(!mark.visible){if(!pad)current=null;return}
  lock=approach(lock,active?1:0,18,dt)
  scan.value=(time*1.19%1)*1.46-.23
  m.opacity=T.MathUtils.smoothstep(trace.value,0,.82)
  m.color.setRGB(1-.87*lock,1+.18*lock,1-.57*lock)
  if(pad){
   mark.position.x=approach(mark.position.x,x,38,dt)
   mark.position.z=approach(mark.position.z,z,38,dt)
  }
  mark.position.y=current.y
  const offset=hypot(mark.position.x-current.x,mark.position.z-current.z)
  const radius=limit((current.r-offset)/.53,.48,1)*(1-.09*lock)
  mark.scale.set(radius,(.79+.21*trace.value)*(1+.055*sin(time*PI*1.5)-.19*lock),radius)
 }
}

const starts=[
 ['Sprint lane','Start line',-14.36,0,0,.209,3.83],
 ['Slalom','Cone course',-15.65,-5.14,.14,.425,2.78],
 ['Charging bay','At the docks',-12.63,4.78,1.695,.133,3.09],
 ['Lookout','Seating',-4.32,-2.74,-.61,.20,3.16],
 ['Ball pit','Landing mat',5.32,1.91,-.41,.30,3.14],
 ['Summit','Lift entrance',-20.34,-2.4,-PI/2,.20,3.05],
 ['Summit top','4.2 m deck',-26.6,-4.91,1.39,.34,3.21],
 ['Gauntlet','Orange climb',24.06,-6.46,0,.29,2.84],
 ['High crossing','Pendulums',26.44,-1.07,0,.425,3.08],
 ['Rocker bridge','Return route',25.58,7.74,0,.26,2.9],
 ['Breakaway wall','Foam blocks',-4.1,0,0,.25,3.39],
 ['Button court','Fill three panels, then press red',-3.36,4.67,0,.281,3.06],
 ['Inclines','Six steps',9.63,5.303,0,.318,3.3],
 ['Jump line','Landing pads',8.18,-6.11,0,.525,3.34],
 ['Control room',mobile?'Observation deck':'Camera monitors',1.52,-6.866,PI/2,.395,1.438,2.55],
 ['Foam pit','Jump over the orange cushion',23.09,-3.417,0,.38,2.69]
]
function place(x,z){
 if(x<-18)return 'Summit'
 if(x>22)return 'Gauntlet'
 if(z>3.58&&x<-6.86)return 'Charging bay'
 if(z<-3.18&&x<-5)return 'Slalom'
 if(z<-2.45&&x<6.5)return 'Lookout'
 if(z>3.4&&x<8.39)return 'Button court'
 if(z>3.4)return 'Inclines'
 if(x>-4.32&&x<2.25&&Math.abs(z)<1.48)return 'Breakaway wall'
 if(z<-2.57)return 'Jump line'
 if(x>5.13&&x<10.83&&Math.abs(z)<2.38)return 'Ball pit'
 return 'Sprint lane'
}
// Bound the CPU work between opportunities to process input and paint.
// Keep the shared buffer conversions in scene order, including instanced meshes.
const yieldTask=()=>globalThis.scheduler?.yield?.()??new Promise(r=>setTimeout(r,0))
async function prepModel(s){
 const meshes=[]
 s.traverse(o=>{if(o.isMesh)meshes.push(o)})
 let until=performance.now()+9
 for(const o of meshes){
  const mat=o.material,g=o.geometry
  if(mat.transparent){mat.depthWrite=false;mat.side=T.FrontSide}
  o.castShadow=!mat.transparent&&!o.name.startsWith('Spheres')
  o.receiveShadow=!mat.transparent
  for(const map of [mat.map,mat.emissiveMap,mat.normalMap,mat.roughnessMap])if(map)map.anisotropy=map===mat.map?(mobile?4:12):(mobile?2:4)
  if(mat.aoMap)mat.aoMapIntensity=.87
  if(mat.emissiveIntensity>4.2)mat.emissiveIntensity=4.2
  // Use a consistent float format for both UV channels. The normalized
  // normals, tangents and colours can stay in their compact GPU formats.
  for(const name of ['uv','uv1']){
   const a=g.attributes[name]
   if(a?.normalized||a?.isInterleavedBufferAttribute){
    const f=new Float32Array(a.count*a.itemSize)
    for(let i=0;i<a.count;i++)for(let j=0;j<a.itemSize;j++)f[i*a.itemSize+j]=a.getComponent(i,j)
    g.setAttribute(name,new T.BufferAttribute(f,a.itemSize))
    if(performance.now()>until){
     await yieldTask()
     until=performance.now()+9
    }
   }
  }
 }
}
async function start(){
 const compat=location.hash==='#compatibility'
 let renderer=new T.WebGPURenderer({antialias:!mobile,powerPreference:'high-performance',forceWebGL:compat})
 const el=renderer.domElement;el.id='visual';el.tabIndex=0;$('screen').appendChild(el)
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(54,1,.045,131)
 let quality=1
 const resize=()=>{
  const w=Math.max(1,innerWidth),h=Math.max(1,innerHeight)
  camera.aspect=w/h;camera.fov=w/h<.88?67:54;camera.updateProjectionMatrix()
  const ratio=mobile?Math.min(devicePixelRatio,1.55,Math.sqrt(820000/(w*h))):Math.min(Math.max(1.18,devicePixelRatio),1.8,Math.sqrt(3400000/(w*h)))
  renderer.setPixelRatio(quality*ratio)
  renderer.setSize(w,h,false)
 }
 resize();addEventListener('resize',resize)
 const init=renderer.init()
 // The website streams lighting independently. The offline game has it
 // embedded, so this work overlaps glTF parsing on either path.
 let lighting=Promise.all([init,$('radiance').ready]).then(()=>prepareRoom(renderer))
 lighting.catch(()=>{}) // observed below, or by the download retry path
 const ready=$('asset').ready
 if(ready){
  const [loaded]=await Promise.all([ready,init])
  if(!loaded)return
 }
 await frame();message('Opening the training hall…',18)
 const stream=$('asset').stream
 const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
 stream?.install(loader,T)
 let file=await loader.parseAsync(pixels(),'')
 await init
 const native=!!renderer.backend.isWebGPUBackend
 $('engine').textContent=(native?'WebGPU':'WebGL 2 compatibility')+'  ·  Kinematic walkthrough'
 document.documentElement.dataset.renderer=native?'WebGPU':'WebGL2'
 message('Connecting the robots…',34);await frame()
 let world=file.scene
 await prepModel(world)
 const pip=world.children[0].children.find(o=>o.userData.name?.startsWith('Dock 01 • Pip'))
 const rig=JSON.parse($('rig').textContent)
 const player=fitCrew(world,articulate(pip,rig),pip,rig.guests)
 $('rig').remove()
 const mixer=hallAnimation(world,file.animations[0]);mixer.update(0)
 file=null // release loader caches before compiling materials
 scene.add(world,player.root)
 message('Lighting the course…',41);await frame()
 const draw=await roomLighting(scene,world,player,renderer,camera,lighting)
 lighting=null
 await yieldTask()
 player.crew.ready()
 const ground=makeCourse(world,mixer.swings,player.crew)
 // Keep both the mechanism and its module out of the mobile edition.
 const rail=mobile||matchMedia('(prefers-reduced-motion: reduce)').matches?null:
  (await import('motion-tracking')).trackingRail(world)
 if(rail)world.trackingRail=rail
 const holiday=decorate(scene,camera,ground.cones.decor)
 const updateScreens=screens(scene,world)
 const spot=softSpot(scene)
 const shade=spot(1.45,1.12,.395),feet=player.legs.map(()=>spot(.57,.31,.68))
 const renderMap=mapView()
 message('Preparing materials…',48);await frame()
 const sound=gameEffects(player,ground)
 const sim=controller(player,ground,mixer,camera,el,shade,feet,renderMap,footmark(scene,camera,native&&!mobile),sound)
 sim.spawn(0);sim.step(1/60);updateScreens(0,camera,player.root.position)
 const culled=[],guide=scene.getObjectByName('Pip · landing guide')
 if(guide)guide.visible=true
 // Compile all views, including casters outside the initial camera frustum.
 // Warm each batch once. Keep each shadow proxy and its source part
 // independent and restore all layer masks before the first play frame.
 const jobs=[]
 scene.traverseVisible(mesh=>{
  if(!mesh.isMesh)return
  if(mesh.frustumCulled){culled.push(mesh);mesh.frustumCulled=false}
  jobs.push([mesh,mesh.layers.mask]);mesh.layers.mask=0
 })
 // Compile the ready materials first, then upload each streamed map at full
 // resolution. No mesh is drawn with an incomplete surface, even off camera.
 const boundary=stream?.order(jobs)??jobs.length
 // Three creates the pipelines for a batch immediately, then waits for the
 // driver. Keep several batches in flight without filling a phone's queue.
 const pending=new Set()
 let failure,previous=48,batch=1
 function submit(){
  const job=draw.prepare().catch(e=>{failure=e}).finally(()=>pending.delete(job))
  pending.add(job)
 }
 try{
  for(let i=0;i<jobs.length;){
   if(i===boundary&&!await stream.finish())return
   const end=min(i<boundary?boundary:jobs.length,i+batch)
   for(let j=i;j<end;j++)jobs[j][0].layers.mask=jobs[j][1]
   const start=performance.now()
   // One real draw creates the shadow map and the render targets. Native
   // WebGPU can then prepare the rest without a full render per batch.
   // On WebGL some drivers delay the expensive work until the first draw.
   if(i&&native&&draw.prepare){
    if(pending.size>=(mobile?8:12))await Promise.race(pending)
    if(failure)throw failure
    submit()
   }else{
    if(i&&draw.prepare)await draw.prepare()
    draw(true)
   }
   const cost=performance.now()-start
   for(let j=i;j<end;j++)jobs[j][0].layers.mask=0
   // Keep the main thread available for map clicks and background image reads.
   if(native){
    const cap=mobile?32:18
    batch=!i?cap:cost>110?max(6,Math.floor(batch*.6)):cost<50?min(cap,batch+6):batch
   }
   else if(draw.prepare)batch=mobile?24:48
   else if(cost<16)batch=min(12,batch+2)
   else if(cost>34)batch=max(3,Math.floor(batch*.65))
   i=end
   const progress=48+Math.round(49*i/jobs.length)
   if(progress!==previous){
    message(progress<94?'Preparing materials…':'Finishing the first frame…',progress)
    previous=progress
   }
   // A frame already yields to input and paints the progress update.
   await frame()
  }
  if(stream&&boundary===jobs.length&&!await stream.finish())return
  await Promise.all(pending)
  if(failure)throw failure
 }finally{
  for(const [mesh,mask] of jobs)mesh.layers.mask=mask
  for(const o of culled)o.frustumCulled=true
  if(guide)guide.visible=false
 }
 jobs.length=culled.length=0
 await renderer.waitForGPU()
 await frame()
 const intro=$('load')
 const startAt=await intro.arrive?.()??0
 if(startAt){
  sim.spawn(startAt);sim.step(1/60);updateScreens(0,camera,player.root.position)
 }
 draw()
 await renderer.waitForGPU()
 message('Ready to walk',100)
 let last=performance.now(),movingAverage=.016,samples=0,elapsed=0
 const loop=now=>{
  const frameTime=max(0,(now-last)/1000),dt=max(.0001,min(.092,frameTime));last=now
  if(!document.hidden){
   sim.step(dt)
   rail?.step(dt,player.root.position,player.crew.id)
   elapsed+=frameTime
   holiday?.(elapsed)
   updateScreens(dt,camera,player.root.position,elapsed)
   draw()
   movingAverage+=.035*(dt-movingAverage)
   if(mobile){
    // Ignore one-off stalls. Two small steps at most, retained on rotation.
    samples=movingAverage>.028?samples+1:max(0,samples-2)
    if(samples>=100&&quality>.72){quality*=.84;samples=0;resize()}
   }else if(++samples===130&&movingAverage>.036&&renderer.getPixelRatio()>.96){
    renderer.setPixelRatio(max(.92,renderer.getPixelRatio()*.78))
   }
  }
  requestAnimationFrame(loop)
 }
 await frame()
 intro.classList.add('leaving')
 // Keep the game drawing under the fade, including WebGPU swap chains
 // that discard the previous canvas image on presentation.
 const fade=intro.getAnimations().find(a=>a.animationName==='arrive')
 const reveal=()=>{
  intro.hidden=true;intro.classList.remove('leaving')
  delete intro.arrive
  $('table').width=$('table').height=1
  $('beacons').replaceChildren()
  $('game').inert=false;el.focus({preventScroll:true})
 }
 if(fade)fade.finished.then(reveal,reveal)
 else reveal()
 // Use visible play time for the side clock even on a long frame.
 last=performance.now()
 document.addEventListener('visibilitychange',()=>{last=performance.now()})
 requestAnimationFrame(loop)
}

export function controller(player,ground,mixer,camera,el,shade,feet,renderMap,mark=null,sound=null){
 const crew=player.crew
 const pos=player.root.position,eye=new T.Vector3(),arm=new T.Vector3()
 const keys=new Set(),menu=$('menu'),guide=$('guide'),stick=$('stick')
 let vx=0,vz=0,vy=0,yaw=0,heading=0,pitch=0,distance=3,orbit=3,aimY=0,first=false
 let panX=0,panY=0
 let chaseX=0,chaseZ=0,zoom=0,autoLift=null,lastYaw=0
 let armSpeed=0,lensRadius=.12
 const leadVector=new T.Vector3()
 // Exact critically damped spring for a fixed goal over one display frame.
 // An approaching wall wins immediately. Clear the blocked velocity so a
 // quick turn back into open space cannot cause a rebound.
 function extend(goal,safe,dt){
  const w=goal<orbit?22:11,delta=orbit-goal
  const impulse=(armSpeed+w*delta)*dt,decay=Math.exp(-w*dt)
  orbit=goal+(delta+impulse)*decay
  armSpeed=(armSpeed-w*impulse)*decay
  if(orbit>=safe){orbit=safe;armSpeed=0}
  if(orbit<=0){orbit=0;armSpeed=max(0,armSpeed)}
 }
 function railPitch(angle,follow){
  // The open stair railing can pass between camera rays. Treat the
  // upper edge as a continuous clearance bound across the stair flight.
  if(eye.x<=7.48||eye.x>=12.4||cos(angle)<=.21||eye.y>=3.85)return pitch
  const along=(eye.x-7.31)/cos(angle)
  const across=eye.z-along*sin(angle)
  const rail=limit(-.65*across-1.28,.9,3.47)
  const clear=Math.atan2(rail+.415-eye.y,along)
  const blend=limit((-across-2.77)/.88)*limit((follow+.57-along)/.61)
  return pitch+max(0,clear-pitch)*blend
 }
 function aim(angle,tilt){
  arm.set(-cos(angle)*cos(tilt),sin(tilt),-sin(angle)*cos(tilt))
 }
 function sight(angle,tilt,reach){
  aim(angle,tilt)
  return ground.cameraDistance(eye,arm,reach,lensRadius)
 }
 let station=0,jump=0,grace=0,on=true,dx=0,dy=0,drag,thumb,prevZone,pace=0
 function close(){
  menu.hidden=guide.hidden=true;renderMap.close?.();$('loc').setAttribute('aria-expanded',false);$('help').setAttribute('aria-pressed',false)
 }
 function toggle(p){
  const open=p.hidden;close();p.hidden=!open;renderMap.menu?.()
  if(open){releaseLook();clearPointers()}
  document.body.classList.remove('hide')
  $(p===menu?'loc':'help').setAttribute(p===menu?'aria-expanded':'aria-pressed',open)
 }
 // The picker is a shortlist. Keep the full course indices stable for resets and route checks.
 const stops=menu.dataset?.stops?.split(' ').map(Number)??starts.map((_,i)=>i)
 const selectedIndex=()=>max(0,stops.indexOf(station))
 const buttons=stops.map(i=>{
  const b=document.createElement('button')
  b.setAttribute('data-start',i);b.textContent=starts[i][0];menu.append(b)
  b.onpointerenter=b.onfocus=()=>renderMap.preview?.(starts[i])
  b.onpointerleave=b.onblur=()=>renderMap.preview?.(null)
  b.onclick=()=>spawn(i);return b
 })
 let tap=null,returnYaw=0
 // Jump is buffered for a short landing window. Only Frog waits for
 // release, so a tap between two physics ticks still produces a small hop.
 let charging=false,charge=0,jumpTouch=null,airDash=false,boostView=0
 const frogHeight=power=>.29+1.08*power
 function cancelJump(){
  if(charging||charge)sound?.cancel()
  charging=false;charge=jump=preload=0;jumpTouch=null
  touchJump.classList.remove('down')
 }
 function jumpDown(){
  if(!charging&&!preload)jump=.207
 }
 const jumpKey=$('jumpKey'),touchJump=$('leap')
 let lastFill=-1,dashReady=null
 function abilityHints(){
  const frog=crew?.id===2,racer=crew?.id===1
  const fill=frog&&charging?Math.round(100*charge):0
  if(fill!==lastFill){
   lastFill=fill
   for(const el of [jumpKey,touchJump])el.style.setProperty?.('--power',fill+'%')
  }
  const ready=!racer||(!recharge&&(on||!airDash))
  if(ready!==dashReady){
   dashReady=ready
   for(const el of [$('burst'),$('dashHint')])el.classList.toggle('cool',!ready)
  }
 }
 let dockChoice=-1,quiet=0,eyeHeight=null,dash=0,recharge=0,dashX=0,dashZ=0
 const chooseButtons=[...document.querySelectorAll('[data-robot]')]
 function prompt(){
  if(!crew)return
  let next=-1,best=3.46
  if(on&&quiet<=0&&pos.z>4.28&&pos.x< -10.5&&pos.x> -18.3&&pos.y<.42){
   for(let i=0;i<3;i++){
    if(i===crew.id)continue
    const d=hypot(pos.x-crew.docks[i],pos.z-7.65)
    if(d<best&&Math.abs(pos.x-crew.docks[i])<1.33){next=i;best=d}
   }
  }
  if(next===dockChoice)return
  dockChoice=next
  $('exchange').hidden=next<0
  if(next>=0){
   $('exchangeName').textContent=crew.names[next]
   $('exchange').setAttribute('data-color',next)
  }
 }
 function switchTo(id){
  if(!crew||id===crew.id||id<0||id>2)return
  // Retain the current course, velocity, view and puzzle state. Leave space
  // at the old charger if we are standing directly on its empty pad.
  if(pos.z>6.98&&Math.abs(pos.x-crew.docks[crew.id])<.7&&pos.z<8.25){
   pos.z=6.9;pos.y=ground.floor(pos.x,pos.z,.3)
  }
  cancelJump();airDash=false;boostView=0
  player.transfer?.begin()
  crew.select(id);sound?.change(id)
  $('jumpHint').textContent=id===2?'Hold to jump':'Jump'
  touchJump.textContent=id===2?'Hold to jump':'Jump'
  touchJump.classList.toggle('coil',id===2)
  touchJump.setAttribute('aria-label',id===2?'Hold to crouch, release to jump':'Jump')
  dash=recharge=0;quiet=.55
  $('pilot').textContent=crew.names[id]
  $('readout').setAttribute('data-color',id)
  for(const b of chooseButtons)b.setAttribute('aria-pressed',Number(b.dataset.robot)===id)
  $('burst').hidden=id!==1
  $('dashHint').hidden=id!==1;$('viewHint').hidden=id===1
  close();prompt();el.focus({preventScroll:true})
  say(crew.names[id]+'  ·  '+['Balanced','Dash on ground or in air','Hold and release to jump'][id])
 }
 for(const b of chooseButtons)b.onclick=()=>switchTo(Number(b.dataset.robot))
 $('exchange').onclick=()=>switchTo(dockChoice)
 function burst(){
  if(crew?.id!==1||recharge>0||(!on&&airDash)||preload||!menu.hidden||!guide.hidden)return
  const x=held('KeyW','ArrowUp')-held('KeyS','ArrowDown')-dy
  const z=held('KeyD','ArrowRight')-held('KeyA','ArrowLeft')+dx
  const angle=hypot(x,z)>.05?yaw+Math.atan2(z,x):heading
  dashX=cos(angle);dashZ=sin(angle);dash=.178;recharge=.63
  sound?.dash()
  if(!on){
   airDash=true
   // Redirect horizontally, never reset the fall or snap to an old target.
   if(flight){flight.target=null;flight.ax=dashX;flight.az=dashZ;flight.blocked=false}
  }
 }
 function spawn(i){
  sound?.reset()
  clearPointers()
  panX=panY=0
  player.transfer?.cancel()
  cancelJump();airDash=false;boostView=0
  tap=null;returnYaw=0;dash=recharge=quiet=0;eyeHeight=null
  close();notice='';mixer.reset();ground.play.reset();ground.pit.reset();ground.foam.reset();ground.cones.reset();ground.rocker.reset();preload=impact=windup=launch=contactLock=loadHit=sideHit=0;palms.fill(Infinity);station=i;clearTimeout(tt);$('toast').style.opacity=0
  const [name,,x,z,a,p,r,level]=starts[i]
  let y=ground.floor(x,z,level??([6,8].includes(i)?4.45:i===9?1.16:.25))
  pos.set(x,Number.isFinite(y)?y:0,z);ground.collide(pos)
  flight=null;intentX=intentZ=catchTime=viewLead=0
  mark?.(null,false,0,0)
  player.reset();chaseX=chaseZ=zoom=0
  lastYaw=yaw=heading=a;autoLift=null;pitch=first?.04:p;orbit=distance=r;armSpeed=0;aimY=pos.y
  player.root.rotation.y=-heading
  vx=vz=vy=jump=grace=pace=0;on=true
  buttons.forEach((b,k)=>{
   b.classList.toggle('current',stops[k]===i)
   b.setAttribute('aria-current',stops[k]===i)
  })
  el.focus({preventScroll:true})
 }
 function change(){
  panX=panY=0
  player.transfer?.cancel()
  autoLift=null;lastYaw=yaw;armSpeed=0;orbit=distance;first=!first;eyeHeight=null;pitch=first?.035:.23;$('cam').setAttribute('aria-pressed',first)
  close();say(first?'First-person view':'Follow camera')
 }
 async function full(){
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
  catch{say('Use your browser’s full-screen control')}
 }
 if(!document.fullscreenEnabled)$('full').hidden=true
 document.addEventListener('fullscreenchange',()=>{
  const active=!!document.fullscreenElement
  $('full').setAttribute('aria-pressed',active)
  $('fullLabel').textContent=active?'Exit full screen':'Full screen'
 })
 $('loc').onclick=()=>toggle(menu)
 $('help').onclick=()=>toggle(guide)
 $('reset').onclick=()=>{spawn(station);say(starts[station][0])}
 $('cam').onclick=change;$('full').onclick=full
 // Track keycaps on input events only, including simultaneous keys and arrow aliases.
 const hints=[...document.querySelectorAll('#hud [data-keys]')].map(el=>[el,el.dataset.keys.split(' ')])
 function lightKeys(){
  for(const [el,codes] of hints)el.classList.toggle('down',codes.some(k=>keys.has(k)))
  $('mouse').classList.toggle('down',!!drag||locked())
 }
 const bindings=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space','KeyC'])
 addEventListener('keydown',e=>{
  if(!$('load').hidden||e.ctrlKey||e.metaKey||e.altKey)return
  const k=e.code
  if(k==='Escape'||k==='Tab')releaseLook()
  if(k==='Space'&&e.target.tagName==='BUTTON'&&(!menu.hidden||!guide.hidden||e.target.matches(':focus-visible')))return
  if(!menu.hidden&&(k==='ArrowDown'||k==='ArrowUp')){
   e.preventDefault()
   const i=buttons.indexOf(e.target),n=buttons.length
   buttons[i<0?selectedIndex():(i+(k==='ArrowDown'?1:n-1))%n].focus()
   return
  }
  if(bindings.has(k))e.preventDefault()
  if(e.repeat)return
  if(crew&&/^Digit[123]$/.test(k)){switchTo(Number(k[5])-1);return}
  if(k==='KeyE'&&dockChoice>=0&&menu.hidden&&guide.hidden&&!document.body.classList.contains('hide')){
   e.preventDefault();tap={id:dockChoice,age:0}
  }
  if(k==='KeyX'){burst();keys.add(k);lightKeys();return}
  keys.add(k);lightKeys()
  if(k==='KeyM'){toggle(menu);if(!menu.hidden)buttons[selectedIndex()].focus()}
  else if(k==='Slash')toggle(guide)
  else if(k==='Escape'){close();el.focus({preventScroll:true})}
  else if(k==='KeyR')$('reset').click()
  else if(k==='KeyC')change()
  else if(k==='KeyF')full()
  else if(k==='KeyH'){close();document.body.classList.toggle('hide')}
  else if(bindings.has(k)||k==='KeyQ'||k==='KeyE'){if(!menu.hidden||!guide.hidden)close();el.focus({preventScroll:true});if(k==='Space')jumpDown()}
 })
 addEventListener('keyup',e=>{
  if(keys.delete(e.code))lightKeys()
  if(e.code==='KeyE'&&tap){
   if(tap.age<.235&&dockChoice===tap.id&&menu.hidden&&guide.hidden){
    returnYaw=tap.age*2.23
    switchTo(tap.id)
   }
   tap=null
  }
 })
 const knob=$('knob'),bearing=$('stickBearing'),boost=$('boost'),dashButton=$('burst')
 let runTouch=null,dashTouch=null
 // Only start a hold after capture succeeds. A cancelled contact can already
 // be gone when the browser dispatches its pointerdown.
 function capture(e){
  if(e.button!==0)return false
  try{e.currentTarget.setPointerCapture(e.pointerId)}catch{return false}
  e.preventDefault()
  return true
 }
 function release(){
  thumb=undefined;dx=dy=0
  knob.style.transform=''
  stick.classList.remove('engaged','directed')
 }
 function stopBoost(){runTouch=null;boost.setAttribute('aria-pressed',false)}
 function stopDashPress(){dashTouch=null;dashButton.classList.remove('down')}
 function clearPointers(){
  drag=null;lightKeys();release();stopBoost();stopDashPress()
  if(charging||jumpTouch!==null)cancelJump()
 }
 function clear(){releaseLook();panX=panY=0;tap=null;returnYaw=0;keys.clear();clearPointers();cancelJump();close()}
 for(const type of ['blur','pagehide'])addEventListener(type,clear)
 document.addEventListener('visibilitychange',clear)
 addEventListener('orientationchange',clearPointers)
 // Listen at the window even if a release lands outside its control. Only
 // the owning finger can end a hold. A cancelled Frog charge must not fire.
 function finishPointer(e){
  const id=e.pointerId
  if(id===thumb)release()
  if(id===runTouch)stopBoost()
  if(id===dashTouch)stopDashPress()
  if(id===drag?.id){
   const click=drag.click&&e.type==='pointerup'&&e.button===0&&e.target===el&&
     (e.clientX-drag.x)**2+(e.clientY-drag.y)**2<=16
   drag=null;lightKeys()
   if(click)requestLook()
  }
  if(id===jumpTouch){
   if(e.type==='pointerup'){jumpTouch=null;touchJump.classList.remove('down')}
   else cancelJump()
  }
 }
 // A fresh down also retires any stale hold with the same pointer ID.
 for(const type of ['pointerup','pointercancel','lostpointercapture','pointerdown'])addEventListener(type,finishPointer,true)
 // Capture revoked before the first move may never emit lostpointercapture.
 addEventListener('pointermove',e=>{
  const id=e.pointerId
  const owner=id===thumb?stick:id===runTouch?boost:id===jumpTouch?touchJump:id===dashTouch?dashButton:id===drag?.id?el:null
  if(owner&&(e.target!==owner||(e.pointerType==='mouse'&&!e.buttons)))finishPointer(e)
 },true)
 for(const type of ['selectstart','dragstart','contextmenu'])$('game').addEventListener(type,e=>e.preventDefault())
 // Mouse look is opt-in. Touch, pen and ordinary drags keep pointer capture.
 const canLock=!mobile&&typeof el.requestPointerLock==='function'&&typeof document.exitPointerLock==='function'
 const locked=()=>document.pointerLockElement===el
 let wantLock=false
 function releaseLook(){
  wantLock=false
  if(locked())document.exitPointerLock()
 }
 function lockFailed(){
  if(!wantLock||locked())return
  wantLock=false
  say('Mouse lock unavailable · Drag to look')
 }
 function requestLook(){
  if(wantLock||document.pointerLockElement)return
  wantLock=true
  // Some browsers signal the result only through document events.
  try{el.requestPointerLock()?.catch(lockFailed)}catch{lockFailed()}
 }
 function look(x,y,s=.0041){
  const dx=x*s,next=limit(pitch+y*s,first?-1.18:-.51,1.3)
  panX+=dx;panY+=next-pitch
  yaw+=dx;pitch=next
 }
 if(canLock){
  const hint=$('lookHint')
  hint.textContent='Click to look around'
  $('lookKey').textContent='Click or drag'
  $('unlockRow').hidden=false
  renderMap.onOpen=releaseLook
  document.addEventListener('pointerlockerror',lockFailed)
  document.addEventListener('pointerlockchange',()=>{
   const active=locked()
   // Escape, focus loss or a menu can win while a request is pending.
   if(active&&!wantLock){releaseLook();return}
   if(!active)wantLock=false
   drag=null;lightKeys()
   hint.textContent=active?'Esc to release':'Click to look around'
  })
  document.addEventListener('mousemove',e=>{
   if(wantLock&&locked())look(e.movementX,e.movementY)
  })
 }
 el.onpointerdown=e=>{
  if(locked())return
  const click=canLock&&e.pointerType==='mouse'&&e.button===0&&!e.ctrlKey&&
    $('load').hidden&&menu.hidden&&guide.hidden&&$('chart').inert
  close();el.focus({preventScroll:true})
  if(drag)return
  try{el.setPointerCapture(e.pointerId)}catch{return}
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,click};lightKeys()
 }
 el.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y
  if(drag.click&&dx*dx+dy*dy<=16)return
  drag.click=false
  look(dx,dy,e.pointerType==='touch'?.006:.0041)
  drag.x=e.clientX;drag.y=e.clientY
 }
 el.addEventListener('wheel',e=>{e.preventDefault();if(!first)distance=limit(distance*Math.exp(e.deltaY*(e.deltaMode?.035:.0011)),1.32,8.6)},{passive:false})
 function joystick(e){
  if(e.pointerId!==thumb)return
  const b=stick.getBoundingClientRect(),x=e.clientX-b.x-b.width*.5,y=e.clientY-b.y-b.height*.5
  // Keep the original throw for full speed. Let the thumb fill the larger pad.
  const travel=b.width*.30,r=max(34,hypot(x,y))
  dx=x/r;dy=y/r;knob.style.transform='translate('+dx*travel+'px,'+dy*travel+'px)'
  // Hide the bearing at centre without adding a movement dead zone.
  const directed=x*x+y*y>9
  if(directed)bearing.style.transform='rotate('+Math.atan2(y,x)+'rad)'
  stick.classList.toggle('directed',directed)
 }
 stick.onpointerdown=e=>{
  if(thumb!==undefined||!capture(e))return
  close();thumb=e.pointerId
  stick.classList.toggle('engaged',true)
  joystick(e)
 }
 stick.onpointermove=joystick
 touchJump.onpointerdown=e=>{
  if(jumpTouch!==null||!capture(e))return
  jumpTouch=e.pointerId;touchJump.classList.toggle('down',true);jumpDown()
 }
 boost.onpointerdown=e=>{
  if(runTouch!==null||!capture(e))return
  runTouch=e.pointerId;boost.setAttribute('aria-pressed',true)
 }
 dashButton.onpointerdown=e=>{
  if(dashTouch!==null||!capture(e))return
  dashTouch=e.pointerId;dashButton.classList.toggle('down',true);burst()
 }
 const held=(...kk)=>Number(kk.some(k=>keys.has(k)))
 const near=(x,z)=>ground.floor(x,z,pos.y+ground.stepUp(pos))
 const up=new T.Vector3(0,0,1),axis=new T.Vector3(),receiver=new T.Vector3()
 function stamp(o,x,y,z,rot){
  o.position.set(x,y+.009,z)
  const dx=near(x+.097,z)-near(x-.097,z),dz=near(x,z+.097)-near(x,z-.097)
  if(hypot(dx,dz)<.166)axis.set(-dx,.194,-dz).normalize()
  else axis.set(0,1,0)
  o.quaternion.setFromUnitVectors(up,axis)
  o.rotateZ(-rot)
  // Test the actual receiver, including the slot under the shoes that
  // the stride planner spans. Feather one cell back from unsupported edges.
  const {position,color}=o.geometry.attributes
  const coverage=o.userData.coverage
  const stride=o.geometry.parameters.widthSegments+1
  for(let i=0;i<position.count;i++){
   receiver.fromBufferAttribute(position,i).applyQuaternion(o.quaternion)
   const expected=y+receiver.y
   const h=ground.shadowFloor(x+receiver.x,z+receiver.z,expected+.035,expected-.035)
   coverage[i]=limit(1-Math.abs(h-expected)*32)
  }
  // Interpolating a zero at the first unsupported vertex would still
  // darken half a cell of air. Inset the edge by one sample instead.
  let dirty=false
  for(let i=0;i<coverage.length;i++){
   const f=i>=stride&&i<coverage.length-stride&&i%stride&&i%stride!==stride-1
    ?min(coverage[i],coverage[i-1],coverage[i+1],coverage[i-stride],coverage[i+stride]):0
   if(color.getW(i)!==f){color.setW(i,f);dirty=true}
  }
  if(dirty)color.needsUpdate=true
 }
 let preload=0,impact=0,windup=0,launch=0,loadHit=0,sideHit=0,contactLock=0
 const palms=[Infinity,Infinity,Infinity],gravity=9.81,grade=new T.Vector2()
 // Forecast the ground under the arriving feet. On a free arc the terrain
 // under the player now can be a completely different level.
 const contactPoint=new T.Vector3(),contactGrade=new T.Vector2()
 function timeToGround(){
  if(on)return 0
  const target=flight?.target
  // Solve the intersection of the flight parabola with the tangent
  // plane at the forecast contact. A horizontal estimate alone tends
  // to alternate between points above and below a steep ramp.
  const time=(dy,v)=>max(0,(v+Math.sqrt(max(0,v*v+2*gravity*dy)))/gravity)
  const below=target?.y??ground.floor(pos.x,pos.z,pos.y+.035,-1,.112)
  let eta=time(pos.y-max(-1,below),vy)
  contactGrade.set(0,0)
  if(eta>.52&&vy>0)return eta
  const ceiling=pos.y+.035+max(vy,0)**2/(2*gravity)
  for(let i=0;i<3;i++){
   const x=pos.x+vx*eta,z=pos.z+vz*eta
   if(target&&hypot(x-target.x,z-target.z)<target.r){
    contactGrade.set(0,0)
    return time(pos.y-target.y,vy)
   }
   const y=ground.floor(x,z,ceiling,-1,.112)
   if(!Number.isFinite(y))break
   ground.incline(contactPoint.set(x,y,z),contactGrade)
   const slope=vx*contactGrade.x+vz*contactGrade.y
   const next=time(pos.y-y+slope*eta,vy-slope)
   if(Math.abs(next-eta)<.001)return next
   eta=next
  }
  return eta
 }
 let intentX=0,intentZ=0,flight=null,catchTime=0,viewLead=0
 // Solve the initial velocity from distance and rise. The guide and the
 // launch share the same reach test. No position correction after takeoff.
 function arc(fx,fz,power,ride){
  const target=ground.landingPad(pos,fx,fz)
  if(!target)return
  const dx=target.x-pos.x,dz=target.z-pos.z,dist=hypot(dx,dz)
  const rise=target.y-pos.y
  const frog=crew?.id===2
  const peak=frog?frogHeight(charge):max(.29+rise,.36+.14*limit(dist-1.3,0,2.15))+.055*power
  if(frog&&peak<rise+.05)return
  const up=Math.sqrt(2*gravity*peak)+ride
  const time=(up+Math.sqrt(max(0,up*up-2*gravity*rise)))/gravity
  const travel=min(dist-.155,time*(3.71+.41*power))
  if(travel<dist-target.r+.24)return
  // Preserve the signed miss across the approach. Close to the aiming
  // line the player owns most of it. Ease toward the usable rim on wide
  // approaches, leaving room for both shoes and the braking step.
  const ux=dx/dist,uz=dz/dist,miss=travel*(ux*fz-uz*fx)
  const room=Math.sqrt(max(0,(target.r-.24)**2-(dist-travel)**2)*travel/dist)
  const side=room*Math.tanh(.68*miss/max(.001,room))
  const along=Math.sqrt(travel*travel-side*side)
  const x=(ux*along-uz*side)/time,z=(uz*along+ux*side)/time
  return {target,x,z,vertical:up,time}
 }
 function pushOff(ride){
  const speed=hypot(vx,vz),moving=!!(intentX||intentZ)
  const solution=moving&&arc(intentX,intentZ,launch,ride)
  // Direct the running push forward. A stationary vertical jump still
  // uses the full two-foot extension.
  let x=vx,z=vz,vertical=3.39
  if(!solution&&(moving||speed>.85))vertical=Math.sqrt(2*gravity*(.34+.065*launch))
  if(solution){
   x=solution.x;z=solution.z;vertical=solution.vertical
  }else{
   // Tall loose blocks need a vertical vault against their near face.
   // The ball bed also costs energy as the feet break the surface.
   const vault=moving&&ground.play.cubes.some(b=>{
    const dx=b.x-pos.x,dz=b.z-pos.z
    return pos.y<.12&&hypot(dx,dz)<1.16&&dx*intentX+dz*intentZ>0&&Math.abs(dx*intentZ-dz*intentX)<.49
   })
   const pit=pos.y<-.22&&ground.pit.inside(pos.x,pos.z)
   const tangent=limit(grade.x*vx+grade.y*vz,-1.1,1.1)
   vertical=(pit?4.02:vault?4.54:vertical+.48*tangent)+ride
   if(crew?.id===2)vertical=Math.sqrt(2*gravity*frogHeight(charge))+ride
   if(moving){
    const pace=crew?.id===2?2.06+1.64*charge+.75*launch:crew?.id===1?3.14+1.47*launch:2.73+.88*launch
    const takeoff=vault?max(speed,1.34):max(speed,pace)
    const momentum=limit((speed-1.45)*.23,0,.58)
    x=intentX*takeoff*(1-momentum)+vx*momentum
    z=intentZ*takeoff*(1-momentum)+vz*momentum
   }
  }
  sound?.launch(charge)
  vx=x;vz=z;vy=vertical;charge=0
  flight={target:solution?.target,startY:pos.y,ax:intentX,az:intentZ,blocked:false}
  launch=max(launch,limit((hypot(x,z)-1.36)/3.06))
  catchTime=0;on=false;grace=0
 }
 let lateralRide=0
 function tick(h,tx,tz){
  const platform=ground.moving(pos.x,pos.z)
  mixer.update(h,pos)
  lateralRide=ground.rocker.step(h,pos,on,player.legs)
  const ride=on&&Math.abs(pos.y-platform)<.054?ground.moving(pos.x,pos.z)-platform:0
  pos.y+=ride
  if(on)ground.incline(pos,grade)
  const racer=crew?.id===1,frog=crew?.id===2
  recharge=max(0,recharge-h)
  if(on)airDash=false
  if(dash>0){
   tx=dashX*9.35;tz=dashZ*9.35
   dash=max(0,dash-h)
  }
  let input=hypot(tx,tz)
  if(on)grace=.105;else grace-=h
  if(grace>0&&jump>0&&!preload&&catchTime<.171){
   launch=limit((hypot(vx,vz)-1.04)/2.6)
   intentX=input>.08?tx/input:0;intentZ=input>.08?tz/input:0
   if(frog){charging=true;charge=0;sound?.coil()}
   else{
    windup=racer?.064-.029*launch:.116-.042*launch
    preload=on?windup:h
   }
   jump=0
  }
  if(charging){
   intentX=input>.08?tx/input:0;intentZ=input>.08?tz/input:0
   if(grace<=0)cancelJump()
   else if(keys.has('Space')||jumpTouch!==null){
    charge=min(1,charge+h/.60)
    // Plant both feet before the deep part of the crouch. Keep the
    // aim vector responsive even once the horizontal drive has stopped.
    const move=(1-limit(charge*3.7))**2
    tx*=move;tz*=move;input*=move
   }else{
    charging=false
    windup=.055+.016*charge
    preload=on?windup:h
   }
  }
  if(preload){
   if(input>.08){intentX=tx/input;intentZ=tz/input}
   if(frog){tx=tz=input=0}
   // Use the last planted foot if the rim arrives during compression.
   if(!on||(preload-=h)<=.000001){
    preload=0
    pushOff(limit(ride/h,-.32,.32))
   }
  }
  jump-=h
  catchTime=max(0,catchTime-h)
  // Shorten the approach stride as the lead leg unloads.
  const forecast=on&&!preload&&hypot(tx,tz)>2.2?.045:0
  const edge=on&&!preload&&ground.transition(pos.x+tx*forecast,pos.z+tz*forecast,cos(heading),sin(heading))
  // The forecast can already be on the next riser while the stance
  // foot still carries the previous one. Keep one pace across the flight.
  const stairs=racer&&(edge?.flight||edge?.treads)
  if(edge&&(stairs||edge.flight||(pos.y<=edge.high+.03&&pos.y>=edge.low-.03))){
   const along=tx*edge.nx+tz*edge.nz
   const sprint=limit((input-2.54)/3.66)
   const cap=stairs?stairs.run*(edge.flight?4.95+1.20*sprint:4.23+1.37*sprint):
    edge.flight?edge.flight.run*(Math.abs(along)>2?4.55:3.88):2.12-edge.rise*2.28
   const brake=(along-limit(along,-cap,cap))*min(1,edge.weight*3)
   tx-=brake*edge.nx;tz-=brake*edge.nz
  }
  if(on){
   const recover=limit(catchTime/.21)
   const load=1-.93*recover
   // The drive resists downhill acceleration but has a finite response.
   // Across the slope the planted foot supplies most of the lateral grip.
   const slope2=grade.lengthSq(),travel=input>.08?(grade.x*tx+grade.y*tz)/input:0
   const moving=input>.08&&!edge&&!recover
   const along=moving?travel:0
   const extra=input>.08?(vx*tx+vz*tz)/input-input:0
   const k=dash>0?62:racer&&!edge?(input?25:32):
    recover?22:!input?21:edge?22:extra<-.42?13:along<-.04||extra>.09?4.9:along>.04?7.1:13
   const traction=load/Math.sqrt(1+along*along)
   if(racer&&moving&&dash<=0&&slope2<.01&&hypot(vx,vz)>.43&&extra> -1.53*input){
    // Carve into a corner. Steering the velocity separately from its
    // magnitude preserves speed through a slalom. Reversals brake first.
    const bearing=Math.atan2(vz,vx),delta=turn(Math.atan2(tz,tx),bearing)
    const angle=bearing+limit(delta*(1-Math.exp(-h*31)),-17*h,17*h)
    const speed=approach(hypot(vx,vz),input*traction,k,h)
    vx=cos(angle)*speed;vz=sin(angle)*speed
   }else{
    vx=approach(vx,tx*traction,k,h);vz=approach(vz,tz*traction,k,h)
   }
   if(moving&&slope2>.001){
    const assist=.51+.49*limit((input-1.32)/2.5)
    const g=-gravity*(1-Math.exp(-k*h))/(k*(1+slope2))*limit(input/.88)*assist
    vx+=g*(.22*grade.x+.78*along*tx/input)
    vz+=g*(.22*grade.y+.78*along*tz/input)
   }
   // At rest the feet hold. Leaving the slope dissipates momentum over
   // several strides, while releasing the controls still engages braking.
  }else if(racer&&dash>0){
   vx=approach(vx,tx,62,h);vz=approach(vz,tz,62,h)
  }else if(racer&&flight&&!flight.target&&!flight.blocked){
   // Air steering follows the stick, with no extra vertical impulse.
   const speed=hypot(vx,vz),cap=max(6.2,input)
   const target=input>.08?max(input,min(speed,cap)):min(speed,cap)
   const rate=input>.08?8.2:5.2
   const scale=target/max(.001,input>.08?input:speed)
   vx=approach(vx,(input>.08?tx:vx)*scale,rate,h)
   vz=approach(vz,(input>.08?tz:vz)*scale,rate,h)
  }else if(flight){
   // Releasing a key preserves the ballistic arc. Only a change of
   // direction asks for a bounded correction. Reversing brakes hardest.
   if(input>.08&&flight.blocked){
    // Recover forward drive when pushing off a wall or the ball pit lip.
    vx=approach(vx,tx,4.2,h);vz=approach(vz,tz,4.2,h)
   }else if(input>.08){
    const dx=tx/input-flight.ax,dz=tz/input-flight.az
    const force=min(2.4,4.1/max(.01,hypot(dx,dz)))
    vx+=h*dx*force;vz+=h*dz*force
   }
  }else{
   // Walking off a ledge keeps the last supporting stride.
   vx=approach(vx,tx,input?2.8:.32,h);vz=approach(vz,tz,input?2.8:.32,h)
  }
  // The ball bed yields around the shins. Preserve an upward push-off
  // so a jump from the bottom clears the 616 mm wall.
  if(pos.y<.028&&ground.pit.inside(pos.x,pos.z)){
   const depth=limit((.028-pos.y)/.42)
   const drag=Math.exp(-h*depth*(on?13:vy>0?1.5:4))
   vx*=drag;vz*=drag
   // Loose balls give way at the rim. Quadratic resistance grows with
   // immersion, cushioning a fast drop without suspending the last step.
   if(vy<0)vy/=1-h*vy*2.55*depth*depth
  }
  if(pos.y<.81&&ground.foam.inside(pos.x,pos.z)){
   const depth=limit((.81-pos.y)/.61)
   const drag=Math.exp(-h*depth*(on?8.3:vy>0?.9:2.1))
   vx*=drag;vz*=drag
   if(vy<0)vy*=Math.exp(-h*depth*5.4)
  }
  ground.lookout.tick(h,pos)
  ground.play.tick(h,pos,vx,vz,on)
  pos.x+=vx*h;pos.z+=vz*h
  const wantedX=pos.x,wantedZ=pos.z
  const reaches=min(...palms)<.5
  ground.collide(pos,reaches?.299:.211)
  // Resolve the component aimed into the obstacle. Keep sliding along
  // it, and only load the suspension on a fresh impact, once per hit.
  const dx=pos.x-wantedX,dz=pos.z-wantedZ,d=hypot(dx,dz)
  loadHit=sideHit=0
  contactLock-=h
  if(d>1e-6){
   const nx=dx/d,nz=dz/d,closing=max(0,-vx*nx-vz*nz)
   if(closing>.14){
    if(dash>0&&closing>1.5)dash=0
    if(contactLock<=0){
     loadHit=limit((closing-.24)/3.32)
     sideHit=(nz*cos(heading)-nx*sin(heading))*loadHit
    }
    contactLock=.125
    if(ground.play.pushing<.015){
     vx+=nx*closing;vz+=nz*closing
     if(flight&&closing>.5){flight.blocked=true;flight.target=null}
    }
   }
  }
  for(const swing of mixer.swings){
   const hit=swing.resolve(pos,vx,vy,vz)
   if(!hit)continue
   vx+=hit.x;vz+=hit.z
   if(!on)vy+=hit.y
   if(hit.load>loadHit){
    loadHit=hit.load
    sideHit=(hit.nz*cos(heading)-hit.nx*sin(heading))*hit.load
   }
   contactLock=.125
   ground.collide(pos)
  }
  let y=ground.floor(pos.x,pos.z,pos.y+(on?ground.stepUp(pos)+.001:.035),-1,.112)
  const support=on&&ground.transition(pos.x,pos.z,cos(heading),sin(heading))
  const stepping=support&&support.weight>.04&&pos.y>=support.low-.025&&pos.y<=support.high+.035&&Math.abs(pos.y-support.height)<.19
  if(stepping){
   if(Number.isFinite(y))y+=(support.height-y)*support.weight
  }
  // Only stick to the floor across continuous grades, seams and
  // planned steps. Off a ledge, carry the stride forward under gravity.
  const follow=stepping ? .237 : .032
  if(on&&y>=pos.y-follow){pos.y=y;vy=0}
  else{
   if(on){
    // A moving foot releases at the lip. Keep its forward velocity and
    // finish the toe push, scaled to the pace and height of the drop.
    const release=limit((pos.y-y-.032)/.095)
    const intoBalls=ground.pit.inside(pos.x,pos.z)||ground.pit.inside(pos.x+vx*.065,pos.z+vz*.065)
    vy=intoBalls?0:limit(grade.x*vx+grade.y*vz,-1.1,.42)+release*min(.54,hypot(vx,vz)*.29)
   }
   pos.y+=(vy-.5*gravity*h)*h;vy-=gravity*h
   on=vy<=0&&pos.y<=y
   if(on){
    pos.y=y
    ground.incline(pos,grade)
    const normal=(vy-grade.x*vx-grade.y*vz)/Math.sqrt(1+grade.lengthSq())
    impact=max(impact,-normal)
    const impulse=min(0,normal)*.46/Math.sqrt(1+grade.lengthSq())
    vx+=impulse*grade.x;vz+=impulse*grade.y
    vy=0
    if(flight?.target&&hypot(pos.x-flight.target.x,pos.z-flight.target.z)<flight.target.r){
     catchTime=.25
     // Static friction and flex in the two feet absorb forward momentum.
     const speed=hypot(vx,vz),loss=min(1,.53*impact/max(.01,speed))
     vx*=1-loss;vz*=1-loss
    }
    flight=null
   }
  }
  if(pos.y<-1.16){spawn(station);say('Back at '+starts[station][0])}
 }
 let notice=''
 let lastSpeed=''
 function step(dt){
  // Hold E to orbit as usual. A quick tap at a charger switches pilots.
  if(tap)tap.age+=dt
  const releaseYaw=returnYaw*(1-Math.exp(-dt*16))
  returnYaw-=releaseYaw
  const orbitInput=dt*2.23*(held('KeyE')-held('KeyQ'))
  panX+=orbitInput; yaw+=orbitInput-releaseYaw
  const x=held('KeyW','ArrowUp')-held('KeyS','ArrowDown')-dy
  const z=held('KeyD','ArrowRight')-held('KeyA','ArrowLeft')+dx
  const racer=crew?.id===1
  const running=runTouch!==null||held('ShiftLeft','ShiftRight')
  const sprint=racer?6.2:crew?.id===2?3.82:pipSprint
  const k=(running?sprint:racer?2.54:1.32)/max(1,hypot(x,z))
  const tx=k*(cos(yaw)*x-sin(yaw)*z),tz=k*(sin(yaw)*x+cos(yaw)*z)
  const n=Math.max(1,Math.ceil(dt*120-1e-7)),h=dt/n
  const feel=ground.play
  let landing=0
  const height=(x,z)=>ground.floor(x,z,pos.y+max(.258,ground.stepUp(pos)+.001))
  for(let i=0;i<n;i++){
   const diff=first?turn(yaw,heading):dash>0?turn(Math.atan2(dashZ,dashX),heading):
    flight?.target?turn(Math.atan2(vz,vx),heading):hypot(x,z)>.04?turn(Math.atan2(tz,tx),heading):0
   heading+=racer?limit(diff*(1-Math.exp(-h*30)),-20*h,20*h):diff*(1-Math.exp(-h*15.5))
   player.root.rotation.y=-heading
   const ox=pos.x,oz=pos.z
   tick(h,tx,tz)
   const ux=(pos.x-ox)/h,uz=(pos.z-oz-lateralRide)/h
   const speed=min(racer?9.35:4.45,hypot(ux,uz))
   pace=approach(pace,speed,22,h)
   const forward=tx*cos(heading)+tz*sin(heading)
   if(forward>.04||hypot(vx,vz)>.22||contactLock>0)ground.reach(pos,heading,palms)
   else palms.fill(Infinity)
   const distance=min(...palms)
   // Anticipate a rigid wall with each palm. A high-speed approach needs
   // more lead time. Foam yields under the hands instead of stopping Pip.
   const edge=on&&ground.transition(pos.x,pos.z,cos(heading),sin(heading))
   // Use actual pace on stairs. A higher requested speed would make
   // the hands brace against the next few treads on every rise.
   const approachSpeed=racer&&(edge?.flight||edge?.treads)?min(forward,pace):forward
   const ready=forward>.05?limit((.68+.158*approachSpeed-distance)/(.218+.10*approachSpeed)):0
   const brace=!feel.wall.broken&&Math.abs(pos.z)<1.08&&pos.y<1.28&&vx*pos.x<0?limit((1.17-Math.abs(pos.x))/.73):0
   landing=timeToGround()
   const gradeForward=on?grade.x*cos(heading)+grade.y*sin(heading):0
   player.pose(h,pace,vy,on,limit(-diff,-1,1),height,{
    preload:charging?.44*charge:preload>0?1-(1-.44*charge)*preload/windup:0,
    charge:charge*(preload?preload/windup:1),burst:dash,impact,brace,hit:feel.wall.hit,push:feel.pushing,
    rocker:on&&ground.rocker.supports(pos)?ground.rocker:null,
    palms,ready,loadHit,sideHit,landing,contactGrade,launch,gradeForward,plane:on?grade:null,walkOff:!on&&!flight,ramp:on&&ground.rampProfile(pos),foot:ground.cones.tracking?ground.cones.lift:feel.wall.foot,vx:ux,vz:uz,edge,step:ground.stepUp(pos)===.226
   })
   ground.pit.step(h,player)
   ground.foam.step(h,player)
   ground.cones.step(h,player)
   const drag=feel.wall.step(h,player,speed)
   vx*=1-drag;vz*=1-drag
   sound?.tick(on,pace,impact,loadHit,sideHit,edge,charging)
   impact=0
  }
  sound?.frame(pace,vy,on)
  if(mark){
   const fx=preload?intentX:tx,fz=preload?intentZ:tz,length=hypot(fx,fz)
   // Keep the same marker when the aim changes on one pad. Once aloft
   // show the ballistic footprint, including any deliberate air steering.
   const plan=!flight&&on&&catchTime<.19&&length>.08&&arc(fx/length,fz/length,charging||preload?launch:limit((pace-1.04)/2.6),0)
   const target=flight?.target||plan?.target
   const x=pos.x+(plan?plan.x*plan.time:vx*landing),z=pos.z+(plan?plan.z*plan.time:vz*landing)
   const valid=target&&hypot(x-target.x,z-target.z)<target.r
   mark(valid?target:null,!!flight,dt,landing,x,z)
  }
  ground.pit.render()
  ground.foam.render()
  ground.cones.render()
  feel.wall.render()
  const shadowWeight=player.transfer?.step(dt)??1
  const floor=near(pos.x,pos.z)
  shade.visible=Number.isFinite(floor)&&!first
  if(shade.visible){stamp(shade,pos.x,floor,pos.z,heading);shade.material.opacity=.47*shadowWeight/(1+max(0,pos.y-floor)*3)}
  feet.forEach((obj,i)=>{
   const leg=crew?.active?.legs[i],u=leg?.target||player.legs[i].position
   // Pip's tread spans -104 to +178 mm around the ankle. Centre the
   // mobile contact patch on the sole, including on ramps and ledges.
   const along=u.x+(mobile&&!leg ? .037 : 0)
   const fx=pos.x+cos(heading)*along-sin(heading)*u.z,fz=pos.z+sin(heading)*along+cos(heading)*u.z,fy=near(fx,fz)
   obj.visible=Number.isFinite(fy)&&!first
   if(obj.visible){stamp(obj,fx,fy,fz,heading);obj.material.opacity=.76*shadowWeight*limit(1-4.1*(pos.y+u.y-(leg?.clearance??.104)-fy))}
  })
  // Keep the receiving surface in frame through the apex.
  const bob=!first&&flight?max(0,pos.y-max(flight.startY,flight.target?.y??flight.startY)):0
  aimY=approach(aimY,pos.y-bob*(crew?.id===2?.32:.61),on?18:12,dt)
  viewLead=approach(viewLead,flight?.target?.42:on?.19*limit(pace):0,8,dt)
  // A small, damped lag on acceleration gives the follow camera weight.
  // Ease between chassis heights while keeping the view direction.
  chaseX=approach(chaseX,on?vx:0,6.5,dt);chaseZ=approach(chaseZ,on?vz:0,6.5,dt)
  zoom=approach(zoom,first?0:limit((pace-1.45)/2.35),4.2,dt)
  boostView=approach(boostView,racer&&dash>0&&!first?1:0,dash>0?16:8,dt)
  const targetHeight=first?(racer?.91:crew?.id===2?1.24:1.095):(racer?.75:crew?.id===2?.99:.922)
  eyeHeight=approach(eyeHeight??targetHeight,targetHeight,9,dt)
  eye.set(pos.x,aimY+eyeHeight+player.dip()*(first?.32:.19)-(crew?.id===2?charge*(first?.12:.046):0),pos.z)
  if(first){
   aim(yaw,pitch)
   camera.position.copy(eye);camera.lookAt(eye.addScaledVector(arm,-1))
  }else{
   const follow=distance*(1+.071*zoom+.052*boostView)
   const lateral=limit(-sin(yaw)*chaseX+cos(yaw)*chaseZ,-3.82,3.82)
   // Cover the corners of the near plane even on ultrawide screens.
   const projection=camera.projectionMatrix.elements
   lensRadius=max(.12,camera.near*hypot(1,1/projection[0],1/projection[5])+.015)
   // Prevent the look-ahead offset itself crossing a nearby wall.
   leadVector.set(cos(yaw)*viewLead-sin(yaw)*lateral*.033,0,sin(yaw)*viewLead+cos(yaw)*lateral*.033)
   const offset=leadVector.length()
   if(offset>.001){
    leadVector.multiplyScalar(1/offset)
    eye.addScaledVector(leadVector,ground.cameraDistance(eye,leadVector,offset,lensRadius))
   }
   // Anticipate turns, always respecting the current arm's hard stop.
   const lead=limit(turn(yaw,lastYaw)*.122/dt,-.30,.30)
   lastYaw=yaw
   const preview=Math.abs(lead)>.008
   let target=railPitch(yaw,follow)
   if(preview)target=max(target,railPitch(yaw+lead,follow))
   // Ease only the automatic lift over low obstructions. A one-frame
   // hit on a thin post used to rotate the camera by 0.4 radians.
   let safe=sight(yaw,target,follow)
   if(safe<min(2.55,follow*.85)&&target>-.12&&target<.88){
    const high=min(.93,target+.40)
    const above=sight(yaw,high,follow)
    if(above>safe+min(.35,follow*.13)){target=high;safe=above}
   }
   const lift=target-pitch
   if(autoLift===null)autoLift=lift
   else autoLift+=limit(approach(autoLift,lift,lift>autoLift?14:10,dt)-autoLift,-2.6*dt,2.6*dt)
   if(Math.abs(autoLift-lift)<.0001)autoLift=lift
   autoLift=min(autoLift,1.3-pitch)
   const raised=pitch+autoLift
   // A slightly wider predictive sweep catches narrow posts before the
   // current arm reaches them. It can shorten the spring, never steer it.
   let ahead=follow
   if(preview){
    aim(yaw+lead,raised)
    ahead=ground.cameraDistance(eye,arm,follow,lensRadius+.04*limit((follow-1.6)/1.6))
   }
   aim(yaw,raised)
   if(raised!==target)safe=ground.cameraDistance(eye,arm,follow,lensRadius)
   const goal=min(safe,ahead)
   extend(goal,safe,dt)
   camera.position.copy(eye).addScaledVector(arm,orbit);camera.lookAt(eye.addScaledVector(arm,-1))
  }
  // In tight rooms keep the robot visible until the view would enter
  // its shell. Use a wider threshold on return to avoid flicker.
  player.root.visible=!first&&orbit>(player.root.visible?.67:.76)
  // Only intentional camera rotation contributes. Discard the exposure
  // every frame so a stopped camera never drags out the previous image.
  player.turnBlur?.(panX*cos(pitch),panY,dt)
  panX=panY=0
  const here=pos.y>2.24&&pos.z< -5.50&&pos.x> -2.66&&pos.x<5.8?'Control room':pos.x<-22.9&&pos.y>3.7?'Summit top':pos.x>24.28&&pos.z>6.32?'Rocker bridge':pos.x>24.35&&pos.y>3.2&&pos.z>-2.52&&pos.z<.4?'High crossing':place(pos.x,pos.z)
  if(here!==prevZone){
   $('zone').textContent=here
   $('zoneIcon').setAttribute('href','#site-'+here.toLowerCase().replaceAll(' ','-'))
   prevZone=here
  }
  let next=''
  if(here==='Button court'){
   const n=feel.count
   if(feel.complete)next='Motion Lab activated'
   else if(feel.pressed)next='Cover all three panels first  ·  '+n+'/3'
   else if(n===3)next='3/3  ·  Step on the red button'
   else next=n?n+'/3 panels lit':'Push a box onto each lit panel'
  }
  if(on&&pos.x>22.79&&pos.x<24.12&&Math.abs(pos.z+3.417)<.51&&pos.y<.06)next='Jump over the orange pad'
  if(on&&pos.y<.24&&ground.foam.inside(pos.x,pos.z))next='Jump back over the orange pad to exit'
  if(on&&pos.y<-.45&&ground.pit.inside(pos.x,pos.z))next='Jump near the rim to climb out'
  if(pos.x>=-22.18&&pos.x<-21.81&&pos.z<-4.69&&pos.z>-7.34&&pos.y>4.01)
   next=ground.docked?'Step onto the lift':'Waiting for the lift'
  if(pos.x>-21.81&&pos.x<-18.92&&pos.z<-3.55&&pos.z>-7.8){
   if(pos.y<.29&&pos.z>=-4.31)next=ground.liftHeight()>.25?'Waiting for the lift':'Step aboard'
   if(pos.y>3.88&&pos.z<-4.31)next=ground.docked?'Walk across to the orange deck':'Waiting for the lift'
  }
  if(next!==notice){if(next)say(next);notice=next}
  quiet=max(0,quiet-dt);prompt();abilityHints()
  const v=pace.toFixed(1)+' m/s'
  if(v!==lastSpeed){$('speed').textContent=v;lastSpeed=v}
  renderMap(pos,yaw)
 }
 return {spawn,step}
}
if(typeof window!=='undefined')start().catch(fail)
