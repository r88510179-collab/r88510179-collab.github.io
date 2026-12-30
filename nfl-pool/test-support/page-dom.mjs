// A page for the whole-page run (whole-page.mjs): mini-dom.mjs carried as far as the real page needs. Still not a browser:
// no layout, no painting, no network. What it does have is what the app's modules use together: text nodes, innerHTML through
// its own parser and back out again, selectors with combinators and :not, events that are captured and bubble with one
// listener's error kept from the next, dialogs, selects and their options, a canvas that draws nothing, focus, and a count of
// every write (doc.work), as mini-dom.mjs has. A listener that throws is reported to doc.onproblem, as a browser reports it
// to the console, and never to whoever dispatched the event.
const VOID=new Set(['area','base','br','col','embed','hr','img','input','link','meta','source','track','wbr'])
const RAW=new Set(['script','style','textarea','title'])
const SVG='http://www.w3.org/2000/svg',HTML='http://www.w3.org/1999/xhtml'
const decode=s=>s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(all,n)=>n[0]==='#'?String.fromCodePoint(n[1]==='x'||n[1]==='X'?parseInt(n.slice(2),16):Number(n.slice(1))):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:'\u00a0',middot:'·',hellip:'…',times:'×',rsaquo:'›',lsaquo:'‹',ndash:'–',rarr:'→',larr:'←',check:'✓',copy:'©'})[n]??all)
const encode=(s,attr)=>String(s).replace(/[&<>"\u00a0]/g,c=>c==='&'?'&amp;':c==='<'?'&lt;':c==='>'?'&gt;':c==='\u00a0'?'&nbsp;':attr?'&quot;':'"')
const NONE=Object.freeze([])
const camel=k=>k.replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),dash=k=>k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())

// ---- events ----
export class PageEvent{
  constructor(type,init={}){Object.assign(this,{type:String(type),bubbles:!!init.bubbles,cancelable:!!init.cancelable,composed:!!init.composed,defaultPrevented:false,target:null,currentTarget:null,eventPhase:0,isTrusted:false,timeStamp:0,_stop:false,_halt:false,_path:[]})
    for(const k of Object.keys(init))if(!(k in this)||this[k]===undefined)this[k]=init[k]}
  preventDefault(){if(this.cancelable)this.defaultPrevented=true} stopPropagation(){this._stop=true} stopImmediatePropagation(){this._stop=this._halt=true}
  composedPath(){return[...this._path]} get srcElement(){return this.target} get returnValue(){return!this.defaultPrevented}
}
export class PageCustomEvent extends PageEvent{constructor(type,init={}){super(type,init);this.detail=init.detail??null}}
class Target{
  constructor(){this._on=new Map()}
  addEventListener(type,fn,options){
    if(!fn)return;const o=typeof options==='boolean'?{capture:options}:options||{},list=this._on.get(type)||[];this._on.set(type,list)
    if(list.some(l=>l.fn===fn&&l.capture===!!o.capture))return
    const item={fn,capture:!!o.capture,once:!!o.once};list.push(item)
    if(o.signal){if(o.signal.aborted)this.removeEventListener(type,fn,o);else o.signal.addEventListener('abort',()=>this.removeEventListener(type,fn,o),{once:true})}
  }
  removeEventListener(type,fn,options){const capture=!!(typeof options==='boolean'?options:options?.capture),list=this._on.get(type);if(!list)return;const at=list.findIndex(l=>l.fn===fn&&l.capture===capture);if(at>=0)list.splice(at,1)}
  _fire(event,phase){
    const list=this._on.get(event.type);
    const inline=phase!==1&&typeof this['on'+event.type]==='function'?this['on'+event.type]:null
    if(!list?.length&&!inline)return
    event.currentTarget=this
    for(const l of[...(list||[])]){
      if(event._halt)break
      if(phase===1&&!l.capture||phase===3&&l.capture)continue
      if(!list.includes(l))continue
      if(l.once)list.splice(list.indexOf(l),1)
      try{typeof l.fn==='function'?l.fn.call(this,event):l.fn.handleEvent(event)}catch(e){this._problem(e,event)}
    }
    if(inline&&!event._halt)try{inline.call(this,event)}catch(e){this._problem(e,event)}
  }
  _problem(error,event){const doc=this.ownerDocument||this.document||this;(doc.onproblem||(e=>{throw e}))(error,`a listener of "${event.type}"`)}
  _parents(){return[]}
  dispatchEvent(event){
    if(!event||typeof event.type!=='string')throw new TypeError('dispatchEvent needs an event')
    const set=(k,v)=>{try{event[k]=v}catch{}if(event[k]!==v)Object.defineProperty(event,k,{value:v,configurable:true,writable:true})}
    const path=[this,...this._parents()];set('target',this);set('_path',path);set('_stop',false);set('_halt',false)
    const stopped=()=>event._stop||event.cancelBubble===true
    for(let i=path.length-1;i>0&&!stopped();i--){set('eventPhase',1);path[i]._fire(event,1)}
    if(!stopped()){set('eventPhase',2);this._fire(event,2)}
    if(event.bubbles)for(let i=1;i<path.length&&!stopped();i++){set('eventPhase',3);path[i]._fire(event,3)}
    set('eventPhase',0);set('currentTarget',null)
    return!event.defaultPrevented
  }
}

