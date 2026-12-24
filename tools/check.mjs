// Zero-dependency checks for the editable web release. Also used by the
// packer to keep GitHub's direct module links current after a release.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {gunzipSync} from 'node:zlib'

const modules={
 app:'Game loop, startup, player input, camera and jumping',
 actor:'Pip’s joints, strides, foot placement and balance',
 crew:'Robot switching, Racer’s dash and Frog’s charged hop',
 course:'Terrain queries, collisions, lifts, pistons and moving platforms',
 gallery:'Observation stairs, seats and doors',
 props:'Pushable boxes, court puzzle and breakaway wall',
 foam:'Rigid body contacts and breakaway blocks',
 crash:'Gauntlet foam pit',
 balls:'Ball pit simulation',
 cones:'Slalom cones and moveable gifts',
 holiday:'Tree, ornaments, gift wrapping and clock placement',
 light:'Lighting, reflections, shadows and frame preparation',
 visibility:'Culling and shadow geometry',
 screens:'Animated LED panels and instrument graphics',
 monitors:'Observation video playback',
 tracking:'Wall camera tracking',
 minimap:'In-game map and location picker',
 sound:'Audio triggers, mixing and proximity',
 profile:'Desktop and mobile settings'
}

export function sourceIndex(imports){
 const rows=Object.entries(modules).map(([name,topic])=>{
  const url=imports['motion-'+name]
  assert(url?.startsWith('/assets/motion-'+name+'-'),'Missing module '+name)
  return '| ['+name+'](public'+url+') | '+topic+' |'
 })
 return [
  '# Source guide','',
  'Start in [index.html](public/index.html) for the interface, loading map and asset loader. Its import map connects stable names like `motion-actor` to the files below. Both graphics profiles use the same source.','',
  '| Module | What to look for |','| --- | --- |',...rows,'',
  'For an example, follow a jump from the input handling in **app** to ground queries in **course** and foot placement in **actor**. The **crew** module adds the other pilots’ movement.','',
  'The [third-party notices](THIRD_PARTY_NOTICES.md) identify the engine and libraries. [Contributing](CONTRIBUTING.md) explains how to test a change. To regenerate these links, run `node tools/check.mjs --refresh`.',''
 ].join('\n')
}

function checkSyntax(text,name){
 const result=spawnSync(process.execPath,['--input-type=module','--check'],{input:text,encoding:'utf8'})
 assert.equal(result.status,0,name+'\n'+result.stderr)
}

function check(refresh){
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
 const page=path.join(root,'public/index.html')
 const assets=path.join(root,'public/assets')
 const guide=path.join(root,'SOURCE.md')
 const html=fs.readFileSync(page,'utf8')
 const scripts=[...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)]
 const readJSON=tag=>JSON.parse(scripts.find(([,attrs])=>attrs.includes(tag))[2])
 const {imports}=readJSON('type="importmap"')
 const profiles=readJSON('id="packages"')
 const urls=new Set()
 const edits=[]
 const changed=new Map()
 assert(fs.lstatSync(assets).isDirectory())
 for(const [attr,src] of scripts)if(!attr||attr.includes('type="module"'))checkSyntax(src,'inline script')

 // Validate every path and all immutable data before making any edits.
 function asset(url,id){
  const match=/^\/assets\/([\w.-]+)-([a-f0-9]{16})\.(js|bin|mp4)$/.exec(url)
  assert(match,'Unexpected asset path '+url)
  const file=path.join(root,'public'+url)
  assert(fs.lstatSync(file).isFile(),url)
  const data=fs.readFileSync(file)
  const hash=createHash('sha256').update(data).digest('hex').slice(0,16)
  const own=id&&Object.hasOwn(modules,id.slice(7))&&id.startsWith('motion-')
  if(own){
   assert.equal(match[1],id)
   checkSyntax(data.toString('utf8'),id)
  }
  if(match[2]!==hash){
   assert(own&&refresh,'Hash mismatch for '+url+(own?' (run with --refresh)':''))
   const next='/assets/'+id+'-'+hash+'.js'
   const target=path.join(root,'public'+next)
   assert(!fs.lstatSync(target,{throwIfNoEntry:false}),'File already exists '+target)
   edits.push([file,target])
   changed.set(url,next)
   imports[id]=next
  }
  urls.add(path.basename(url))
  return data
 }
 assert(html.includes('rel="modulepreload" href="'+imports['motion-app']+'"'),'Check the app preload')
 for(const [id,url] of Object.entries(imports))asset(url,id)
 for(const key of ['desktop','mobile']){
  const {chunks,blocks,surfaces,size,video}=profiles[key]
  assert.deepEqual(blocks.map(item=>item.id).sort(),['foley','radiance','rig','soundtrack'])
  let offset=0
  for(const job of chunks){
   assert.equal(job.offset,offset)
   offset+=job.bytes
  }
  assert.equal(offset,size)
  for(const {url,bytes} of [...chunks,...blocks,...surfaces]){
   assert.equal(gunzipSync(asset(url),{maxOutputLength:bytes}).length,bytes,url)
  }
  assert.equal(Boolean(video),key==='desktop')
  if(video)asset(video)
 }
 assert.deepEqual(fs.readdirSync(assets).filter(f=>f!=='.DS_Store').sort(),[...urls].sort(),'Check for unreferenced assets')
 const expected=sourceIndex(imports)
 if(refresh){
  let updated=html
  for(const [old,next] of changed)updated=updated.replaceAll(old,next)
  if(fs.existsSync(guide))assert(fs.lstatSync(guide).isFile())
  for(const [old,next] of edits)fs.renameSync(old,next)
  if(updated!==html)fs.writeFileSync(page,updated)
  if(!fs.existsSync(guide)||fs.readFileSync(guide,'utf8')!==expected)fs.writeFileSync(guide,expected)
  console.log('Updated',edits.length,'module fingerprints')
 }else{
  assert.equal(fs.readFileSync(guide,'utf8'),expected,'Refresh SOURCE.md with --refresh')
 }
 console.log('Verified desktop and mobile packages,',urls.size,'assets and',Object.keys(modules).length,'game modules')
}

if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2)
 assert(!args.length||(args.length===1&&args[0]==='--refresh'),'Usage: node tools/check.mjs [--refresh]')
 check(args[0]==='--refresh')
}
