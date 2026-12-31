// What moves on the screens beside the race, and how. Four small motions, each said once and over by itself:
//   roll    a score that changed comes up into its place, and a stroke stands under it for two seconds (its part is "cue")
//   travel  a row whose place in a list changed goes from the old place to the new one
//   glide   a plate in What if's lanes goes to its new column
//   settle  the gold mark of first place is set down once when first place passes
// Each is one animation of the Web Animations API on transform and opacity alone. So nothing is laid out for it, no style is
// written on an element and none is left behind, nothing is shifted, and no press waits for it: the page under it is already
// the new page. Nothing moves unless motion is welcome (the device does not ask for less), the page is in sight, and the
// draw was not the opening of a screen (a tab change is the short fade of the sheet and nothing more: hush). A draw that
// changes no place asks nothing of the page (changed), and a list is measured only once a place in it really changed.
export const EASE='cubic-bezier(.2,.7,.2,1)'
export const MOTIONS={
  roll:{duration:350,easing:EASE,frames:()=>[{opacity:0,transform:'translateY(45%)'},{opacity:1,transform:'none'}]},
  cue:{duration:2400,easing:'linear',pseudo:'::after',frames:()=>[{opacity:1,transform:'scaleX(0)'},{opacity:1,transform:'none',offset:.15},{opacity:1,transform:'none',offset:.85},{opacity:0,transform:'none'}]},
  travel:{duration:500,easing:EASE,frames:(dx,dy)=>[{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'none'}]},
  glide:{duration:500,easing:EASE,frames:(dx,dy)=>[{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'none'}]},
  settle:{duration:600,easing:EASE,frames:()=>[{transform:'scale(1.2)'},{transform:'none'}]}
}

// A draw that opens a screen moves nothing: whatever is called inside hush() finds motion unwelcome.
let hushed=0
export function hush(fn){hushed++;try{return fn()}finally{hushed--}}

// Motion is welcome for this element: it can be animated, its page is in sight, the device does not ask for less motion,
// and nothing has hushed it. Asked before anything is measured or started.
export function welcome(node){
  if(hushed||typeof node?.animate!=='function')return false
  const doc=node.ownerDocument,view=doc?.defaultView
  if(!doc||doc.hidden===true||doc.visibilityState==='hidden'||typeof view?.matchMedia!=='function')return false
  return view.matchMedia('(prefers-reduced-motion: reduce)').matches!==true
}

// Drawn and inside the window: what is scrolled away or on a screen that is not open is not moved.
export function inSight(node){
  const r=node?.getBoundingClientRect?.(),high=node?.ownerDocument?.defaultView?.innerHeight||0
  return!!r&&r.width>0&&r.bottom>0&&r.top<high
}
// One motion on one element, once, if it is in sight (placed: the caller has measured that already). A motion of the same
// kind still running on it is ended first. The stroke under a score is drawn on the element's ::after; a browser that
// cannot animate that gets no stroke.
const running=new WeakMap()
export function play(node,kind,dx=0,dy=0,placed=false){
  const motion=MOTIONS[kind]
  if(!motion||!welcome(node)||!placed&&!inSight(node))return null
  let mine=running.get(node);if(!mine)running.set(node,mine={})
  mine[kind]?.cancel?.()
  let made=null
  try{made=node.animate(motion.frames(dx,dy),{duration:motion.duration,easing:motion.easing,...(motion.pseudo?{pseudoElement:motion.pseudo}:{})})}catch{made=null}
  if(made&&motion.pseudo&&made.effect?.pseudoElement!==motion.pseudo){made.cancel?.();made=null}
  mine[kind]=made
  return made
}
// A score that changed: the new number comes up into its place, with the stroke under it.
export function roll(node){const made=play(node,'roll');if(made)play(node,'cue',0,0,true);return made}

// Whether this box showed something else in this slot the last time it was drawn, within the same scope (the week on screen).
// The first drawing, and the first of another week, have nothing to move from. Always remembers what it was told.
const memory=new WeakMap()
export function changed(box,slot,print,scope=''){
  let slots=memory.get(box);if(!slots)memory.set(box,slots={})
  const was=slots[slot];slots[slot]={print,scope}
  return!!was&&was.scope===scope&&was.print!==print
}

// First, last, invert, play. takeoff(nodes) notes where each element stands; the function it answers is called once the
// page has been changed, and sends every element that now stands elsewhere from its old place to its new one: up or down for
// a row (travel), sideways for a plate (glide). Only what was on the page and is in sight before or after moves; a long list
// is not measured beyond two screens down. Answers null, having measured nothing, when motion is not welcome.
export function takeoff(nodes,kind='travel'){
  const list=[...nodes]
  if(!list.length||!welcome(list[0]))return null
  const high=list[0].ownerDocument.defaultView.innerHeight||0,seen=r=>r.width>0&&r.bottom>0&&r.top<high,was=[]
  for(const node of list){
    const r=node.getBoundingClientRect()
    if(kind==='travel'&&r.top>2*high)break
    was.push([node,r.left,r.top,r.width>0,seen(r)])
  }
  return()=>{
    let moved=0
    for(const [node,left,top,drawn,inSight] of was){
      if(!drawn||node.isConnected===false)continue
      const mine=running.get(node);mine?.[kind]?.cancel?.()
      const r=node.getBoundingClientRect(),dx=kind==='glide'?Math.round((left-r.left)*10)/10:0,dy=kind==='travel'?Math.round((top-r.top)*10)/10:0
      if(!dx&&!dy||!(r.width>0)||!(inSight||seen(r)))continue
      if(play(node,kind,dx,dy,true))moved++
    }
    return moved
  }
}