// ---- selectors: compound parts with tag, #id, .class, [attr op value], :pseudo; joined by space, >, + and ~; lists by comma ----
const KNOWN=new Map()
function parseSelector(text){
  if(KNOWN.has(text))return KNOWN.get(text)
  let i=0;const s=text,lists=[];let chain=[],unit=null,comb=null
  const fail=why=>{throw new SyntaxError(`page-dom: selector not supported (${why}): ${text}`)}
  const name=()=>{const m=/^(?:\\.|[\w\u00a0-\uffff-])+/.exec(s.slice(i));if(!m)fail('a name at '+i);i+=m[0].length;return m[0].replace(/\\(.)/g,'$1')}
  const open=()=>{if(!unit){unit={tag:null,tests:[],keys:[],comb};chain.push(unit);comb=null}return unit}
  const close=()=>{unit=null}
  const inner=()=>{let depth=1,from=++i;for(;i<s.length&&depth;i++){if(s[i]==='(')depth++;else if(s[i]===')')depth--}if(depth)fail('an open bracket');return s.slice(from,i-1)}
  while(i<s.length){
    const c=s[i]
    if(/\s/.test(c)){let j=i;while(/\s/.test(s[j]||''))j++;if(unit&&j<s.length&&!/[>+~,]/.test(s[j])){close();comb=' '}i=j;continue}
    if(c===','){if(!chain.length)fail('an empty part');lists.push(chain);chain=[];close();comb=null;i++;continue}
    if(c==='>'||c==='+'||c==='~'){if(!chain.length&&!unit)fail('a leading combinator');close();comb=c;i++;continue}
    if(c==='*'){open();i++;continue}
    if(c==='#'){i++;const v=name();open().tests.push(e=>e.id===v);unit.keys.push('#'+v);continue}
    if(c==='.'){i++;const v=name();open().tests.push(e=>e._classes().includes(v));unit.keys.push('.'+v);continue}
    if(c==='['){
      const m=/^\[\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*(?:[iIsS]\s*)?)?\]/.exec(s.slice(i));if(!m)fail('an attribute at '+i);i+=m[0].length
      const k=m[1],op=m[2],v=m[3]??m[4]??m[5]??''
      open().tests.push(e=>{if(!e._a.has(k))return false;if(!op)return true;const have=e._a.get(k)
        return op==='='?have===v:op==='~='?have.split(/\s+/).includes(v):op==='^='?v!==''&&have.startsWith(v):op==='$='?v!==''&&have.endsWith(v):op==='*='?v!==''&&have.includes(v):have===v||have.startsWith(v+'-')})
      continue
    }
    if(c===':'){
      i++;if(s[i]===':'){i++;name();if(s[i]==='(')inner();open().tests.push(()=>false);continue}
      const p=name().toLowerCase(),arg=s[i]==='('?inner().trim():null,u=open()
      if(p==='not'){const inside=parseSelector(arg);u.tests.push(e=>!matchLists(e,inside))}
      else if(p==='is'||p==='where'||p==='matches'){const inside=parseSelector(arg);u.tests.push(e=>matchLists(e,inside))}
      else if(p==='has'){const inside=parseSelector(arg.replace(/^\s*>\s*/,'')),child=/^\s*>/.test(arg);u.tests.push(e=>child?e.children.some(k=>matchLists(k,inside)):e.querySelectorAll('*').some(k=>matchLists(k,inside)))}
      else if(p==='first-child')u.tests.push(e=>e.parentNode&&e.parentNode.children[0]===e)
      else if(p==='last-child')u.tests.push(e=>e.parentNode&&e.parentNode.children.at(-1)===e)
      else if(p==='only-child')u.tests.push(e=>e.parentNode&&e.parentNode.children.length===1)
      else if(p==='first-of-type')u.tests.push(e=>e.parentNode&&e.parentNode.children.find(k=>k.localName===e.localName)===e)
      else if(p==='last-of-type')u.tests.push(e=>e.parentNode&&e.parentNode.children.findLast(k=>k.localName===e.localName)===e)
      else if(p==='nth-child'||p==='nth-last-child'||p==='nth-of-type'){
        const m=/^(?:(odd|even)|([+-]?\d*)n\s*([+-]\s*\d+)?|([+-]?\d+))$/.exec(arg);if(!m)fail('nth '+arg)
        const a=m[1]?2:m[4]!==undefined?0:m[2]===''||m[2]==='+'?1:m[2]==='-'?-1:Number(m[2]),b=m[1]?(m[1]==='odd'?1:0):m[4]!==undefined?Number(m[4]):Number((m[3]||'0').replace(/\s/g,''))
        u.tests.push(e=>{if(!e.parentNode)return false;let list=e.parentNode.children;if(p==='nth-of-type')list=list.filter(k=>k.localName===e.localName);const at=(p==='nth-last-child'?list.length-list.indexOf(e):list.indexOf(e)+1);return a===0?at===b:(at-b)/a>=0&&(at-b)%a===0})}
      else if(p==='empty')u.tests.push(e=>!e.childNodes.some(n=>n.nodeType===1||n.nodeType===3&&n.data))
      else if(p==='checked')u.tests.push(e=>e.localName==='option'?e.selected:e.checked===true)
      else if(p==='disabled')u.tests.push(e=>e._a.has('disabled'))
      else if(p==='enabled')u.tests.push(e=>!e._a.has('disabled')&&/^(button|input|select|textarea|option)$/.test(e.localName))
      else if(p==='root')u.tests.push(e=>e===e.ownerDocument.documentElement)
      else if(p==='scope')u.tests.push(e=>e===e.ownerDocument._scope)
      else if(p==='focus'||p==='focus-visible')u.tests.push(e=>e.ownerDocument.activeElement===e)
      else if(p==='focus-within')u.tests.push(e=>e.contains(e.ownerDocument.activeElement))
      else if(p==='open')u.tests.push(e=>e._a.has('open'))
      else if(p==='modal')u.tests.push(e=>e._modal===true)
      else if(p==='link'||p==='any-link')u.tests.push(e=>e.localName==='a'&&e._a.has('href'))
      else if(p==='target')u.tests.push(e=>!!e.id&&e.ownerDocument.defaultView?.location.hash==='#'+e.id)
      // What only a pointer, a press or a browser's own state brings about is never so here.
      else if(['hover','active','visited','placeholder-shown','target-within','popover-open','fullscreen','autofill','user-invalid','invalid','valid','required','optional','read-only','indeterminate','default','in-range','out-of-range'].includes(p))u.tests.push(()=>false)
      else if(['before','after','first-line','first-letter','marker','placeholder','selection','backdrop'].includes(p))u.tests.push(()=>false)
      else fail(':'+p)
      continue
    }
    if(/[a-z_\\]/i.test(c)){const u=open(),t=name().toLowerCase();u.tag=t;continue}
    fail('at '+i)
  }
  if(comb&&comb!==' ')fail('a trailing combinator')
  if(chain.length)lists.push(chain);if(!lists.length)fail('empty')
  KNOWN.set(text,lists);return lists
}
const unitFits=(e,u)=>(!u.tag||u.tag===e.localName)&&u.tests.every(t=>t(e))
function chainFits(e,chain,at){
  if(!unitFits(e,chain[at]))return false
  if(at===0)return true
  const how=chain[at].comb||' '
  if(how==='>')return!!e.parentElement&&chainFits(e.parentElement,chain,at-1)
  if(how==='+'){const p=e.previousElementSibling;return!!p&&chainFits(p,chain,at-1)}
  if(how==='~'){for(let p=e.previousElementSibling;p;p=p.previousElementSibling)if(chainFits(p,chain,at-1))return true;return false}
  for(let p=e.parentElement;p;p=p.parentElement)if(chainFits(p,chain,at-1))return true
  return false
}
const matchLists=(e,lists)=>lists.some(chain=>chainFits(e,chain,chain.length-1))
// How heavy a selector is, as the cascade counts it: ids, then classes, attributes and pseudo-classes, then tags.
export function specificity(text){
  let best=0
  for(const part of splitTop(text,',')){
    const bare=part.replace(/:(?:not|is|has|where)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g,(all,inside)=>all.startsWith(':where')?'':' '+inside+' ').replace(/\[[^\]]*\]/g,'[a]')
    const ids=(bare.match(/#[\w-]+/g)||[]).length,classes=(bare.match(/\.[\w-]+|\[a\]|:(?!:)[\w-]+/g)||[]).length,tags=(bare.replace(/::?[\w-]+(\([^)]*\))?|[.#][\w-]+|\[a\]/g,' ').match(/(^|[\s>+~])[a-z][\w-]*/gi)||[]).length+(bare.match(/::[\w-]+/g)||[]).length
    best=Math.max(best,ids*10000+classes*100+tags)
  }
  return best
}
export function splitTop(text,by){const out=[];let depth=0,from=0,quote='';for(let i=0;i<text.length;i++){const c=text[i];if(quote){if(c===quote)quote='';continue}if(c==='"'||c==="'")quote=c;else if(c==='('||c==='[')depth++;else if(c===')'||c===']')depth--;else if(c===by&&!depth){out.push(text.slice(from,i));from=i+1}}out.push(text.slice(from));return out.map(x=>x.trim()).filter(Boolean)}

// ---- nodes ----
class Node extends Target{
  constructor(doc,type){super();this.ownerDocument=doc;this.nodeType=type;this.parentNode=null;this.childNodes=[]}
  get parentElement(){return this.parentNode?.nodeType===1?this.parentNode:null}
  get isConnected(){for(let n=this;n;n=n.parentNode)if(n===this.ownerDocument)return true;return false}
  get firstChild(){return this.childNodes[0]??null} get lastChild(){return this.childNodes.at(-1)??null}
  get nextSibling(){const l=this.parentNode?.childNodes;return l?l[l.indexOf(this)+1]??null:null} get previousSibling(){const l=this.parentNode?.childNodes;return l?l[l.indexOf(this)-1]??null:null}
  get nextElementSibling(){for(let n=this.nextSibling;n;n=n.nextSibling)if(n.nodeType===1)return n;return null} get previousElementSibling(){for(let n=this.previousSibling;n;n=n.previousSibling)if(n.nodeType===1)return n;return null}
  get children(){return this.childNodes.filter(n=>n.nodeType===1)} get childElementCount(){return this.children.length}
  get firstElementChild(){return this.children[0]??null} get lastElementChild(){return this.children.at(-1)??null}
  hasChildNodes(){return this.childNodes.length>0}
  contains(n){for(;n;n=n.parentNode)if(n===this)return true;return false}
  _parents(){const out=[];for(let n=this.parentNode;n;n=n.parentNode)out.push(n);const w=this.isConnected&&this.ownerDocument.defaultView;if(w)out.push(w);return out}
  _work(){const d=this.nodeType===9?this:this.ownerDocument;if(d)d.work++}
  _reshape(){const d=this.nodeType===9?this:this.ownerDocument;if(d)d._shape++}
  _unhook(node){const from=node.parentNode;if(from){this._reshape();from.childNodes.splice(from.childNodes.indexOf(node),1);node.parentNode=null;from._changed?.()}}
  _nodes(items){const out=[];for(const x of items){if(x==null)continue;if(typeof x==='string'||typeof x==='number')out.push(this._doc().createTextNode(String(x)));else if(x.nodeType===11){out.push(...x.childNodes);}else out.push(x)}return out}
  _doc(){return this.nodeType===9?this:this.ownerDocument}
  insertBefore(node,next=null){
    if(!node||typeof node!=='object'||!node.nodeType)throw new TypeError('insertBefore needs a node')
    if(next&&next.parentNode!==this)throw new Error('NotFoundError: the node before which to insert is not a child')
    if(node.nodeType===1&&node.contains(this))throw new Error('HierarchyRequestError: a node cannot hold itself')
    this._work();this._reshape()
    for(const n of node.nodeType===11?[...node.childNodes]:[node]){if(n===next)next=n.nextSibling;this._unhook(n);const at=next?this.childNodes.indexOf(next):this.childNodes.length;this.childNodes.splice(at,0,n);n.parentNode=this}
    this._changed?.();return node
  }
  appendChild(n){return this.insertBefore(n,null)}
  append(...items){for(const n of this._nodes(items))this.insertBefore(n,null)}
  prepend(...items){const first=this.firstChild;for(const n of this._nodes(items))this.insertBefore(n,first)}
  removeChild(n){if(n?.parentNode!==this)throw new Error('NotFoundError: not a child');this._work();this._unhook(n);return n}
  replaceChild(n,old){if(old?.parentNode!==this)throw new Error('NotFoundError: not a child');this.insertBefore(n,old);this._unhook(old);return old}
  replaceChildren(...items){this._work();this._reshape();for(const c of[...this.childNodes]){c.parentNode=null}this.childNodes=[];this._changed?.();this.append(...items)}
  remove(){if(this.parentNode){this._work();this._unhook(this)}}
  before(...items){const p=this.parentNode;if(p)for(const n of p._nodes(items))p.insertBefore(n,this)}
  after(...items){const p=this.parentNode;if(!p)return;const next=this.nextSibling;for(const n of p._nodes(items))p.insertBefore(n,next)}
  replaceWith(...items){const p=this.parentNode;if(!p)return;const next=this.nextSibling;this._unhook(this);for(const n of p._nodes(items))p.insertBefore(n,next?.parentNode===p?next:null)}
  get textContent(){return this.childNodes.map(n=>n.nodeType===8?'':n.textContent).join('')}
  set textContent(v){const text=v==null?'':String(v);if(!text&&!this.childNodes.length)return;if(this.childNodes.length===1&&this.childNodes[0].nodeType===3&&this.childNodes[0].data===text)return;this._work();if(this.childNodes.some(c=>c.nodeType===1))this._reshape();for(const c of this.childNodes)c.parentNode=null;this.childNodes=[];if(text){const t=this._doc().createTextNode(text);t.parentNode=this;this.childNodes.push(t)}this._changed?.()}
  querySelectorAll(sel){const lists=parseSelector(sel),out=[],doc=this._doc(),was=doc._scope;doc._scope=this;const walk=n=>{for(const c of n.childNodes)if(c.nodeType===1){if(matchLists(c,lists))out.push(c);walk(c)}};try{walk(this)}finally{doc._scope=was}return out}
  querySelector(sel){const lists=parseSelector(sel),doc=this._doc(),was=doc._scope;doc._scope=this;const walk=n=>{for(const c of n.childNodes)if(c.nodeType===1){if(matchLists(c,lists))return c;const hit=walk(c);if(hit)return hit}return null};try{return walk(this)}finally{doc._scope=was}}
  getElementsByTagName(tag){return this.querySelectorAll(tag)} getElementsByClassName(name){return this.querySelectorAll(name.trim().split(/\s+/).map(c=>'.'+c).join(''))}
  getRootNode(){let n=this;while(n.parentNode)n=n.parentNode;return n}
  cloneNode(deep){const copy=this._copy();if(deep)for(const c of this.childNodes){const k=c.cloneNode(true);k.parentNode=copy;copy.childNodes.push(k)}return copy}
  compareDocumentPosition(other){const order=[];const walk=n=>{order.push(n);n.childNodes.forEach(walk)};walk(this.getRootNode());return order.indexOf(other)>order.indexOf(this)?4:2}
}
class Text extends Node{
  constructor(doc,data,type=3){super(doc,type);this._data=String(data)}
  get data(){return this._data} set data(v){if(String(v)===this._data)return;this._work();this._data=String(v)} get nodeValue(){return this._data} set nodeValue(v){this.data=v}
  get textContent(){return this._data} set textContent(v){this.data=v??''} get nodeName(){return this.nodeType===3?'#text':'#comment'} get length(){return this._data.length} get wholeText(){return this._data}
  _copy(){return new Text(this.ownerDocument,this._data,this.nodeType)}
}
class Fragment extends Node{constructor(doc){super(doc,11)} get nodeName(){return'#document-fragment'} _copy(){return new Fragment(this.ownerDocument)} getElementById(id){return this.querySelector('#'+id)}}

class Style{
  constructor(el){this._el=el;this._p=new Map()}
  _read(text){this._p.clear();for(const part of splitTop(String(text||''),';')){const at=part.indexOf(':');if(at>0)this._p.set(part.slice(0,at).trim(),part.slice(at+1).trim())}}
  _write(){const text=[...this._p].map(([k,v])=>`${k}:${v}`).join(';');this._el._work();if(text)this._el._a.set('style',text);else this._el._a.delete('style');this._el.ownerDocument._note?.(this._el,'style')}
  setProperty(k,v){if(v==null||v===''){this.removeProperty(k);return}if(this._p.get(k)===String(v))return;this._p.set(k,String(v));this._write()}
  getPropertyValue(k){return this._p.get(k)??''} removeProperty(k){const was=this._p.get(k)??'';if(this._p.delete(k))this._write();return was}
  get cssText(){return[...this._p].map(([k,v])=>`${k}: ${v};`).join(' ')} set cssText(v){this._read(v);this._write()} get length(){return this._p.size}
}
const styleOf=el=>new Proxy(new Style(el),{get:(s,k)=>typeof k!=='string'||k in s?Reflect.get(s,k):s.getPropertyValue(k.startsWith('--')?k:dash(k)),
  set:(s,k,v)=>{if(typeof k!=='string'||k in s||k.startsWith('_'))return Reflect.set(s,k,v);s.setProperty(k.startsWith('--')?k:dash(k),v);return true}})
// A canvas that takes every drawing call and draws nothing; text is as wide as its letters at half the font's size.
function context(canvas){
  const state={font:'10px sans-serif',fillStyle:'#000',strokeStyle:'#000',lineWidth:1,textAlign:'start',textBaseline:'alphabetic',globalAlpha:1,canvas,calls:0}
  const answers={measureText:text=>{const size=Number(/(\d+(?:\.\d+)?)px/.exec(state.font)?.[1]||10),width=String(text).length*size*.5;return{width,actualBoundingBoxAscent:size*.8,actualBoundingBoxDescent:size*.2,actualBoundingBoxLeft:0,actualBoundingBoxRight:width,fontBoundingBoxAscent:size*.8,fontBoundingBoxDescent:size*.2}},
    createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),createPattern:()=>({}),getImageData:(x,y,w,h)=>({width:w,height:h,data:new Uint8ClampedArray(Math.max(0,w*h*4))}),
    getLineDash:()=>[],getTransform:()=>({a:1,b:0,c:0,d:1,e:0,f:0}),isPointInPath:()=>false}
  return new Proxy(state,{get:(s,k)=>k in s?s[k]:answers[k]||(typeof k==='string'?(...a)=>{s.calls++}:undefined),set:(s,k,v)=>{s[k]=v;return true}})
}
const BOOLS={hidden:1,disabled:1,checked:0,selected:0,open:1,required:1,readOnly:1,multiple:1,inert:1,autofocus:1,defer:1,async:1,noValidate:1,download:0}
const STRINGS=['title','lang','dir','role','name','type','alt','rel','target','placeholder','media','content','scope','headers','htmlFor:for','accessKey:accesskey','inputMode:inputmode','enterKeyHint:enterkeyhint','autocomplete','pattern','min','max','step','label','crossOrigin:crossorigin','loading','decoding','download','method','action','slot','nonce','width','height','cols','rows','wrap','srcset','sizes','as','integrity','referrerPolicy:referrerpolicy','ariaLabel:aria-label','ariaHidden:aria-hidden','ariaPressed:aria-pressed','ariaExpanded:aria-expanded','ariaCurrent:aria-current','ariaLive:aria-live','ariaSelected:aria-selected','ariaChecked:aria-checked','ariaDisabled:aria-disabled','ariaBusy:aria-busy']
export class Element extends Node{
  constructor(doc,tag,ns=HTML){super(doc,1);this.namespaceURI=ns;this.localName=ns===HTML?tag.toLowerCase():tag;this._a=new Map();this._style=null;this._value=null;this._checked=null;this._selected=null;this._modal=false
    this.scrollTop=0;this.scrollLeft=0
    const self=this
    this.classList={contains:n=>self._classes().includes(n),toggle(n,on){const has=this.contains(n),want=on===undefined?!has:!!on;if(has!==want)self.className=want?[...self._classes(),n].join(' '):self._classes().filter(x=>x!==n).join(' ');return want},
      add(...ns){for(const n of ns)this.toggle(n,true)},remove(...ns){for(const n of ns)this.toggle(n,false)},replace(a,b){if(!this.contains(a))return false;this.toggle(a,false);this.toggle(b,true);return true},item:i=>self._classes()[i]??null,
      get length(){return self._classes().length},get value(){return self.className},set value(v){self.className=v},toString:()=>self.className,[Symbol.iterator]:()=>self._classes()[Symbol.iterator](),forEach:(f,t)=>self._classes().forEach(f,t)}
    this.dataset=new Proxy({},{get:(_,k)=>typeof k==='string'?self._a.get('data-'+dash(k)):undefined,set:(_,k,v)=>{self.setAttribute('data-'+dash(k),v);return true},has:(_,k)=>self._a.has('data-'+dash(String(k))),
      deleteProperty:(_,k)=>{self.removeAttribute('data-'+dash(String(k)));return true},ownKeys:()=>[...self._a.keys()].filter(k=>k.startsWith('data-')).map(k=>camel(k.slice(5))),getOwnPropertyDescriptor:(_,k)=>self._a.has('data-'+dash(String(k)))?{value:self._a.get('data-'+dash(String(k))),enumerable:true,configurable:true,writable:true}:undefined})
  }
  _changed(){if(this.localName==='select')this._none=false}
  _classes(){const c=this._a.get('class');if(!c)return NONE;if(c!==this._clOf){this._clOf=c;this._cl=c.split(/\s+/).filter(Boolean)}return this._cl}
  _copy(){const e=this.ownerDocument._make(this.localName,this.namespaceURI);for(const [k,v] of this._a)e._a.set(k,v);if(this._style){e.style._read(this._a.get('style'))}e._value=this._value;e._checked=this._checked;e._selected=this._selected;return e}
  get tagName(){return this.namespaceURI===HTML?this.localName.toUpperCase():this.localName} get nodeName(){return this.tagName} get tag(){return this.localName}
  get id(){return this._a.get('id')||''} set id(v){this.setAttribute('id',v)} get className(){return this._a.get('class')||''} set className(v){this.setAttribute('class',v)}
  get attributes(){return[...this._a].map(([name,value])=>({name,value}))} getAttributeNames(){return[...this._a.keys()]}
  getAttribute(k){return this._a.has(k)?this._a.get(k):null} hasAttribute(k){return this._a.has(k)}
  setAttribute(k,v){const text=String(v);if(this._a.get(k)===text)return;this._work();this._a.set(k,text);if(k==='id')this._reshape();if(k==='style'&&this._style)this._style._read(text);this.ownerDocument._note?.(this,k)}
  removeAttribute(k){if(!this._a.has(k))return;this._work();this._a.delete(k);if(k==='id')this._reshape();if(k==='style'&&this._style)this._style._read('');this.ownerDocument._note?.(this,k)}
  toggleAttribute(k,force){const want=force===undefined?!this._a.has(k):!!force;if(want)this.setAttribute(k,'');else this.removeAttribute(k);return want}
  get style(){if(!this._style){this._style=styleOf(this);this._style._read(this._a.get('style'))}return this._style} set style(v){this.style.cssText=v}
  get href(){const h=this._a.get('href');if(h==null)return'';try{return new URL(h,this.ownerDocument.baseURI).href}catch{return h}} set href(v){this.setAttribute('href',v)}
  get src(){const h=this._a.get('src');if(h==null)return'';try{return new URL(h,this.ownerDocument.baseURI).href}catch{return h}} set src(v){this.setAttribute('src',v)}
  get tabIndex(){const t=this._a.get('tabindex');return t!=null?Number(t):/^(a|button|input|select|textarea|summary)$/.test(this.localName)?0:-1} set tabIndex(v){this.setAttribute('tabindex',v)}
  get colSpan(){return Number(this._a.get('colspan')||1)} set colSpan(v){this.setAttribute('colspan',v)} get rowSpan(){return Number(this._a.get('rowspan')||1)} set rowSpan(v){this.setAttribute('rowspan',v)}
  get innerText(){return this.textContent} set innerText(v){this.textContent=v}
  get innerHTML(){return this.childNodes.map(serialize).join('')}
  set innerHTML(html){this._work();this._reshape();for(const c of this.childNodes)c.parentNode=null;this.childNodes=[];parseInto(this,String(html??''));this._changed?.()}
  get outerHTML(){return serialize(this)}
  insertAdjacentHTML(where,html){const f=new Fragment(this.ownerDocument),into=where==='beforebegin'||where==='afterend'?this.parentNode:this;if(!into)return;const box=this.ownerDocument._make(into.nodeType===1?into.localName:'div',into.namespaceURI||HTML);parseInto(box,String(html));for(const c of[...box.childNodes]){c.parentNode=null;f.childNodes.push(c);c.parentNode=f}this._adjacent(where,f)}
  insertAdjacentElement(where,el){this._adjacent(where,el);return el} insertAdjacentText(where,text){this._adjacent(where,this.ownerDocument.createTextNode(text))}
  _adjacent(where,node){if(where==='beforebegin')this.before(node);else if(where==='afterbegin')this.prepend(node);else if(where==='beforeend')this.append(node);else if(where==='afterend')this.after(node);else throw new SyntaxError('insertAdjacent: '+where)}
  matches(sel){const doc=this.ownerDocument,was=doc._scope;doc._scope=this;try{return matchLists(this,parseSelector(sel))}finally{doc._scope=was}}
  closest(sel){const lists=parseSelector(sel);for(let n=this;n&&n.nodeType===1;n=n.parentNode)if(matchLists(n,lists))return n;return null}
  // Form controls.
  get form(){return this.closest('form')} get labels(){return this.id?this.ownerDocument.querySelectorAll(`label[for="${this.id}"]`):[]}
  get options(){return this.localName==='select'||this.localName==='datalist'?this.querySelectorAll('option'):undefined}
  get selectedOptions(){return this.options.filter(o=>o.selected)}
  get selectedIndex(){const o=this.options;if(!o)return undefined;let at=o.findIndex(x=>x._selected===true);if(at<0)at=o.findLastIndex(x=>x._selected===null&&x._a.has('selected'));return at<0&&o.length&&!this._a.has('multiple')?(this._none?-1:0):at}
  set selectedIndex(i){this._none=i<0;this.options.forEach((o,k)=>{o._selected=k===Number(i)})}
  get selected(){if(this.localName!=='option')return undefined;const sel=this.closest('select');return sel?sel.options[sel.selectedIndex]===this:this._selected??this._a.has('selected')}
  set selected(v){const sel=this.closest('select');if(sel&&v&&!sel._a.has('multiple'))sel.options.forEach(o=>{o._selected=o===this});else this._selected=!!v;if(sel&&v)sel._none=false}
  get text(){return this.textContent.replace(/\s+/g,' ').trim()} set text(v){this.textContent=v}
  get index(){return this.closest('select')?.options.indexOf(this)??-1}
  get value(){
    if(this.localName==='select'){const o=this.options[this.selectedIndex];return o?o.value:''}
    if(this.localName==='option')return this._a.has('value')?this._a.get('value'):this.text
    if(this.localName==='textarea')return this._value??this.textContent
    if(this.localName==='input'||this.localName==='button'||this.localName==='output'||this.localName==='data'||this.localName==='li'||this.localName==='meter'||this.localName==='progress')return this._value??this._a.get('value')??(/^(checkbox|radio)$/.test(this._a.get('type')||'')?'on':'')
    return this._value??undefined
  }
  set value(v){
    if(this.localName==='select'){const o=this.options,at=o.findIndex(x=>x.value===String(v));this._none=at<0;o.forEach((x,k)=>{x._selected=k===at});return}
    if(this.localName==='option'){this.setAttribute('value',v);return}
    this._value=v==null?'':String(v)
  }
  get defaultValue(){return this._a.get('value')??''} set defaultValue(v){this.setAttribute('value',v)}
  get checked(){return this.localName==='input'?this._checked??this._a.has('checked'):undefined}
  set checked(v){this._checked=!!v;if(v&&this._a.get('type')==='radio'&&this._a.get('name')){const root=this.closest('form')||this.getRootNode();for(const r of root.querySelectorAll(`input[type="radio"][name="${this._a.get('name')}"]`))if(r!==this)r._checked=false}}
  get defaultChecked(){return this._a.has('checked')} set defaultChecked(v){this.toggleAttribute('checked',!!v)}
  get valueAsNumber(){return Number(this.value)} get willValidate(){return true} checkValidity(){return true} reportValidity(){return true} setCustomValidity(){}
  select(){} setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}
  // Dialogs and details.
  show(){if(this._a.has('open'))return;this.setAttribute('open','')}
  showModal(){if(this._a.has('open'))throw new Error('InvalidStateError: the dialog is already open');if(!this.isConnected)throw new Error('InvalidStateError: the dialog is not on the page');this._modal=true;this.setAttribute('open','');this._before=this.ownerDocument.activeElement
    const first=this.querySelector('[autofocus]')||this.querySelectorAll('button,a[href],input,select,textarea,[tabindex]').find(n=>!n._a.has('disabled')&&!n._a.has('hidden')&&n.tabIndex>=0);(first||this).focus()}
  close(value){if(!this._a.has('open'))return;if(value!==undefined)this.returnValue=String(value);this.removeAttribute('open');const modal=this._modal;this._modal=false;if(modal&&this._before?.isConnected)this._before.focus();this.dispatchEvent(new PageEvent('close'))}
  requestClose(value){const e=new PageEvent('cancel',{cancelable:true});if(this.dispatchEvent(e))this.close(value)}
  showPopover(){this.setAttribute('data-popover-open','')} hidePopover(){this.removeAttribute('data-popover-open')} togglePopover(){this.toggleAttribute('data-popover-open')}
  // What a person does: a click bubbles, then does what the element itself does unless a listener prevented it.
  click(){
    if(this._a.has('disabled'))return
    const box=this.localName==='input'&&/^(checkbox|radio)$/.test(this._a.get('type')||''),was=box?this.checked:null
    if(box)this.checked=this._a.get('type')==='radio'?true:!was
    const event=new PageEvent('click',{bubbles:true,cancelable:true,composed:true,detail:1,button:0,clientX:0,clientY:0,pointerType:'mouse'})
    const go=this.dispatchEvent(event)
    if(!go){if(box)this.checked=was;return}
    if(box){if(this.checked!==was){this.dispatchEvent(new PageEvent('input',{bubbles:true}));this.dispatchEvent(new PageEvent('change',{bubbles:true}))}return}
    for(let n=this;n&&n.nodeType===1;n=n.parentNode){
      if(n.localName==='a'&&n._a.has('href')){this.ownerDocument.defaultView?._follow?.(n);return}
      if(n.localName==='summary'&&n.parentNode?.localName==='details'){const d=n.parentNode;d.toggleAttribute('open');d.dispatchEvent(new PageEvent('toggle'));return}
      if(n.localName==='label'){const to=n._a.get('for')?this.ownerDocument.getElementById(n._a.get('for')):n.querySelector('input,select,textarea,button');if(to&&to!==this&&!to.contains(this)){to.focus?.();if(to.localName==='input'&&/^(checkbox|radio)$/.test(to._a.get('type')||''))to.click()}return}
      if(n.localName==='button'||n.localName==='input'&&/^(submit|image)$/.test(n._a.get('type')||'')){
        const type=n._a.get('type')||'submit',form=n.closest('form');if(!form||type==='button'||type==='reset')return
        const submit=new PageEvent('submit',{bubbles:true,cancelable:true,submitter:n});if(!form.dispatchEvent(submit))return
        if((n._a.get('formmethod')||form._a.get('method'))==='dialog'){form.closest('dialog')?.close(n.value)}else this.ownerDocument.defaultView?._submit?.(form)
        return
      }
    }
  }
  focus(){
    const doc=this.ownerDocument,was=doc.activeElement;if(was===this||!this.isConnected)return
    if(was&&was!==doc.body){was.dispatchEvent(new PageEvent('blur',{relatedTarget:this}));was.dispatchEvent(new PageEvent('focusout',{bubbles:true,relatedTarget:this}))}
    doc.activeElement=this;this.dispatchEvent(new PageEvent('focus',{relatedTarget:was}));this.dispatchEvent(new PageEvent('focusin',{bubbles:true,relatedTarget:was}))
  }
  blur(){const doc=this.ownerDocument;if(doc.activeElement!==this)return;doc.activeElement=doc.body;this.dispatchEvent(new PageEvent('blur'));this.dispatchEvent(new PageEvent('focusout',{bubbles:true}))}
  // No layout: a box is as wide as the page says it is, and nothing has a height.
  get clientWidth(){return this.ownerDocument.width??0} get clientHeight(){return this.ownerDocument.height??0} get offsetWidth(){return this.clientWidth} get offsetHeight(){return this.clientHeight} get offsetTop(){return 0} get offsetLeft(){return 0} get offsetParent(){return this.parentElement}
  get scrollWidth(){return this.clientWidth} get scrollHeight(){return this.clientHeight}
  getBoundingClientRect(){const width=this.clientWidth,height=this.clientHeight;return{x:0,y:0,top:0,left:0,right:width,bottom:height,width,height,toJSON(){return this}}} getClientRects(){return[this.getBoundingClientRect()]}
  scrollIntoView(){} scrollTo(x,y){if(typeof x==='object'){this.scrollTop=x.top??this.scrollTop;this.scrollLeft=x.left??this.scrollLeft}else{this.scrollLeft=x;this.scrollTop=y}} scrollBy(){} scroll(...a){this.scrollTo(...a)}
  setPointerCapture(){} releasePointerCapture(){} hasPointerCapture(){return false} requestFullscreen(){return Promise.resolve()}
  animate(){const a={finished:Promise.resolve(),ready:Promise.resolve(),playState:'finished',currentTime:0,cancel(){},finish(){},play(){},pause(){},reverse(){},addEventListener(){},removeEventListener(){},onfinish:null,oncancel:null,effect:null};this.ownerDocument.animations++;return a}
  getAnimations(){return[]}
  getContext(kind){if(this.localName!=='canvas'||kind!=='2d')return null;return this._context||=context(this)}
  toBlob(done,type='image/png'){const blob=new Blob([`canvas ${this.width}x${this.height}`],{type});this.ownerDocument.defaultView.setTimeout(()=>done(blob),0)}
  toDataURL(type='image/png'){return`data:${type};base64,AAAA`}
  get width(){return Number(this._a.get('width')||(this.localName==='canvas'?300:0))} set width(v){this.setAttribute('width',v)} get height(){return Number(this._a.get('height')||(this.localName==='canvas'?150:0))} set height(v){this.setAttribute('height',v)}
  get complete(){return true} get naturalWidth(){return 0} get naturalHeight(){return 0} decode(){return Promise.reject(new Error('EncodingError: no picture is loaded here'))}
  get content(){if(this.localName==='meta')return this._a.get('content')??'';if(this.localName!=='template')return undefined;return this._content||=new Fragment(this.ownerDocument)} set content(v){this.setAttribute('content',v)}
  get sheet(){return null} get shadowRoot(){return null} get isContentEditable(){return false}
}
for(const [prop,reflect] of Object.entries(BOOLS))if(reflect)Object.defineProperty(Element.prototype,prop,{configurable:true,get(){return this._a.has(prop.toLowerCase())},set(v){this.toggleAttribute(prop.toLowerCase(),!!v)}})
for(const item of STRINGS){const [prop,attr=prop]=item.split(':');if(Object.getOwnPropertyDescriptor(Element.prototype,prop))continue;Object.defineProperty(Element.prototype,prop,{configurable:true,get(){return this._a.get(attr)??''},set(v){this.setAttribute(attr,v)}})}

