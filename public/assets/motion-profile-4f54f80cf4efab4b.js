// Both offline editions use the same controller, geometry and materials.
// Packaging chooses the render budget before the renderer is constructed.
export const mobile=typeof document!=='undefined'&&document.documentElement?.dataset.profile==='mobile'

// On older browsers, Uint8Array.from(atob(...)) can build an intermediate
// array with one JS value per byte. Only keep one small string live here.
export function bytes(encoded){
 if(Uint8Array.fromBase64)return Uint8Array.fromBase64(encoded)
 const padding=encoded.endsWith('==')?2:encoded.endsWith('=')?1:0
 const data=new Uint8Array(encoded.length/4*3-padding)
 const stride=65536
 for(let i=0,k=0;i<encoded.length;i+=stride){
  const chunk=atob(encoded.slice(i,i+stride))
  for(let j=0;j<chunk.length;j++)data[k++]=chunk.charCodeAt(j)
 }
 return data
}
