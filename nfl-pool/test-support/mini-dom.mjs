// A small stand-in for a page, for the screens' tests: enough of the DOM for parts.js and the screen modules to build, fill,
// move and hide their nodes, and to read back what a visitor would see. pageFrom(html) parses index.html itself, so a screen is
// tested on the markup the page really ships. Not a browser: no layout, no styles, no network. What is counted (doc.work) is
// every write that would touch a real page, so a test can say "this refresh did no DOM work".
const VOID=new Set(['meta','link','br','img','input','hr','source','path'])
class El{
  constructor(doc,tag){Object.assign(this,{ownerDocument:doc,tagName:tag.toUpperCase(),tag,children:[],parentNode:null,attrs:new Map(),text:'',style:{},listeners:{},value:'',selectedIndex:0})
    const self=this
    // A style keeps what is written to it by name; a custom property is written and read by these two, as on a page.
    Object.defineProperties(this.style,{setProperty:{value(k,v){if(v==null||v==='')delete this[k];else this[k]=String(v);self.ownerDocument.work++}},getPropertyValue:{value(k){return this[k]??''}}})
    this.classList={contains:n=>self.className.split(/\s+/).includes(n),toggle(n,on){const has=this.contains(n),want=on===undefined?!has:!!on;if(has!==want)self.className=want?(self.className+' '+n).trim():self.className.split(/\s+/).filter(x=>x!==n).join(' ');return want},add(n){this.toggle(n,true)},remove(n){this.toggle(n,false)}}
    this.dataset=new Proxy({},{get:(_,k)=>typeof k==='string'?self.attrs.get('data-'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())):undefined,set:(_,k,v)=>{self.setAttribute('data-'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),v);return true},has:(_,k)=>self.attrs.has('data-'+String(k).replace(/[A-Z]/g,c=>'-'+c.toLowerCase()))})}
  get id(){return this.attrs.get('id')||''} set id(v){this.setAttribute('id',v)} get className(){return this.attrs.get('class')||''} set className(v){this.setAttribute('class',v)}
  get hidden(){return this.attrs.has('hidden')} set hidden(v){if(!!v===this.hidden)return;this.ownerDocument.work++;if(v)this.attrs.set('hidden','');else this.attrs.delete('hidden')}
  get href(){return this.attrs.get('href')||''} set href(v){this.setAttribute('href',v)} get type(){return this.attrs.get('type')||''} set type(v){this.setAttribute('type',v)}
  get scope(){return this.attrs.get('scope')||''} set scope(v){this.setAttribute('scope',v)} get disabled(){return this.attrs.has('disabled')} set disabled(v){if(v)this.attrs.set('disabled','');else this.attrs.delete('disabled')}
  setAttribute(k,v){this.ownerDocument.work++;this.attrs.set(k,String(v))} getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null} hasAttribute(k){return this.attrs.has(k)} removeAttribute(k){this.ownerDocument.work++;this.attrs.delete(k)}
  get textContent(){return this.children.length?this.children.map(c=>c.textContent).join(''):this.text} set textContent(v){this.ownerDocument.work++;for(const c of this.children)c.parentNode=null;this.children=[];this.text=String(v)}
  get firstElementChild(){return this.children[0]??null} get firstChild(){return this.children[0]??null} get lastChild(){return this.children.at(-1)??null} get lastElementChild(){return this.children.at(-1)??null}
  get nextElementSibling(){const list=this.parentNode?.children??[];return list[list.indexOf(this)+1]??null} get nextSibling(){return this.nextElementSibling}
  get isConnected(){return this===this.ownerDocument.documentElement||!!this.parentNode?.isConnected} get clientWidth(){return this.ownerDocument.width??0}
  contains(n){for(;n;n=n.parentNode)if(n===this)return true;return false}
  insertBefore(node,next){this.ownerDocument.work++;node.remove(true);const at=next?this.children.indexOf(next):this.children.length;this.children.splice(at<0?this.children.length:at,0,node);node.parentNode=this;return node}
  // A space between two boxes is not a box: it is not kept here (the whole-page run keeps it). Any other loose text is refused.
  append(...nodes){for(const n of nodes){if(typeof n==='string'){if(n.trim())throw new Error('mini-dom: loose text is not supported: '+n);continue}this.insertBefore(n,null)}} appendChild(n){return this.insertBefore(n,null)}
  remove(quiet){const list=this.parentNode?.children;if(list){if(!quiet)this.ownerDocument.work++;list.splice(list.indexOf(this),1)}this.parentNode=null}
  replaceChildren(...nodes){this.ownerDocument.work++;for(const c of this.children)c.parentNode=null;this.children=[];this.text='';this.append(...nodes)}
  addEventListener(type,fn){(this.listeners[type]||=[]).push(fn)} dispatchEvent(event){event.target??=this;for(const fn of this.listeners[event.type]||[])fn(event);return true}
  click(){const event={type:'click',target:this,preventDefault(){}};for(let n=this;n;n=n.parentNode)for(const fn of n.listeners.click||[])fn(event);for(const fn of this.ownerDocument.listeners.click||[])fn(event)}
  focus(){this.ownerDocument.activeElement=this} closest(sel){for(let n=this;n;n=n.parentNode)if(n.matches?.(sel))return n;return null}
  // Selectors: a tag, classes, an id and attributes, joined by spaces for "inside", and by commas for "or". Nothing more.
  is(one){
    const m=/^([a-z0-9]+)?((?:[.#][\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/i.exec(one);if(!m)throw new Error('mini-dom: selector not supported: '+one)
    if(m[1]&&m[1].toLowerCase()!==this.tag)return false
    return[...m[2].matchAll(/\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g)].every(([,cls,id,attr,value])=>cls?this.classList.contains(cls):id?this.id===id:this.attrs.has(attr)&&(value===undefined||this.attrs.get(attr)===value))}
  matches(sel){return sel.split(',').some(list=>{
    const parts=list.trim().split(/\s+/);if(!this.is(parts.pop()))return false
    let up=this.parentNode
    while(parts.length){const want=parts.pop();while(up&&!up.is(want))up=up.parentNode;if(!up)return false;up=up.parentNode}
    return true})}
  querySelectorAll(sel,out=[]){for(const c of this.children){if(c.matches(sel))out.push(c);c.querySelectorAll(sel,out)}return out} querySelector(sel){return this.querySelectorAll(sel)[0]??null}
  // What a visitor could read of this node: its text, with nothing that is hidden.
  // The word joiner that keeps a record on one line (U+2060) is not seen, so it is not read here either.
  get seen(){if(this.hidden||this.attrs.has('data-dash-off'))return'';return(this.children.length?this.children.map(c=>c.seen).filter(Boolean).join(' '):this.text.replaceAll('\u2060','')).replace(/\s+/g,' ').trim()}
}
export function makeDocument(){
  const doc={work:0,listeners:{},activeElement:null,visibilityState:'visible',width:380,createElement:tag=>new El(doc,tag),
    addEventListener(type,fn){(doc.listeners[type]||=[]).push(fn)},dispatchEvent(event){for(const fn of[...(doc.listeners[event.type]||[])])fn(event);return true},
    getElementById:id=>doc.documentElement.querySelector('#'+id),querySelector:sel=>doc.documentElement.querySelector(sel),querySelectorAll:sel=>doc.documentElement.querySelectorAll(sel)}
  doc.documentElement=new El(doc,'html');doc.body=doc.documentElement
  return doc
}
// The page's own markup, parsed: tags, attributes and text. Scripts and styles are left out.
export function pageFrom(html){
  const doc=makeDocument(),stack=[doc.documentElement],token=/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>|<!doctype[^>]*>|<\/([a-z0-9]+)>|<([a-z0-9]+)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/gi
  const plain=s=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&#39;/g,"'").replace(/&quot;/g,'"')
  for(const m of html.matchAll(token)){
    const top=stack.at(-1)
    if(m[2]){while(stack.length>1&&stack.at(-1).tag!==m[2].toLowerCase())stack.pop();if(stack.length>1)stack.pop()}
    else if(m[3]){
      const node=new El(doc,m[3].toLowerCase())
      for(const a of m[4].matchAll(/([\w:-]+)(?:="([^"]*)")?/g))node.attrs.set(a[1],plain(a[2]??''))
      if(node.tag==='body'){for(const [k,v] of node.attrs)doc.documentElement.attrs.set(k,v);continue}
      if(['html','head'].includes(node.tag))continue
      top.children.push(node);node.parentNode=top
      if(!VOID.has(node.tag))stack.push(node)
    }else if(m[5]&&m[5].trim()){
      // Text beside elements is kept as a node of its own, so reading the parent gives both in order.
      if(top.children.length||/[^\s]/.test(top.text)&&false){const t=new El(doc,'#text');t.text=plain(m[5]);top.children.push(t);t.parentNode=top}
      else top.text+=plain(m[5])
    }
  }
  // An element that got text first and children after keeps its text as its first child.
  const fix=node=>{if(node.children.length&&node.text){const t=new El(doc,'#text');t.text=node.text;node.text='';node.children.unshift(t);t.parentNode=node}node.children.forEach(fix)}
  fix(doc.documentElement);doc.work=0
  return doc
}