// ---- the parser and its way back ----
function serialize(n){
  if(n.nodeType===3)return RAW.has(n.parentNode?.localName)?n.data:encode(n.data)
  if(n.nodeType===8)return`<!--${n.data}-->`
  if(n.nodeType!==1)return n.childNodes.map(serialize).join('')
  const attrs=[...n._a].map(([k,v])=>` ${k}="${encode(v,true)}"`).join('')
  return VOID.has(n.localName)?`<${n.localName}${attrs}>`:`<${n.localName}${attrs}>${n.childNodes.map(serialize).join('')}</${n.localName}>`
}
// Tags that close an open one of the same family when they start, as a browser's parser does.
const CLOSES={li:['li'],dt:['dt','dd'],dd:['dt','dd'],tr:['tr','td','th'],td:['td','th'],th:['td','th'],option:['option'],optgroup:['option','optgroup'],thead:['tr','td','th','tbody','tfoot','thead'],tbody:['tr','td','th','tbody','tfoot','thead'],tfoot:['tr','td','th','tbody','tfoot','thead'],
  p:['p']}
const ENDS_P=new Set(['address','article','aside','blockquote','details','div','dl','fieldset','figcaption','figure','footer','form','h1','h2','h3','h4','h5','h6','header','hr','main','nav','ol','p','pre','section','table','ul'])
const BARRIER=new Set(['table','template','html','body','caption','button','dialog','select'])
const STOPS={li:new Set(['ul','ol']),dt:new Set(['dl']),dd:new Set(['dl']),tr:new Set(['table','tbody','thead','tfoot']),td:new Set(['tr','table']),th:new Set(['tr','table']),option:new Set(['select']),optgroup:new Set(['select']),thead:new Set(['table']),tbody:new Set(['table']),tfoot:new Set(['table']),p:new Set(['td','th','li','dd','dt'])}
export function parseInto(root,html,{whole=false}={}){
  const doc=root.nodeType===9?root:root.ownerDocument,stack=[root]
  const token=/<!--([\s\S]*?)-->|<!doctype[^>]*>|<\/([a-z][\w:-]*)\s*>|<([a-z][\w:-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*(\/?)>|([^<]+|<)/gi
  let m
  const add=node=>{const top=stack.at(-1);node.parentNode=top;top.childNodes.push(node)}
  while((m=token.exec(html))){
    const top=stack.at(-1)
    if(m[1]!==undefined){add(new Text(doc,m[1],8));continue}
    if(m[2]){
      const tag=m[2].toLowerCase(),at=stack.findLastIndex((n,i)=>i>0&&n.localName?.toLowerCase()===tag);
      if(at>0)stack.length=at;else if(tag==='p'){add(doc._make('p'))}
      continue
    }
    if(m[3]){
      let tag=m[3];const lower=tag.toLowerCase(),inSvg=top.namespaceURI===SVG&&top.localName!=='foreignObject'||lower==='svg',ns=inSvg?SVG:HTML
      if(ns===HTML){
        tag=lower
        if(whole&&(tag==='html'||tag==='head'||tag==='body')){const el=tag==='html'?doc.documentElement:tag==='head'?doc.head:doc.body;for(const a of attrsOf(m[4]))el._a.set(a[0],a[1]);stack.length=1;stack.push(el);continue}
        const closes=CLOSES[tag]||(ENDS_P.has(tag)?['p']:null),stops=STOPS[tag]||BARRIER
        if(closes){let cut=0;for(let i=stack.length-1;i>0;i--){const have=stack[i].localName;if(closes.includes(have))cut=i;else if(stops.has(have)||BARRIER.has(have))break}if(cut)stack.length=cut}
        // A row put straight into a table gets the body a browser would make for it.
        if(tag==='tr'&&stack.at(-1).localName==='table'){const body=doc._make('tbody');add(body);stack.push(body)}
      }
      const el=doc._make(tag,ns)
      for(const a of attrsOf(m[4]))if(!el._a.has(a[0]))el._a.set(ns===HTML?a[0].toLowerCase():a[0],a[1])
      add(el)
      if(ns===HTML&&RAW.has(tag)){const end=new RegExp(`</${tag}\\s*>`,'i').exec(html.slice(token.lastIndex)),stop=end?token.lastIndex+end.index:html.length,text=html.slice(token.lastIndex,stop);if(text){const t=new Text(doc,tag==='textarea'||tag==='title'?decode(text):text);t.parentNode=el;el.childNodes.push(t)}token.lastIndex=end?stop+end[0].length:html.length;continue}
      if(!(ns===HTML&&VOID.has(tag))&&!(ns===SVG&&m[5]))stack.push(el)
      continue
    }
    if(m[6]!==undefined){
      const text=decode(m[6])
      // Between the parts of a table, a list of options or the page's own frame, white space is not kept.
      if(!/\S/.test(text)&&(/^(table|tbody|thead|tfoot|tr|select|optgroup|colgroup|html|head)$/.test(top.localName)||top.nodeType===9))continue
      const last=top.childNodes.at(-1);if(last?.nodeType===3)last._data+=text;else add(new Text(doc,text))
    }
  }
}
function attrsOf(text){const out=[];for(const a of(text||'').matchAll(/([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g))out.push([a[1],decode(a[2]??a[3]??a[4]??'')]);return out}

// ---- the document ----
export class Document extends Node{
  constructor(base='https://example.test/'){super(null,9);this._ids=new Map();this._shape=0;this._idsAt=-1;this.work=0;this.animations=0;this.width=412;this.baseURI=base;this.visibilityState='visible';this.readyState='loading';this.onproblem=null;this._scope=null;this._title=null
    this.documentElement=this._make('html');this.documentElement.parentNode=this;this.childNodes.push(this.documentElement)
    this.head=this._make('head');this.body=this._make('body');this.documentElement.append(this.head,this.body);this.activeElement=this.body
    this.implementation={createHTMLDocument:title=>{const d=new Document(base);d.inert=true;if(title!=null)d.title=String(title);return d}}
    this.fonts={ready:Promise.resolve(),load:()=>Promise.resolve([]),check:()=>true,add(){},delete(){},has:()=>false,forEach(){},addEventListener(){},removeEventListener(){},status:'loaded',size:0}
    this.work=0
  }
  get isConnected(){return true} _parents(){return this._view?[this._view]:[]} get nodeName(){return'#document'} get defaultView(){return this._view??null} get hidden(){return this.visibilityState!=='visible'}
  get title(){return this.head.querySelector('title')?.textContent??''} set title(v){let t=this.head.querySelector('title');if(!t){t=this._make('title');this.head.append(t)}t.textContent=v}
  get location(){return this._view?.location} get URL(){return this._view?.location.href??this.baseURI} get documentURI(){return this.URL} get referrer(){return''} get cookie(){return''} set cookie(v){} get scrollingElement(){return this.documentElement}
  get forms(){return this.querySelectorAll('form')} get images(){return this.querySelectorAll('img')} get links(){return this.querySelectorAll('a[href]')} get scripts(){return this.querySelectorAll('script')} get styleSheets(){return[]} get currentScript(){return null}
  _doc(){return this} _work(){this.work++}
  _make(tag,ns=HTML){return new Element(this,tag,ns)}
  createElement(tag){return this._make(String(tag).toLowerCase())} createElementNS(ns,tag){return this._make(ns===HTML?String(tag).toLowerCase():String(tag),ns||HTML)}
  createTextNode(text){return new Text(this,text)} createComment(text){return new Text(this,text,8)} createDocumentFragment(){return new Fragment(this)}
  createEvent(){return new PageCustomEvent('')} createRange(){return{setStart(){},setEnd(){},selectNodeContents(){},collapse(){},getBoundingClientRect:()=>({x:0,y:0,width:0,height:0,top:0,left:0,right:0,bottom:0}),createContextualFragment:html=>{const f=new Fragment(this),box=this._make('div');parseInto(box,html);f.append(...box.childNodes);return f}}}
  // Asked for constantly, so the ids are kept in a list of their own, made again (one walk) only after the page's structure
  // or an id changed. Writes of text and of other attributes leave it alone.
  getElementById(id){
    const known=this._ids.get(id);if(known&&this._idsAt===this._shape)return known
    if(this._idsAt!==this._shape){this._ids.clear();const walk=n=>{for(const c of n.childNodes)if(c.nodeType===1){const own=c._a.get('id');if(own&&!this._ids.has(own))this._ids.set(own,c);walk(c)}};walk(this);this._idsAt=this._shape}
    return this._ids.get(id)??null
  }
  getElementsByName(name){return this.querySelectorAll(`[name="${name}"]`)}
  hasFocus(){return true} elementFromPoint(){return null} elementsFromPoint(){return[]} getSelection(){return{removeAllRanges(){},addRange(){},toString:()=>'',rangeCount:0}} execCommand(){return false}
  write(){throw new Error('document.write is not for this page')} open(){} close(){}
  startViewTransition(run){run?.();return{finished:Promise.resolve(),ready:Promise.resolve(),updateCallbackDone:Promise.resolve(),skipTransition(){}}}
}
export function parsePage(html,base){const doc=new Document(base);parseInto(doc,html,{whole:true});
  // What a page's own markup put before <body> belongs in the head, and what follows it in the body.
  for(const n of[...doc.childNodes])if(n!==doc.documentElement){doc.childNodes.splice(doc.childNodes.indexOf(n),1);n.parentNode=null;if(n.nodeType===1)(/^(meta|title|link|style|script|base)$/.test(n.localName)?doc.head:doc.body).append(n)}
  doc.work=0;return doc}
export {Text,Fragment,Target,HTML,SVG,serialize,parseSelector,matchLists}
