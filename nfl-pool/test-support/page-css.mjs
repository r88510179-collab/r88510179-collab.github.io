// The little of CSS that decides what a visitor can read, for the whole-page run: which rule wins for display, visibility,
// text-transform, flex-direction and the grid's columns, and what ::before and ::after add. The page's own stylesheets are
// read as they ship, in the order index.html loads them, with a browser's own rules for hidden, dialog and details under them.
// Not a layout engine: it answers "is this on screen, is it a line of its own, how is it written", nothing about where.
import {parseSelector,matchLists,specificity,splitTop} from './page-dom.mjs'
const WATCHED=new Set(['display','visibility','min-height','height','border-bottom','text-transform','flex-direction','grid-template-columns','grid-auto-flow','content','clip','position','white-space','font-size','font-family','letter-spacing','color','background','padding','width','max-width'])
const SIZE=/(?:^|\s)((?:clamp|calc)\(.*\)|[\d.]+(?:px|em|rem|%))(?:\s*\/\s*[\w.%]+)?\s+(.+)$/
const UA=`[hidden]{display:none}dialog:not([open]){display:none}head,script,style,template,title,datalist,noscript,meta,link,base,source,track,area,param{display:none}
address,article,aside,blockquote,body,dd,details,dialog,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hgroup,hr,html,legend,main,menu,nav,ol,p,pre,search,section,summary,ul,optgroup,option,center{display:block}
li{display:list-item}table{display:table}caption{display:table-caption}thead{display:table-header-group}tbody{display:table-row-group}tfoot{display:table-footer-group}tr{display:table-row}td,th{display:table-cell}col,colgroup{display:none}
button,input,select,textarea,img,svg,canvas,meter,progress{display:inline-block}`
// One sheet's rules, with the @media each stands in. Comments and strings are respected; @keyframes and @font-face hold no rules of ours.
function readSheet(text,origin,out,warn,every){
  text=text.replace(/\/\*[\s\S]*?\*\//g,'')
  const block=(from,media)=>{
    let i=from
    while(i<text.length){
      while(/\s/.test(text[i]||''))i++
      if(i>=text.length||text[i]==='}')return i+1
      let j=i,depth=0,quote=''
      for(;j<text.length;j++){const c=text[j];if(quote){if(c==='\\')j++;else if(c===quote)quote='';continue}if(c==='"'||c==="'")quote=c;else if(c==='('||c==='[')depth++;else if(c===')'||c===']')depth--;else if(!depth&&(c==='{'||c===';'||c==='}'))break}
      const head=text.slice(i,j).trim()
      if(text[j]!=='{'){i=j+(text[j]===';'?1:0);if(text[j]==='}')return j+1;continue}
      if(head.startsWith('@')){
        const name=/^@[\w-]+/.exec(head)[0],cond=head.slice(name.length).trim()
        if(name==='@media')i=block(j+1,[...media,cond]);else if(name==='@supports'||name==='@layer')i=block(j+1,media)
        else{let d=1,k=j+1;for(;k<text.length&&d;k++){if(text[k]==='{')d++;else if(text[k]==='}')d--}i=k}
        continue
      }
      let k=j+1,q='';for(;k<text.length;k++){const c=text[k];if(q){if(c==='\\')k++;else if(c===q)q='';continue}if(c==='"'||c==="'")q=c;else if(c==='}')break}
      const decls=[]
      for(const part of splitTop(text.slice(j+1,k),';')){const at=part.indexOf(':');if(at<0)continue;const prop=part.slice(0,at).trim().toLowerCase();let value=part.slice(at+1).trim();const important=/!important$/i.test(value);if(important)value=value.replace(/\s*!important$/i,'');if(prop==='font'){const m=SIZE.exec(value);decls.push({prop:'font-size',value:m?m[1]:'inherit',important},{prop:'font-family',value:m?m[2]:'inherit',important})}else if(every||WATCHED.has(prop))decls.push({prop,value,important})}
      if(decls.length)for(const one of splitTop(head,',')){
        const pseudo=/::?(before|after)$/.exec(one)?.[1]||null,sel=pseudo?one.replace(/::?(before|after)$/,'')||'*':one
        if(/::/.test(sel))continue
        let lists;try{lists=parseSelector(sel)}catch(e){warn.push(`${origin}: ${one}`);continue}
        const last=lists[0].at(-1),key=last.keys[0]||last.tag||'*'
        for(const d of decls)if(pseudo?d.prop==='content':d.prop!=='content')out.push({...d,sel,lists,key,pseudo,media,weight:specificity(sel),order:out.length,origin})
      }
      i=k+1
    }
    return i
  }
  block(0,[])
}
// A media query against the width asked for; what cannot be told (print, hover, a slow screen) is not so.
function mediaFits(cond,{width,motion,dark}){
  return splitTop(cond,',').some(one=>one.split(/\s+and\s+/i).every(part=>{
    part=part.trim().replace(/^only\s+/,'');if(part==='screen'||part==='all')return true;if(part==='print')return false
    const m=/^\(\s*([\w-]+)\s*(?::\s*([^)]+))?\)$/.exec(part);if(!m)return false
    const [,k,v='']=m,px=parseFloat(v)
    return k==='max-width'?width<=px:k==='min-width'?width>=px:k==='prefers-reduced-motion'?(v.trim()==='reduce')!==motion:k==='prefers-color-scheme'?(v.trim()==='dark')===dark:k==='display-mode'?v.trim()==='browser':false
  }))
}
// every: read every property, not only the ones a visitor's reading needs: for whoever asks which rules reach an element.
export function styles(sheets,{every=false}={}){
  const rules=[],unread=[]
  readSheet(UA,'browser',rules,unread,every);const ua=rules.length
  for(const [name,text] of sheets)readSheet(text,name,rules,unread,every)
  rules.forEach((r,i)=>{r.author=i>=ua})
  const index=new Map();for(const r of rules){const list=index.get(r.key)||[];index.set(r.key,list);list.push(r)}
  // view: {width, motion (true: motion is wanted), dark}. The answers are kept for one reading of the page (a WeakMap by element).
  return{unread,reader(view={width:412,motion:false,dark:false}){
    const fits=new Map(),ok=r=>r.media.every(c=>{if(!fits.has(c))fits.set(c,mediaFits(c,view));return fits.get(c)}),known=new WeakMap()
    const own=el=>{
      let have=known.get(el);if(have)return have
      have={};const best={},seen=new Set()
      for(const key of[el.localName,'*',...(el.id?['#'+el.id]:[]),...el._classes().map(c=>'.'+c)])for(const r of index.get(key)||[]){
        if(seen.has(r)||!ok(r))continue;seen.add(r)
        if(!matchLists(el,r.lists))continue
        const slot=r.pseudo?r.pseudo:r.prop,rank=(r.important?4e9:0)+(r.author?2e9:0)+r.weight*1e4+r.order
        if(!(slot in best)||rank>best[slot]){best[slot]=rank;have[slot]=r.value}
      }
      // The element's own style attribute beats every rule that is not !important.
      if(el._a.has('style'))for(const prop of['display','visibility','text-transform']){const v=el.style.getPropertyValue(prop);if(v&&!(best[prop]>=4e9))have[prop]=v.replace(/\s*!important$/,'')}
      known.set(el,have);return have
    }
    const inherited=(el,prop,start)=>{for(let n=el;n&&n.nodeType===1;n=n.parentNode){const v=own(n)[prop];if(v&&v!=='inherit')return v}return start}
    return{
      // Every rule of the page's own sheets that reaches this element at this width, with the sheet it stands in.
      reach:el=>{const out=new Set();for(const key of[el.localName,'*',...(el.id?['#'+el.id]:[]),...el._classes().map(c=>'.'+c)])for(const r of index.get(key)||[])if(r.author&&ok(r)&&matchLists(el,r.lists))out.add(r);return[...out]},
      // What the winning rule says of one property of this element itself, or '' (nothing is inherited, nothing worked out).
      own:(el,prop)=>own(el)[prop]||'',
      display:el=>own(el).display||'inline',
      shown(el){for(let n=el;n&&n.nodeType===1;n=n.parentNode){if(this.display(n)==='none')return false;const p=n.parentNode;if(p?.localName==='details'&&!p.hasAttribute('open')&&n!==p.children.find(c=>c.localName==='summary'))return false;if(n.localName==='dialog'&&!n.hasAttribute('open'))return false}return inherited(el,'visibility','visible')!=='hidden'},
      visibility:el=>inherited(el,'visibility','visible'),
      transform:el=>inherited(el,'text-transform','none'),
      // Kept on the page for screen readers only: clipped away to nothing.
      clipped:el=>/rect\(\s*0/.test(own(el).clip||''),
      column:el=>{const s=own(el),d=s.display||'';return/flex/.test(d)?/column/.test(s['flex-direction']||''):/grid/.test(d)?!/column/.test(s['grid-auto-flow']||'')&&splitTop((s['grid-template-columns']||'x').replace(/repeat\(\s*(\d+)\s*,([^)]*)\)/g,(_,n,t)=>Array(Number(n)).fill(t.trim()).join(' ')),' ').length<2:false},
      boxes:el=>/flex|grid/.test(own(el).display||''),
      // Placed by itself, out of the line of text it was written in.
      apart:el=>/absolute|fixed/.test(own(el).position||''),
      added(el,where){const v=own(el)[where];if(!v||v==='none'||v==='normal')return'';let out='';for(const m of v.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|attr\(\s*([\w-]+)\s*\)/g))out+=m[3]?el.getAttribute(m[3])??'':(m[1]??m[2]).replace(/\\([0-9a-f]{1,6})\s?/gi,(_,h)=>String.fromCodePoint(parseInt(h,16))).replace(/\\(.)/g,'$1');return out}
    }
  }}
}
// What a visitor would read, as plain text: hidden parts left out, a line for each block, the cells of a table row parted by
// " | ", boxes side by side parted by two spaces. Words are written as the stylesheet shows them (upper case where it says so).
// Text kept for screen readers alone is given in its own bracketed line, and so is the label of a drawing.
export function readable(root,css){
  const lines=[''];let cell=false,inCell=0
  const soft=()=>{const l=lines.at(-1);if(l&&!/\s$/.test(l))lines[lines.length-1]=l+' '}
  const br=()=>{if(inCell){soft();return}if(lines.at(-1).trim())lines.push('');else lines[lines.length-1]=''},gap=()=>{const l=lines.at(-1);if(l.trim()&&!/( {2}| \| )$/.test(l))lines[lines.length-1]=l.replace(/ +$/,'')+'  '}
  const put=text=>{if(!text)return;const l=lines.at(-1);lines[lines.length-1]=l+(!l||/\s$/.test(l)?text.replace(/^\s+/,''):text)}
  const cased=(text,how)=>how==='uppercase'?text.toUpperCase():how==='lowercase'?text.toLowerCase():how==='capitalize'?text.replace(/(^|\s)(\S)/g,(_,a,b)=>a+b.toUpperCase()):text
  const walk=(node,inBoxes,columns)=>{
    // A word joiner (U+2060) is not seen: the race keeps a record on one line with it.
    if(node.nodeType===3){put(cased(node.data.replace(/\u2060/g,'').replace(/\s+/g,' '),css.transform(node.parentNode)));return}
    if(node.nodeType!==1)return
    const d=css.display(node);if(d==='none'||css.visibility(node)==='hidden')return
    // A closed <details> shows its summary and nothing else, whatever the stylesheet gives its other children.
    if(node.parentNode?.localName==='details'&&!node.parentNode.hasAttribute('open')&&node!==node.parentNode.children.find(c=>c.localName==='summary'))return
    if(css.clipped(node)){const text=node.textContent.replace(/\s+/g,' ').trim();if(text){if(inCell){soft();put(`(sr: ${text.replace(/^,\s*/,'')})`)}else{br();put(`(screen readers: ${text})`);br()}}return}
    const tag=node.localName,isCell=d==='table-cell',row=d==='table-row',apart=css.apart(node),block=!isCell&&!/^inline/.test(d)&&d!=='contents'||inBoxes&&columns
    if(tag==='br'){br();return}
    if(isCell){if(cell)put(' | ');cell=true;inCell++}else if(block)br();else if(inBoxes||apart)gap()
    if(row)cell=false
    const label=node.getAttribute('aria-label'),picture=tag==='svg'||tag==='canvas'||tag==='img'||node.getAttribute('role')==='img'
    if(picture){const words=label||node.getAttribute('alt')||(tag==='svg'?node.querySelector('title')?.textContent:'')||'';if(words)put(`(picture: ${words.replace(/\s+/g,' ').trim()})`)
      if(tag==='svg'||tag==='canvas'||tag==='img'||label){if(isCell)inCell--;else if(block)br();else if(inBoxes||apart)gap();return}}
    put(cased(css.added(node,'before'),css.transform(node)))
    if(tag==='select'){const o=node.options[node.selectedIndex];put(`[${o?o.text:''} ▾]`)}
    else if(tag==='input'){const type=node.getAttribute('type')||'text';put(type==='checkbox'||type==='radio'?(node.checked?'[x]':'[ ]'):`[${node.value||node.getAttribute('placeholder')||''}]`)}
    else if(tag==='textarea')put(`[${node.value}]`)
    else{
      const button=tag==='button'||node.getAttribute('role')==='button',at=lines.length-1,from=lines[at].length
      const boxes=css.boxes(node),cols=boxes&&css.column(node)
      for(const c of node.childNodes)walk(c,boxes,cols)
      if(button){const pressed=node.getAttribute('aria-pressed')==='true'||node.getAttribute('aria-current')==='page'||node.getAttribute('aria-selected')==='true',text=[lines[at].slice(from),...lines.slice(at+1)].map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean).join(' / ')||label||''
        lines.length=at+1;lines[at]=lines[at].slice(0,from)+(pressed?`[*${text}*]`:`[${text}]`)+(node.disabled?' (off)':'')}
    }
    put(cased(css.added(node,'after'),css.transform(node)))
    if(isCell)inCell--;else if(block||row)br();else if(inBoxes||apart)gap()
  }
  walk(root,false,false)
  return lines.map(l=>l.replace(/\s+$/,'').replace(/^\s+/,'').replace(/ {3,}/g,'  ')).filter(Boolean).join('\n')
}
