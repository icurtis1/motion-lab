import {bytes,mobile} from 'motion-profile'

const {min,max,abs,hypot,random}=Math
const clamp=x=>min(1,max(0,x))
const vary=()=>.95+.1*random()

// Treat the observation fascia as one wide source. Use the robot's
// floor position so camera zoom, jumps and stairs don't pump the music.
function observationLevel({x,z}){
 const dx=max(0,abs(x-1.53)-4.1)
 const distance=hypot(dx,z+5.31)
 // Full level for the first 3.4 m, then a smooth roll-off to -40 dB
 // by 31 m. Both ends of the curve meet their plateaus with zero slope.
 const t=clamp((distance-3.4)/(31-3.4))
 const remaining=1-t*t*(3-2*t)
 return .01+.99*remaining*remaining
}

// Game events drive the effects. The soundtrack loops independently on the audio clock.
export function gameEffects(player,ground){
 const button=document.getElementById('effects'),asset=document.getElementById('foley')
 const Audio=window.AudioContext||window.webkitAudioContext
 const Decoder=window.OfflineAudioContext||window.webkitOfflineAudioContext
 if(!asset||!Audio||!Decoder)return
 let enabled=true,paused=false,ctx,bus,buffer,first=true
 const key='motionlab.effects'
 try{enabled=localStorage.getItem(key)!=='off'}catch{}
 // Music has its own level and playhead. Movement resets and voice
 // limits only apply to the effects bank. Both paths share the limiter.
 let score=document.getElementById('soundtrack'),track,playing,offset=0,limit
 const musicButton=document.getElementById('music'),musicKey='motionlab.music'
 let musicOn=!!score
 try{musicOn=musicOn&&localStorage.getItem(musicKey)!=='off'}catch{}
 async function decodeMusic(){
  // Decode only on first use. Keep the mobile loop in stereo at half
  // the sample rate to halve the memory used by the decoded track.
  const asset=score
  score=null
  asset.remove()
  try{
   const decoder=new Decoder(2,1,mobile?24000:48000)
   const data=bytes(asset.ready?await asset.ready:asset.textContent)
   asset.textContent=''
   track=await decoder.decodeAudioData(data.buffer)
   startMusic()
  }catch{
   musicOn=false;musicButton.hidden=true
  }
 }
 function startMusic(){
  if(!musicOn||playing||paused||document.hidden||ctx?.state!=='running')return
  if(!track){
   if(score)decodeMusic()
   return
  }
  // Stride is exactly 5,376,000 stereo frames. Most decoders honour
  // the MP3 gapless tag. Exclude retained encoder padding on others.
  const duration=5376000/48000
  const skip=track.duration-duration>1050/48000?1105/48000:0
  const node=ctx.createBufferSource(),gain=ctx.createGain(),now=ctx.currentTime
  node.buffer=track
  node.loop=true;node.loopStart=skip;node.loopEnd=min(track.duration,skip+duration)
  gain.gain.setValueAtTime(0,now)
  gain.gain.linearRampToValueAtTime(.32,now+(offset ? .18 : .55))
  // Keep distance separate from the fade-in and the mute envelope.
  const zone=ctx.createGain(),level=observationLevel(pos)
  zone.gain.value=level
  node.connect(zone).connect(gain).connect(limit)
  node.onended=()=>{node.disconnect();zone.disconnect();gain.disconnect()}
  node.start(now,skip+offset)
  playing={node,gain,zone,level,next:now,origin:now-offset}
 }
 function followMusic(){
  if(!playing||paused||ctx.currentTime<playing.next)return
  const now=ctx.currentTime
  playing.next=now+.04
  const level=observationLevel(pos)
  if(abs(level-playing.level)<.0002)return
  // The audio clock smooths movement and direct jumps from Locations.
  playing.zone.gain.setTargetAtTime(level,now,.22)
  playing.level=level
 }
 function toggleMusic(){
  if(musicButton.hidden)return
  musicOn=!musicOn
  musicButton.setAttribute('aria-checked',String(musicOn))
  try{localStorage.setItem(musicKey,musicOn?'on':'off')}catch{}
  if(musicOn)unlock()
  else if(playing){
   const {node,gain,origin}=playing,now=ctx.currentTime
   offset=(now-origin)%(node.loopEnd-node.loopStart)
   if(gain.gain.cancelAndHoldAtTime)gain.gain.cancelAndHoldAtTime(now)
   else gain.gain.cancelScheduledValues(now)
   gain.gain.setTargetAtTime(0,now,.012)
   node.stop(now+.075)
   playing=null
  }
 }
 musicButton.hidden=!score
 musicButton.setAttribute('aria-checked',String(musicOn))
 musicButton.onclick=toggleMusic
 const bank=JSON.parse(asset.textContent)
 asset.remove()
 const {ranges,channels,rate}=bank
 const {play:props,pit}=ground,pos=player.root.position
 const voices=new Set(),beds=new Map(),gates=new Map()
 const cap=channels===1?9:14
 let delay=0
 function available(){return enabled&&!paused&&ctx?.state==='running'&&buffer&&!document.hidden}
 function unlock(e){
  if((!enabled&&!musicOn)||paused||document.hidden||e?.target?.closest?.('#effects,#music'))return
  if(e?.type==='keydown'&&(e.repeat||e.metaKey||e.ctrlKey||e.altKey||e.code==='KeyV'||e.code==='KeyB'))return
  if(e&&!document.getElementById('load').hidden&&!e.target?.closest?.('#enterLab'))return
  if(enabled&&bank.data)decode()
  if(!ctx){
   try{
    ctx=new Audio({latencyHint:'interactive'})
    // Leave headroom when a landing, wall impact and motor overlap.
    bus=ctx.createGain();bus.gain.value=1.32
    limit=ctx.createDynamicsCompressor()
    limit.threshold.value=-4;limit.knee.value=4;limit.ratio.value=16
    limit.attack.value=.002;limit.release.value=.09
    bus.connect(limit).connect(ctx.destination)
    ctx.onstatechange=startAudio
   }catch{button.hidden=musicButton.hidden=true;enabled=musicOn=false;return}
  }
  if(ctx.state!=='running')ctx.resume().catch(()=>{})
  startAudio()
 }
 function startAudio(){startRoom();startMusic()}
 function startRoom(){
  if(!available()||beds.has('room'))return
  bed('room',.82,1,.39)
  if(first&&player.crew.id===0)play('hello',.69)
  first=false
 }
 // Decode once at the asset's own rate. The output device may run at 48
 // or 96 kHz. Neither rate should force the entire mobile bank to expand.
 async function decode(){
  try{
   const decoder=new Decoder(channels,1,rate)
   const data=bytes(bank.data)
   bank.data=null
   buffer=await decoder.decodeAudioData(data.buffer)
   // Some MP3 implementations retain the leading encoder samples.
   if(buffer.duration-bank.seconds>1050/rate)delay=1105/rate
   startRoom()
  }catch{
   // Unavailable audio must never prevent the hall from starting.
   silence();enabled=false;button.hidden=true
  }
 }
 function fade(v,span=.035){
  if(!v||v.ending)return
  v.ending=true
  const now=ctx.currentTime
  v.gain.gain.setTargetAtTime(0,now,span/4)
  v.node.stop(now+span)
 }
 function voice(name,gain,pitch,pan,loop){
  const [offset,duration]=ranges[name],t=ctx.currentTime
  const node=ctx.createBufferSource(),level=ctx.createGain()
  node.buffer=buffer;node.playbackRate.value=pitch
  level.gain.value=gain
  node.connect(level)
  if(pan&&ctx.createStereoPanner){
   const stereo=ctx.createStereoPanner()
   stereo.pan.value=pan
   level.connect(stereo).connect(bus)
  }else level.connect(bus)
  const v={node,gain:level,name}
  if(loop){
   node.loop=true;node.loopStart=offset+delay;node.loopEnd=offset+delay+duration
   node.start(t,node.loopStart)
  }else{
   voices.add(v)
   node.start(t,offset+delay,duration)
  }
  node.onended=()=>{voices.delete(v);node.disconnect();level.disconnect()}
  return v
 }
 function play(name,gain=1,pitch=1,pan=0,group=name,gap=.1){
  if(!available())return
  const t=ctx.currentTime
  if(t<(gates.get(group)??0))return
  if(voices.size>=cap){
   if(gain<.63)return
   const oldest=voices.values().next().value
   fade(oldest);voices.delete(oldest)
  }
  gates.set(group,t+gap)
  return voice(name,gain,pitch,pan,false)
 }
 function bed(name,volume,pitch,ramp=.08){
  let v=beds.get(name)
  if(volume<.015){
   if(v){fade(v,.14);beds.delete(name)}
   return
  }
  if(!v){v=voice(name,0,pitch,0,true);beds.set(name,v)}
  const now=ctx.currentTime
  if(v.volume===undefined||abs(v.volume-volume)>.018){
   v.gain.gain.setTargetAtTime(volume,now,ramp);v.volume=volume
  }
  if(v.pitch===undefined||abs(v.pitch-pitch)>.02){
   v.node.playbackRate.setTargetAtTime(pitch,now,.08);v.pitch=pitch
  }
 }
 let broken=false,covered=0,pressed=false,complete=false,inPit=false
 let planted=0,previous=-1,charge,stepIndex=-1,ballIndex=-1
 function reset(){
  for(const v of voices)fade(v)
  for(const [k,v] of beds)if(k!=='room'){fade(v);beds.delete(k)}
  gates.clear()
  broken=pressed=complete=inPit=false;covered=planted=0;previous=-1;charge=null
 }
 function silence(){
  reset()
  fade(beds.get('room'));beds.clear()
  // Paused worlds may have no simulation tick between blur and focus.
  broken=props.wall.broken;pressed=props.pressed;covered=props.count;complete=props.complete
  inPit=pos.y<.018&&pit.inside(pos.x,pos.z)
 }
 function pause(){
  paused=true;silence()
  if(ctx)ctx.suspend().catch(()=>{})
 }
 function resume(){
  paused=false
  if(ctx)unlock()
 }
 function show(){button.setAttribute('aria-checked',String(enabled))}
 function toggle(){
  if(button.hidden)return
  enabled=!enabled;show()
  try{localStorage.setItem(key,enabled?'on':'off')}catch{}
  if(enabled)unlock()
  else silence()
 }
 button.hidden=false;show();button.onclick=toggle
 if(enabled)decode()
 for(const event of ['keydown','pointerdown','touchend'])addEventListener(event,unlock,{capture:true,passive:true})
 addEventListener('keydown',e=>{
  if(e.repeat||e.metaKey||e.ctrlKey||e.altKey||!document.getElementById('load').hidden)return
  if(e.code==='KeyV')toggle()
  if(e.code==='KeyB')toggleMusic()
 })
 addEventListener('blur',pause);addEventListener('pagehide',pause)
 addEventListener('focus',resume);addEventListener('pageshow',resume)
 document.addEventListener('visibilitychange',()=>document.hidden?pause():resume())

 function change(id){
  cancel()
  if(available()&&ctx.currentTime<(gates.get('switch')??0))return
  for(const v of voices)if(v.name==='switch'||v.name==='hello')fade(v)
  play('switch',1,id===2?1.09:id===1?.97:1,0,'switch',.06)
  if(!id)play('hello',.41,1.06,0,'reply',.7)
  planted=0
 }
 function coil(){charge=play('charge'+Math.floor(random()*3),.92,vary()*.86)}
 function cancel(){fade(charge,.045);charge=null}
 function launch(power){
  cancel()
  if(player.crew.id===2)play('spring',.64+.4*power,1.12-.22*power)
  else play('lift',.83,player.crew.id===1?.90:vary())
 }
 function dash(){play('dash',.98,vary(),0,'dash',.5)}
 // Sample the same support flags as the leg solvers, including skipped
 // frames, stair contacts and the two guest robots' distinct strides.
 function tick(on,speed,impact,hit,side,edge,charging){
  const id=player.crew.id,legs=player.crew.active?.legs??player.legs
  const down=on?(legs[0].soleDown?1:0)|(legs[1].soleDown?2:0):0
  const strike=down&~planted
  planted=down
  const entry=pos.y<.018&&pit.inside(pos.x,pos.z)
  if(!available()){
   broken=props.wall.broken;inPit=entry;pressed=props.pressed;covered=props.count;complete=props.complete
   return
  }
  if(props.wall.broken&&!broken){
   broken=true;play('crash',.55+.47*props.wall.hit,vary(),0,'crash',1.4)
  }else if(!entry&&impact<=1&&hit>.22&&ctx.currentTime>=(gates.get('land')??0)){
   play('land',.18+.48*hit,.82*vary(),side*.25,'bump',.32)
  }
  if(entry&&!inPit)play('pit',.91,vary(),0,'pit',1.25)
  inPit=entry
  if(props.count>covered)play('lock',.98,.95+.06*props.count,0,'lock',.17)
  if(props.pressed&&!pressed)play('button',props.complete?.92:.63,props.complete?1:.84,0,'button',.33)
  if(props.complete&&!complete)play('complete',1,1,0,'win',1)
  pressed=props.pressed;covered=props.count;complete=props.complete
  if(impact>1){
   const load=clamp((impact-.85)/3.8)
   play('land',(.29+.74*load)*(entry?.45:1),vary()*(id===1?.88:1),0,'land',.135)
   gates.set('foot',ctx.currentTime+.125)
   if(id===2&&!entry)play('settle',.54+.45*load,vary())
   if(abs(ground.moving(pos.x,pos.z)-pos.y)<.065)play('piston',.94,vary(),0,'piston',.55)
  }else if(strike&&speed>.24&&!charging&&!entry){
   const side=(strike&1)?-.12:.12
   const choice=(stepIndex+1+Math.floor(random()*5))%6
   const strength=(id===2?.70:.89)*(.56+.49*clamp(speed/3.4))*(.91+random()*.17)
   const foot=play((id===1?'racer':'soft')+choice,strength,vary()*(id===2?1.18:1),side,'foot',.094)
   if(foot)stepIndex=choice
   if(foot&&(edge?.treads||edge?.flight))play('tread',.83,vary(),side,'tread',.115)
  }
 }
 function frame(speed,vy,on){
  followMusic()
  if(!available())return
  const move=clamp(speed/5)
  bed('air',clamp((speed-1.8)*.30+abs(vy)*.16)*.84,.8+.43*move)
  bed('motor',player.crew.id===1?clamp((speed-.6)*.32)*(on?.87:.53):0,.73+.51*move)
  let sliding=0
  for(const b of props.cubes)sliding=max(sliding,abs(b.vx)+abs(b.vz))
  bed('slide',clamp(sliding*1.5)*.85,.79+.32*clamp(sliding))
  if(pit.steps!==previous&&inPit&&!pit.sleeping&&pit.agitation>.16&&ctx.currentTime>=(gates.get('ball')??0)){
   const energy=clamp(pit.agitation)
   const choice=(ballIndex+1+Math.floor(random()*4))%5
   if(play('ball'+choice,.28+.55*energy,.78+random()*.48,(random()-.5)*.95,'ball',.25-.13*energy))ballIndex=choice
  }
  previous=pit.steps
 }
 return {change,launch,dash,coil,cancel,reset,tick,frame}
}
