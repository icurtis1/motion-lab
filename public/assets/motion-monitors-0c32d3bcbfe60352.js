import * as T from 'three/webgpu'

// One muted, tiled recording for all twelve surfaces. The original GLB
// captures and printed legends remain in place even without video support.
export function controlRoom(scene,camera){
 const source=document.getElementById('lookout')
 if(!source||matchMedia('(prefers-reduced-motion: reduce)').matches){source?.remove();return ()=>{}}
 const vertices=[],uv=[],indices=[],boxes=[]
 function surface(i,x,y,z,w,h,desk){
  const first=vertices.length/3
  for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
   vertices.push(x+(desk?-1:1)*(a-.5)*w,y+(b-.5)*h,z)
   // Half-texel guards prevent adjacent views bleeding into the edge.
   uv.push(((i%2)*640+.5+639*a)/1280,1-((i>>1)*282+.5+281*(1-b))/1128)
  }
  indices.push(first,first+1,first+2,first,first+2,first+3)
  boxes.push({desk,z,box:new T.Box3(new T.Vector3(x-w/2,y-h/2,z-.01),new T.Vector3(x+w/2,y+h/2,z+.01))})
 }
 for(let i=0;i<8;i++){
  if(i<4)surface(i,-1.356+1.924*i,3.4594,-6.0137,.769,.3385,true)
  surface(i,-1.14+1.68*(i%4),4.0479-.842*(i>>2),-8.241,1.596,.699,false)
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geometry.setIndex(indices)
 geometry.computeVertexNormals() // WebGPU also writes normals for the room's ambient occlusion.
 const frustum=new T.Frustum(),projection=new T.Matrix4()
 let video,display,wanted=false,failed=false
 function create(){
  video=document.createElement('video')
  video.muted=true;video.loop=true;video.playsInline=true
  video.src=source.dataset.video
  source.remove()
  const map=new T.VideoTexture(video)
  map.colorSpace=T.SRGBColorSpace
  const material=new T.MeshBasicMaterial({map,toneMapped:false})
  material.color.setScalar(4.56)
  display=new T.Mesh(geometry,material)
  display.name='Observation • recorded cameras'
  display.visible=false;scene.add(display)
  video.addEventListener('error',()=>{failed=true;display.visible=false})
 }
 function stop(){
  wanted=false
  if(video){video.pause();display.visible=false}
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
 addEventListener('pagehide',stop)
 return ()=>{
  if(failed)return
  const p=camera.position
  let visible=false
  if(p.z< -5.48&&p.z> -8.47&&p.y>2.35&&p.y<4.82&&p.x> -2.76&&p.x<6.16){
   camera.updateMatrixWorld()
   frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem)
   for(const {desk,z,box} of boxes){
    if((desk?p.z<z:p.z>z)&&frustum.intersectsBox(box)){visible=true;break}
   }
  }
  if(!visible){if(wanted)stop();return}
  if(!wanted){
   wanted=true
   if(!video)create()
   video.play().catch(e=>{if(e.name!=='AbortError'){failed=true;stop()}})
  }
  display.visible=video.readyState>=2
 }
}
