// The football: the mark that stands for each of the four, with the name on the leather. One drawing for the whole page, kept
// once as symbols (sheet, below) and used wherever a ball is shown. It is our own drawing and carries no team's or league's
// mark. football.css sizes and colours it: --fb is the ball's length, and everything on it follows from that.
// A ball is leather while its entry is in it and a pencil drawing of itself once it is out: both are in every ball, one over
// the other, and the sheet shows the one that is true, so a ball can turn from one into the other where it lies.
import {gothicWidth} from './parts.js?v=2'
// Height over length, how large the letters are for a ball of a given length, and how much of the ball a name may fill
// before its letters get smaller: a name is always whole. BELLY is the room between the two stripes. A name that would be
// under LEAST pixels there is written on a ball without stripes, which leaves it WIDE.
export const RATIO=.58,LETTER=.172,BELLY=.6,WIDE=.74,LEAST=13
const TRACK=.02,HOME=92
// How wide a name is, in letters' sizes.
export const nameUnits=name=>gothicWidth(name,1,TRACK)
// Where the reader's phone draws letters smaller than asked (scale under 1), a ball is made a little smaller with them, by
// half as much, so the picture keeps its proportions; the name on it is the message and stays as large as it was designed.
export const lean=scale=>scale<1?(1+Math.max(scale,.5))/2:1
// The letters on a ball of this length (px). scale: how large the reader's browser draws letters against what it is asked
// for (1 on most phones), so that what is counted here is what is seen. share: the letters' size as a share of the length, as the sheet
// wants it. plain: the name needs the stripes' room. Never larger than the ball's own letters by more than a third, and on
// a small ball never under LEAST while the name has room. On a ball made smaller for small letters the name is as large
// as on the ball it was designed for, while it has room.
export function lettering(name,length=HOME,scale=1){
  const units=nameUnits(name)||1,most=Math.max(LEAST,LETTER*length*(scale<1?1/lean(scale):Math.min(scale,4/3))),striped=Math.min(most,BELLY*length/units),plain=striped<LEAST
  const size=plain?Math.min(most,WIDE*length/units):striped
  return{size,plain,share:Math.round(size/(length*scale)*1e4)/1e4}
}
// How large the reader's browser draws letters, as the field on Home last measured it (football-field.js); 1 until it has.
let seen=1
export const drawnAt=scale=>{if(scale>0)seen=scale;return seen}
// The size of the letters on a ball, in shares of its length.
export const letters=name=>lettering(name).share
const SVG='http://www.w3.org/2000/svg'
const SHAPE='M0 29A57.6 57.6 0 0 1 100 29A57.6 57.6 0 0 1 0 29Z'
// The laces: a bar along the seam and five stitches across it. Drawn twice, once as its own thin shadow.
const LACE='M31.5 17.2A98.7 98.7 0 0 1 68.5 17.2M31.5 12.9V21.5M40.7 11.6V20.2M50 11.1V19.7M59.3 11.6V20.2M68.5 12.9V21.5'
const STRIPES='M16.6 4Q11.9 29 16.6 54M83.4 4Q88.1 29 83.4 54',SEAM='M0 29A98.7 98.7 0 0 1 100 29'
// The symbols, put into the page once. Their box takes no room and is never display:none: browsers paint nothing with a
// gradient that stands in a box which is not drawn, and the leather is one. Leather: light from above and a little to the left, a darker underside and rim. The
// colours of the marks are the ball's own (--fb-mark and the rest, football.css), which a symbol takes from where it is used.
export function sheet(doc=document){
  if(doc.getElementById('fb-sheet'))return
  const box=doc.createElement('div');box.setAttribute('id','fb-sheet');box.className='fb-sheet';box.setAttribute('aria-hidden','true')
  box.innerHTML='<svg xmlns="'+SVG+'" width="0" height="0" aria-hidden="true"><defs>'
    +'<radialGradient id="fb-leather" cx=".44" cy=".16" r=".9"><stop offset="0" stop-color="#b0652f"/><stop offset=".34" stop-color="#8a4a22"/><stop offset=".72" stop-color="#6a3618"/><stop offset="1" stop-color="#3b1c0b"/></radialGradient>'
    +'<linearGradient id="fb-under" x1="0" y1="0" x2="0" y2="1"><stop offset=".5" stop-color="#1c0c04" stop-opacity="0"/><stop offset="1" stop-color="#1c0c04" stop-opacity=".5"/></linearGradient>'
    +'<radialGradient id="fb-light" cx=".42" cy=".2" r=".5" gradientTransform="matrix(1 0 0 .36 0 .13)"><stop offset="0" stop-color="#ffd9a8" stop-opacity=".3"/><stop offset="1" stop-color="#ffd9a8" stop-opacity="0"/></radialGradient>'
    +'<clipPath id="fb-clip"><path d="'+SHAPE+'"/></clipPath>'
    +'<symbol id="fb-ball" viewBox="0 0 100 58"><path class="fb-skin" d="'+SHAPE+'"/><g clip-path="url(#fb-clip)" fill="none"><path fill="url(#fb-under)" d="M0 0H100V58H0Z"/><path fill="url(#fb-light)" d="M0 0H100V58H0Z"/><path class="fb-seam" d="'+SEAM+'"/><path class="fb-rim" d="'+SHAPE+'"/><path class="fb-stripe" d="'+STRIPES+'"/></g>'
    +'<path class="fb-lace-shade" fill="none" transform="translate(0 .9)" d="'+LACE+'"/><path class="fb-lace" fill="none" d="'+LACE+'"/></symbol>'
    +'<symbol id="fb-pencil" viewBox="0 0 100 58" overflow="visible"><path class="fb-paper" d="'+SHAPE+'"/><g clip-path="url(#fb-clip)" fill="none"><path class="fb-faint fb-stripe" d="'+STRIPES+'"/><path class="fb-line" d="'+SEAM+'"/></g>'
    +'<path class="fb-faint" fill="none" d="'+LACE+'"/><path class="fb-edge" fill="none" d="'+SHAPE+'"/></symbol></defs></svg>'
  doc.body.append(box)
}
const draw=(doc,tag)=>doc.createElementNS?.(SVG,tag)??doc.createElement(tag)
function art(doc){
  const svg=draw(doc,'svg');svg.setAttribute('viewBox','0 0 100 58');svg.setAttribute('aria-hidden','true')
  for(const id of ['fb-ball','fb-pencil']){const use=draw(doc,'use');use.setAttribute('href','#'+id);svg.append(use)}
  return svg
}
// tone: '' (in it), 'out' (it can no longer be first), 'gold' (first place).
export function ball(name,tone='',doc=document){
  sheet(doc)
  const node=doc.createElement('b'),word=doc.createElement('span')
  node.className='fb'+(tone?' is-'+tone:'');word.className='fb-name'
  node.append(art(doc),word);nameBall(node,name)
  return node
}
// Write a name on a ball that is already on the page. length and scale: as lettering takes them, where the ball is not the
// size the sheet gives it.
export function nameBall(node,name,length=HOME,scale=1){
  const word=node.lastElementChild??node.children[1],text=String(name??''),how=lettering(text,length,scale),mark=text+'|'+how.share+'|'+how.plain
  if(node.fbName===mark)return node
  node.fbName=mark
  if(word.textContent!==text)word.textContent=text
  node.style.setProperty('--fb-l',how.share);node.classList?.toggle('is-plain',how.plain)
  return node
}
// Where there is no room for a ball with a name on it (a grid's heads, a row of needs): a small ball beside the name.
export function mark(name,tone='',doc=document){
  sheet(doc)
  const node=doc.createElement('b'),word=doc.createElement('span')
  node.className='fb-mark'+(tone?' is-'+tone:'')
  word.textContent=String(name??'');node.append(art(doc),word)
  return node
}
