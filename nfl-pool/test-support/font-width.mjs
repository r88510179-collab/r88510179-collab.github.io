// How wide words are in the page's own typefaces, read from the font files the page ships (assets/fonts), for the tests that
// hold a row or a column to the words it must take. Not a layout engine and not a font library: it reads what a width needs
// and nothing else. A WOFF2 file is its tables packed with Brotli, which Node unpacks itself. The advance of each glyph is in
// hmtx, the glyph of a character in cmap, and what a weight or a width adds to an advance in HVAR (both faces are variable:
// Public Sans by weight, League Gothic by width). Kerning is not read, so a word may be a hair narrower on a screen than here.
//   const sans=face('public-sans'),gothic=face('league-gothic')
//   sans.width('Remaining',11,{weight:700,spacing:.06,upper:true})   px, letter-spacing in em, as the stylesheet says it
// The page asks for tabular figures (pool-center.css, body), so in Public Sans every digit is counted as the widest one.
import {readFileSync} from 'node:fs'
import {brotliDecompressSync} from 'node:zlib'
const KNOWN=['cmap','head','hhea','hmtx','maxp','name','OS/2','post','cvt ','fpgm','glyf','loca','prep','CFF ','VORG','EBDT','EBLC','gasp','hdmx','kern','LTSH','PCLT','VDMX','vhea','vmtx','BASE','GDEF','GPOS','GSUB','EBSC','JSTF','MATH','CBDT','CBLC','COLR','CPAL','SVG ','sbix','acnt','avar','bdat','bloc','bsln','cvar','fdsc','feat','fmtx','fvar','gvar','hsty','just','lcar','mort','morx','opbd','prop','trak','Zapf','Silf','Glat','Gloc','Feat','Sill']
// The tables of one file, by name.
function tablesOf(file){
  const b=readFileSync(file),count=b.readUInt16BE(12),packed=b.readUInt32BE(20),list=[];let p=48
  const number=()=>{let v=0;for(let i=0;i<5;i++){const c=b[p++];v=v*128+(c&127);if(!(c&128))break}return v}
  for(let i=0;i<count;i++){
    const flags=b[p++];let tag=KNOWN[flags&63];if((flags&63)===63){tag=b.toString('latin1',p,p+4);p+=4}
    // A table that was rewritten for packing says its packed length too (glyf and loca when the mark is 0, any other when it is not).
    const version=flags>>6,length=number(),rewritten=tag==='glyf'||tag==='loca'?version===0:version!==0
    list.push({tag,length:rewritten?number():length,rewritten})
  }
  const data=brotliDecompressSync(b.subarray(p,p+packed)),tables={};let at=0
  for(const t of list){tables[t.tag]=Object.assign(data.subarray(at,at+t.length),{rewritten:t.rewritten});at+=t.length}
  return tables
}
export function face(name){
  const t=tablesOf(new URL(`../assets/fonts/${name}.woff2`,import.meta.url)),unitsPerEm=t.head.readUInt16BE(18),metrics=t.hhea.readUInt16BE(34)
  // A rewritten hmtx starts with one byte of marks; the advances follow, two bytes each. An unchanged one pairs each with a bearing.
  const advance=glyph=>t.hmtx.rewritten?t.hmtx.readUInt16BE(1+2*Math.min(glyph,metrics-1)):t.hmtx.readUInt16BE(4*Math.min(glyph,metrics-1))
  // cmap: the segment table (format 4) is enough for every character the page writes.
  const glyphs=new Map(),cmap=t.cmap
  for(let i=0;i<cmap.readUInt16BE(2);i++){
    const off=cmap.readUInt32BE(8+8*i);if(cmap.readUInt16BE(off)!==4)continue
    const n=cmap.readUInt16BE(off+6)/2,ends=off+14,starts=ends+2*n+2,deltas=starts+2*n,ranges=deltas+2*n
    for(let k=0;k<n;k++){
      const end=cmap.readUInt16BE(ends+2*k),start=cmap.readUInt16BE(starts+2*k),delta=cmap.readInt16BE(deltas+2*k),range=cmap.readUInt16BE(ranges+2*k)
      for(let c=start;c<=end&&c<0xffff;c++){let g=range?cmap.readUInt16BE(ranges+2*k+range+2*(c-start)):c;if(g)g=(g+delta)&0xffff;if(g&&!glyphs.has(c))glyphs.set(c,g)}
    }
  }
  // The one axis of the face (wght or wdth) and how a setting on it is brought to the scale the variations are written in.
  const f=t.fvar,a=f.readUInt16BE(4),axis={tag:f.toString('latin1',a,a+4),min:f.readInt32BE(a+4)/65536,normal:f.readInt32BE(a+8)/65536,max:f.readInt32BE(a+12)/65536}
  const bends=[];if(t.avar){const n=t.avar.readUInt16BE(8);for(let k=0;k<n;k++)bends.push([t.avar.readInt16BE(10+4*k)/16384,t.avar.readInt16BE(12+4*k)/16384])}
  const scaled=value=>{
    const v=Math.max(axis.min,Math.min(axis.max,value??axis.normal));let n=v===axis.normal?0:v>axis.normal?(v-axis.normal)/(axis.max-axis.normal):(v-axis.normal)/(axis.normal-axis.min)
    for(let k=1;k<bends.length;k++)if(n<=bends[k][0]){const [f0,t0]=bends[k-1],[f1,t1]=bends[k];n=f1===f0?t0:t0+(n-f0)*(t1-t0)/(f1-f0);break}
    return n
  }
  // HVAR: for each glyph a row of numbers, one for each region of the axis; a setting inside a region takes its share of it.
  const h=t.HVAR,store=h.readUInt32BE(4),map=h.readUInt32BE(8),regionList=store+h.readUInt32BE(store+2),axes=h.readUInt16BE(regionList),regions=[]
  for(let r=0;r<h.readUInt16BE(regionList+2);r++){const q=regionList+4+r*axes*6;regions.push([h.readInt16BE(q)/16384,h.readInt16BE(q+2)/16384,h.readInt16BE(q+4)/16384])}
  const share=([start,peak,end],c)=>peak===0?1:c<start||c>end?0:c===peak?1:c<peak?(c-start)/(peak-start):(end-c)/(end-peak)
  const rowOf=glyph=>{
    if(!map)return[0,glyph]
    const long=h[map],form=h[map+1],n=long?h.readUInt32BE(map+2):h.readUInt16BE(map+2),data=map+(long?6:4),size=((form&0x30)>>4)+1,bits=(form&15)+1,i=Math.min(glyph,n-1)
    let entry=0;for(let k=0;k<size;k++)entry=entry*256+h[data+i*size+k]
    return[entry>>>bits,entry&((1<<bits)-1)]
  }
  const added=(glyph,setting)=>{
    const c=scaled(setting),[outer,inner]=rowOf(glyph),q=store+h.readUInt32BE(store+8+4*outer),words=h.readUInt16BE(q+2)&0x7fff,long=!!(h.readUInt16BE(q+2)&0x8000),n=h.readUInt16BE(q+4)
    let at=q+6+2*n+inner*((long?4:2)*words+(long?2:1)*(n-words)),sum=0
    for(let k=0;k<n;k++){
      const wide=k<words,value=wide?(long?h.readInt32BE(at):h.readInt16BE(at)):long?h.readInt16BE(at):h.readInt8(at);at+=wide?(long?4:2):long?2:1
      sum+=value*share(regions[h.readUInt16BE(q+6+2*k)],c)
    }
    return sum
  }
  const one=(char,setting)=>{const g=glyphs.get(char.codePointAt(0))??0;return(advance(g)+added(g,setting))/unitsPerEm}
  return{axis,
    // How far the box a browser gives a line of letters reaches over and under the line they stand on, in em.
    rise:t.hhea.readInt16BE(4)/unitsPerEm,fall:-t.hhea.readInt16BE(6)/unitsPerEm,
    // In thousandths of an em, as parts.js keeps League Gothic's and screen-whatif.js a few of Public Sans's.
    units:(char,setting)=>Math.round(one(char,setting)*1000),
    // weight: for Public Sans (100 to 900). spacing: letter-spacing in em. upper: text-transform. Digits are tabular in Public Sans.
    width(text,size,{weight,spacing=0,upper=false}={}){
      const setting=axis.tag==='wght'?weight??500:undefined,digit=axis.tag==='wght'?Math.max(...'0123456789'.split('').map(d=>one(d,setting))):0
      let em=0;for(const char of upper?String(text).toUpperCase():String(text))em+=(digit&&/\d/.test(char)?digit:one(char,setting))+spacing
      return em*size
    }}
}
