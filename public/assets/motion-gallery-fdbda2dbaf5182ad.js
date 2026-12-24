import * as T from 'three/webgpu'
import {timerRise,timerRight,timerPosts} from 'motion-holiday'

// Metres, +Y up. Use the actual nosing lines and one continuous surface
// per tread. The handrails, furniture and walls go into the course grid.
export function gallery(level,box){
 const door=level.children.find(o=>o.userData.name==='Walk • Gallery door')
 const ignored=/^(Walk • (Gallery fittings|Gallery door|Consoles)$|Perch \d+ • upholstered|Console chair )/
 // Actual leading edges, tread spacing and top of each rubber insert.
 // The thirteenth tread extends across the landing to the rear guard.
 const risers=[
  {x:6.648,width:1.17,start:3.835,run:.2795,rise:2.362/13,count:13,end:8.438,cap:.004},
  {x:1.53,width:1.068,start:3.551,run:.267,rise:.193,count:6,end:5.54,cap:.0015}
 ]
 for(const s of risers)s.top=n=>n<=0?0:Math.min(n,s.count)*s.rise+s.cap
 function install(){
  for(const s of risers)for(let i=0;i<s.count;i++){
   const z=s.start+i*s.run,h=s.top(i+1)
   const end=i===s.count-1?s.end:z+s.run
   // Solid steps block entry from below. The seating aisle stays open
   // sideways onto each bench. The left rail ends at the doorway post.
   box(s.x-s.width/2,s.x+s.width/2,z,end,0,h,s.count===6?'top':undefined)
   if(s.count===13)for(const cx of [6.039,7.252]){
    box(cx-.035,cx+.035,z,Math.min(end,7.29),0,h+1.01,'sides')
   }
  }
  box(5.69,6.063,7.19,8.438,2.26,2.366,'top')
  box(7.22,7.28,7.17,8.40,0,3.39,'sides')
  box(5.71,7.28,8.34,8.44,0,3.39,'sides')
  // A solid riser below each upholstered tier. The pad ends before
  // the strip of flat decking behind it.
  for(const [x0,x1] of [[-2.531,.995],[2.065,5.591]])for(let i=0;i<3;i++){
   const z=3.549+.6555*i,y=(i+1)*.386
   box(x0,x1,z,z+.6555,0,y)
   box(x0+.042,x1-.042,z+.009,z+.382,y,y+.101)
  }
  box(-2.59,5.65,5.506,5.89,0,2.33,'sides')
  // Shell, floor, desk and four chairs. Leave the corridor behind them
  // and a 1.05 m door opening on the landing.
  box(-2.68,5.76,5.49,8.55,2.29,2.362,'top')
  box(-2.68,5.74,5.414,5.59,1.905,4.82,'sides')
  box(-2.72,-2.59,5.50,8.55,2.28,4.8,'sides')
  box(5.65,5.77,5.50,7.27,2.28,4.8,'sides')
  box(-2.68,5.78,8.352,8.54,2.28,4.8,'sides')
  box(-2.04,4.80,8.244,8.36,2.78,4.59,'sides')
  box(-2.44,5.50,5.647,6.447,2.362,3.124)
  for(const x of [-1.356,.568,2.492,4.416])box(x-.414,x+.414,5.88,6.023,3.12,3.695)
  for(const [x,z] of [[-1.293,6.897],[.575,6.912],[2.388,7.084],[4.394,6.892]]){
   box(x-.30,x+.30,z-.27,z+.305,2.36,2.905)
   box(x-.27,x+.27,z+.142,z+.344,2.89,3.457)
  }
 }
 function tread(x,z,edge){
  for(const s of risers){
   if(Math.abs(x-s.x)>s.width/2)continue
   const d=-z-s.start,i=T.MathUtils.clamp(Math.round(d/s.run),0,s.count-1)
   const u=d-i*s.run
   if(Math.abs(u)>=.46)continue
   const step=edge(u,0,-1,s.top(i),s.top(i+1))
   if(!step)return
   // Only the suspended chassis blends at the edge. The floor grid
   // and both sole targets keep the discrete, installed tread heights.
   const f=T.MathUtils.clamp(.5+u/(.78*s.run),0,1)
   step.mix=f*f*(3-2*f)
   step.height=step.low+step.rise*step.mix
   step.flight=s
   step.distance=d
   return step
  }
 }
 const bounds=new T.Box3(),touch=new T.Vector3()
 let open=0,hold=0
 function tick(dt,p){
  if(!door)return
  if(p.y>1.65&&p.y<3.62&&p.x>4.31&&p.x<7.38&&p.z< -6.43&&p.z> -8.76)hold=.71
  else hold=Math.max(0,hold-dt)
  const a=T.MathUtils.clamp(open+(hold?2.32:-1.64)*dt,0,1)
  if(a===open&&dt)return
  open=a
  const shift=1.067*a*a*(3-2*a)
  door.position.z=shift
  bounds.min.set(5.544,2.38,-8.336+shift)
  bounds.max.set(5.64,4.515,-7.278+shift)
 }
 tick(0,{y:0})
 function resolve(p,r){
  if(!door||p.y<1.20||p.x<5.2||p.x>6.08||p.z> -5.86)return
  bounds.clampPoint(p,touch)
  const dx=p.x-touch.x,dz=p.z-touch.z,d=Math.hypot(dx,dz)
  if(d<r&&d>.000001){p.x+=dx*(r/d-1);p.z+=dz*(r/d-1)}
 }
 function sight(ray,len){
  return door&&ray.intersectBox(bounds,touch)?Math.min(len,ray.origin.distanceTo(touch)):len
 }
 function occlude(lens){
  // West intake, access panel and the timer on the projecting apron.
  lens.box(-2.87,.15,-8.54,-2.62,1.85,-5.98)
  lens.box(-2.98,1.91+timerRise,-8.54+timerRight,-2.68,2.52+timerRise,-5.98+timerRight)
  for(const z of timerPosts)lens.box(-2.88,2.21,z-.08,-2.69,3.17,z+.08)
  lens.box(-2.79,2.085,-5.38,5.85,2.247,-5.309)
  lens.box(-2.72,4.78,-8.60,5.78,5.04,-5.41)
  if(door)lens.box(5.48,2.35,bounds.min.z-.01,5.71,4.55,bounds.max.z+.01)
 }
 return {install,tick,tread,resolve,sight,occlude,ignore:g=>ignored.test(g.userData.name)}
}
