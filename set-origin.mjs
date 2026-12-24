// Netlify runs this before publishing public/. Also accepts an explicit HTTPS origin.
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
export function stamp(document,site){
 if(!site)return document
 const url=new URL(site)
 if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)
  throw Error('Use the HTTPS site origin without a path')
 const lines=document.split('\n')
 let count=0
 const result=lines.map(line=>{
  if(!/^<meta (?:property="og:(?:image|url)"|name="twitter:image") |^<link rel="canonical" /.test(line))return line
  ++count
  return line.replace(/(content|href)="[^"]*"/,(_,attr)=>attr+'="'+url.href+(line.includes('image')?'motion-lab.jpg':'')+'"')
 }).join('\n')
 if(count!==4)throw Error('Check the share tags in index.html')
 return result
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const {URL:primary,DEPLOY_PRIME_URL:preview,CONTEXT}=process.env
 const site=process.argv[2]||(CONTEXT==='production'?primary||preview:preview||primary)
 const file=new URL('./public/index.html',import.meta.url)
 if(site){
  fs.writeFileSync(file,stamp(fs.readFileSync(file,'utf8'),site))
  console.log('Motion Lab share URLs set to',new URL(site).origin)
 }else console.log('Local build. Keeping the existing share links.')
}
