// Builds the owner's test page: the app exactly as it ships, on a made-up season, with a menu for the moment of the week.
//   node nfl-pool/test-support/test-page/make.mjs <new folder>
// index.html is the frame with the menu, sample-data.js answers every read the app makes (nothing is sent anywhere), and
// nfl-pool/ holds every file the app's own page loads, byte for byte. In the app's page itself two things differ: the sample
// file comes first, and file addresses carry no release numbers, which only matter to the installed app.
import {copyFileSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,join,posix,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const HERE=dirname(fileURLToPath(import.meta.url)),bare=ref=>ref.replace(/[?#].*$/,'')
export function make(out,from=resolve(HERE,'../..')){
  const to=join(out,'nfl-pool'),seen=new Set(),pins={}
  function take(rel){
    if(seen.has(rel)||!existsSync(join(from,rel)))return
    seen.add(rel);mkdirSync(dirname(join(to,rel)),{recursive:true});copyFileSync(join(from,rel),join(to,rel))
    if(!/\.(m?js|css)$/.test(rel))return
    const text=readFileSync(join(from,rel),'utf8')
    const refs=rel.endsWith('.css')?[...text.matchAll(/url\(["']?([^"')]+)["']?\)/g)]:[...text.matchAll(/^import\s*\{[^}]*\}\s*from\s*['"](\.\/[^'"]+)['"]/gm)]
    for(const [,ref] of refs){
      if(/^(data:|https?:|#)/.test(ref))continue
      const file=posix.join(posix.dirname(rel),bare(ref));take(file)
      if(!rel.endsWith('.css')&&ref!==bare(ref))pins[ref]=bare(ref)
    }
  }
  mkdirSync(to,{recursive:true})
  let page=readFileSync(join(from,'index.html'),'utf8')
  for(const [,ref] of page.matchAll(/(?:src|href)="([^"#]+)"/g))if(!/^(https?:|\.\/\?|admin\/|manifest)/.test(ref))take(bare(ref))
  page=page.replace(/((?:src|href)="[^"#?:]+\.(?:m?js|css))\?v=[^"]+"/g,'$1"')
  const at='<meta charset="utf-8">\n';if(page.split(at).length!==2)throw new Error('index.html has changed')
  page=page.replace(at,`${at}<script type="importmap">${JSON.stringify({imports:pins})}</script>\n<script src="sample-data.js"></script>\n`)
  writeFileSync(join(to,'index.html'),page)
  copyFileSync(join(HERE,'sample-data.js'),join(to,'sample-data.js'));copyFileSync(join(HERE,'index.html'),join(out,'index.html'))
  return{files:[...seen].sort(),pins}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.argv[2])throw new Error('name the new folder to build in')
  const {files,pins}=make(resolve(process.argv[2]));console.log(files.join('\n'));console.log(files.length,'app files;',Object.keys(pins).length,'pinned imports')
}
