// Static vector drawing. Reproject the markers only while the map is open.
export function mapView(){
 const $=id=>document.getElementById(id)
 const panel=$('radar'),button=$('map'),chart=$('chart'),menu=$('menu'),preview=$('destination')
 const data=$('floorplan'),view=JSON.parse(data.textContent).cutaway
 data.remove()
 const stacked=matchMedia('(max-width: 790px), (pointer:coarse)')
 const [[u,v],[xx,xy],[yx,yy],[zx,zy]]=view.basis
 const image=$('cutaway').querySelector('img'),marker=$('cutaway').querySelector('.arrow')
 image.src='data:image/svg+xml;base64,'+view.image
 function locate(node,x,y,z){
  node.style.left=(u+x*xx+y*yx+z*zx)*100+'%'
  node.style.top=(v+x*xy+y*yy+z*zy)*100+'%'
 }
 let pos,yaw,lastX,lastY,lastZ,lastYaw
 function track(){
  if(!pos)return
  if(pos.x!==lastX||pos.y!==lastY||pos.z!==lastZ){
   locate(marker,pos.x,pos.y,pos.z)
   lastX=pos.x;lastY=pos.y;lastZ=pos.z
  }
  if(yaw===lastYaw)return
  const x=Math.cos(yaw),z=Math.sin(yaw)
  const angle=Math.atan2((xy*x+zy*z)*view.size[1],(xx*x+zx*z)*view.size[0])
  marker.style.setProperty('--bearing',angle+'rad')
  lastYaw=yaw
 }
 function update(p,a){pos=p;yaw=a;if(!chart.inert)track()}
 let timer,over=false,pinned=false
 function refresh(){
  const list=!menu.hidden
  const open=list?!stacked.matches:over||pinned
  // Let CSS finish the fold or reverse it in place. Disable input immediately.
  if(open&&chart.inert)update.onOpen?.()
  chart.inert=!open
  panel.classList.toggle('large',open)
  panel.classList.toggle('choosing',list)
  button.setAttribute('aria-expanded',open)
  button.setAttribute('aria-pressed',pinned)
  button.setAttribute('aria-label',pinned?'Close facility map':open?'Keep facility map open':'Open facility map')
  if(!list)preview.hidden=true
  if(open)track()
 }
 function clear(){
  clearTimeout(timer)
  over=pinned=false
 }
 function fold(){
  clear()
  if(!menu.hidden)$('loc').click()
  refresh()
  $('visual').focus({preventScroll:true})
 }
 panel.onpointerenter=e=>{
  if(e.pointerType==='touch'||e.buttons||!$('guide').hidden)return
  clearTimeout(timer)
  if(over)return
  if(chart.inert&&chart.getAnimations().length){over=true;refresh();return}
  timer=setTimeout(()=>{over=true;refresh()},80)
 }
 panel.onpointerleave=()=>{
  clearTimeout(timer)
  // Give the pointer a short grace period to cross diagonally into the drawing.
  timer=setTimeout(()=>{
   over=false
   if(!chart.contains(document.activeElement))refresh()
  },95)
 }
 panel.onfocusout=e=>{
  if(!panel.contains(e.relatedTarget)&&!pinned)refresh()
 }
 button.onclick=()=>{
  if(pinned||!menu.hidden){fold();return}
  if(!$('guide').hidden)$('help').click()
  pinned=true;refresh()
 }
 $('pick').onclick=()=>$('loc').click()
 $('fold').onclick=fold
 stacked.addEventListener('change',refresh)
 update.close=()=>{clear();refresh()}
 update.menu=refresh
 update.preview=start=>{
  preview.hidden=!start
  if(!start)return
  const [name,,x,z,,,,level]=start
  const y=level??({'Summit top':4.2,'High crossing':3.43,'Rocker bridge':1.13}[name]??0)
  locate(preview,x,y,z)
  preview.firstElementChild.textContent=name
 }
 refresh()
 return update
}
