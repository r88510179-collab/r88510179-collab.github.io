// How it works, in plain answers, and the short tour the first time the app is opened on one of its five tabs.
// Every answer is held to the code by screens-info.test.mjs (the tiebreak, a tied game, a missing pick, a game called off,
// how often scores are looked for): change the rule and the sentence has to change with it. Nothing here grades, ranks or
// fetches. One thing is stored: that the tour was seen (TOUR_KEY), read and written so that a browser which refuses storage
// neither breaks nor shows the tour again and again.
import {el,set,show,attr,ball,mark,screen,currentView} from './parts.js?v=2'
import {nameBall,drawnAt} from './football.js?v=1'
import {shortName} from './scene.js?v=3'

// ---- How it works: a heading and one to three sentences each.
export const ANSWERS=[
  {id:'field',title:'The field',text:'The app opens on Home, and Home is a football field. The gold end zone is first place, each line back from it is one more win behind, and your four are the footballs.'},
  {id:'onfield',title:'On the field',text:'The chalk over a football says which team it needs. A football that can no longer be first lies on the bench under the field. Tap a football for its place and record, and press Pause to hold the field still.'},
  {id:'places',title:'Places',text:'Entries are ranked by wins, and with the same wins the one with fewer losses comes first. Entries that are still level share a place, so you may read tied 5th, and the place after them skips ahead.'},
  {id:'behind',title:'Wins behind',text:'2 back means two wins fewer than first place as things stand, and on the field it is the second line from the end zone. Level on wins means the same wins as first place, with the losses or the tiebreak putting somebody else in front.'},
  {id:'tiebreak',title:'The tiebreak',text:'Every entry guesses the total points of the week\u2019s tiebreak game. Among entries level on wins and losses the guess closest to the real total comes first, and it makes no difference whether it is over or under. Guesses that are equally close share the place, and an entry without a guess comes after every entry with one.'},
  {id:'live',title:'While games are on',text:'A game being played counts as it stands: the side in front has the win for now, and a game that is level counts for nobody yet. Footballs move as the scores do. Only final NFL results are official.'},
  {id:'first',title:'Can still finish first',text:'It means the games still to be decided can end in a way that puts that entry in first place. Can\u2019t reach first means no ending does. While scores are old or a game is on hold the app says neither.'},
  {id:'tie',title:'A tied NFL game',text:'A game that ends tied is a loss for both sides.'},
  {id:'nopick',title:'A game without a pick',text:'A game with no pick counts as a loss once it has a winner. An entry that sent in nothing at all is listed, and it can never be first.'},
  {id:'void',title:'A game called off or on hold',text:'A game the organizer calls off counts for nobody, neither as a win nor as a loss, and if it was the tiebreak game there is no tiebreak that week. A game on hold is not counted until the organizer has ruled.'},
  {id:'numbers',title:'Field numbers',text:'Only your four are shown by name. Every other entry is a number such as field-0147. The numbers are dealt new every week, so the same number is somebody else next week.'},
  {id:'scores',title:'Where scores come from',text:'Scores come from ESPN. While the app is open it looks for new ones every 10 seconds, and the line at the top says how old they are. When they can\u2019t be checked the app says so and shows nothing as live.'},
  {id:'alerts',title:'Alerts',text:'Pool alerts tell you when the organizer publishes or corrects the week\u2019s picks. Phone alerts bring the same news to your phone as a notification, with no names, picks or standings in it.'},
  {id:'stored',title:'What is stored on this phone',text:'Nobody signs in. This phone keeps the choices you make here, such as light or dark, how Home is set up and which alerts you have seen, and that you have seen the tour. Turning phone alerts on registers this phone with the alert service, and turning them off deletes that.'}]

// ---- The tour: four cards. picture names one of the small drawings below.
export const TOUR=[
  {picture:'field',title:'The field',text:'The app opens on Home, a football field. The gold end zone is first place, and each line back from it is one more win behind.'},
  {picture:'bench',title:'Your four',text:'Each of your four is a football. It moves when a score changes, and one that can no longer be first goes to the bench.'},
  {picture:'chalk',title:'What they need',text:'The chalk over a football says which team it needs. Tap a football for its place and record, and press Pause to hold the field still.'},
  {picture:'picks',title:'Standings, Picks and More',text:'Standings has every entry and the tiebreak, and Picks shows every pick side by side. Everything else is under More, the last of the tabs.'}]
export const TOUR_KEY='poolcenter.tour.v1'
export const MAIN_VIEWS=['home','standings','games','picks','more']

// Whether the tour may open by itself: only when storage can be read, says it was not seen, and takes the mark that it now
// has been. A browser that refuses any of the three never gets the tour by itself (it could not remember it, and would show
// it on every visit); "Show me around again" still works there. The mark is written before the tour opens, so closing the
// page halfway does not bring it back.
export function tourDue(storage){
  try{
    const s=storage===undefined?globalThis.localStorage:storage
    if(!s||s.getItem(TOUR_KEY)!==null)return false
    s.setItem(TOUR_KEY,'1')
    return s.getItem(TOUR_KEY)==='1'
  }catch{return false}
}
// When it may: a week is on screen, one of the five tabs is, nothing else is open over the page, and the page is looked at.
// A link that opens a screen under a tab (What if, the sheet) is therefore never covered.
export function tourFits({scene,view,open=false,visible=true}){return!!scene&&MAIN_VIEWS.includes(view)&&!open&&visible}

// The drawings: a few of the app's own parts, with the four's names on the footballs, and bars where numbers would be, so
// that nothing in a picture can be read as a real place or score. Hidden from screen readers: the sentence says it.
// A football there is LONG px (screens.css), and its name is written for that length, so it is as easy to read as on the field.
export const LONG=70
function picture(kind,names){
  const box=el('div','sc-tour-pic is-'+kind),four=(names.length?names.slice(0,4):['One','Two','Three','Four']).map(shortName)
  box.setAttribute('aria-hidden','true')
  // A line of the field with the footballs that lie on it.
  const yard=(list,tone='')=>{const line=el('span','sc-tour-yard');for(const name of list)line.append(nameBall(ball(name,tone),name,LONG,drawnAt()));return line}
  if(kind==='field'){
    const turf=el('span','sc-tour-turf');turf.append(yard(four.slice(0,2)),yard(four.slice(2)))
    box.append(el('b','sc-tour-zone','First place'),turf)
  }else if(kind==='bench'){
    const turf=el('span','sc-tour-turf'),bench=yard(four.slice(2),'out');bench.className='sc-tour-yard sc-tour-off'
    turf.append(yard(four.slice(0,2)));box.append(turf,bench)
  }else if(kind==='chalk'){
    const turf=el('span','sc-tour-turf'),line=yard(four.slice(0,1)),pause=el('i','sc-tour-pause')
    line.className+=' is-chalk';line.insertBefore(el('b','sc-tour-need','Need Home'),line.firstChild)
    turf.append(pause,line);box.append(turf)
  }else{
    const grid=el('span','sc-tour-grid'),tabs=el('span','sc-tour-tabs')
    four.slice(0,3).forEach((name,r)=>{grid.append(mark(name));for(let c=0;c<4;c++)grid.append(el('i',(r+c)%3===1?'is-loss':'is-win'))})
    for(const t of ['Home','Standings','Games','Picks','More'])tabs.append(el('b',t==='More'?'is-on':null,t))
    box.append(grid,tabs)
  }
  return box
}

function boot(){
  const $=id=>document.getElementById(id),body=$('howBody')
  if(!body)return
  // How it works is the same whatever the week does: written once, and a refresh costs it nothing.
  const list=el('div','sc-answers')
  for(const a of ANSWERS){const part=el('section','sc-answer');part.dataset.answer=a.id;part.append(el('h2',null,a.title),el('p',null,a.text));list.append(part)}
  const again=el('button','sc-btn','Show me around again');again.type='button';again.dataset.tourOpen=''
  const actions=el('div','sc-actions');actions.append(again)
  body.replaceChildren(list,actions)

  let dialog=null,step=0,opener=null,names=[],decided=false
  const parts={}
  function build(){
    dialog=el('dialog','sc-dialog sc-tour');dialog.setAttribute('id','tour');dialog.setAttribute('aria-labelledby','tourTitle')
    const sheet=el('div','sc-dialog-sheet'),head=el('div','sc-sec-head'),close=el('button','sc-x','\u2715'),actions=el('div','sc-actions')
    parts.count=el('span','sc-tour-count');parts.title=el('h2');parts.title.setAttribute('id','tourTitle');parts.pic=el('div','sc-tour-stage');parts.text=el('p','sc-tour-text')
    parts.skip=el('button','sc-btn','Skip');parts.next=el('button','sc-btn is-ink','Next')
    for(const b of [close,parts.skip,parts.next])b.type='button'
    close.setAttribute('aria-label','Close the tour')
    // The card's words are read out when Next changes them.
    parts.live=el('div');parts.live.setAttribute('aria-live','polite');parts.live.append(parts.text)
    const top=el('div','sc-tour-top');top.append(parts.count,close)
    head.append(parts.title);actions.append(parts.skip,parts.next);sheet.append(top,parts.pic,head,parts.live,actions);dialog.append(sheet)
    close.addEventListener('click',shut);parts.skip.addEventListener('click',shut)
    parts.next.addEventListener('click',()=>{if(step>=TOUR.length-1)shut();else{step++;card()}})
    // Escape closes a modal dialog by itself (cancel, then close); where the dialog is only marked open, the key is handled here.
    dialog.addEventListener('keydown',event=>{if(event.key==='Escape'&&typeof dialog.showModal!=='function'){event.preventDefault?.();shut()}})
    dialog.addEventListener('close',closed)
    document.body.append(dialog)
  }
  function card(){
    const c=TOUR[step],last=step===TOUR.length-1
    set(parts.title,c.title);set(parts.count,(step+1)+' of '+TOUR.length);set(parts.text,c.text)
    parts.pic.replaceChildren(picture(c.picture,names))
    set(parts.next,last?'Done':'Next');show(parts.skip,!last)
  }
  function open(scene){
    if(!dialog)build()
    if(dialog.open||dialog.hasAttribute('open'))return
    names=(scene?.four||[]).map(e=>e.name);step=0;opener=document.activeElement??null;card()
    if(typeof dialog.showModal==='function')dialog.showModal();else attr(dialog,'open','')
    parts.next.focus?.({preventScroll:true})
  }
  function shut(){if(typeof dialog.close==='function'&&dialog.open)dialog.close();else{dialog.removeAttribute('open');closed()}}
  // Focus goes back to where it was, or to the top of the page's content when that is gone.
  function closed(){const back=opener&&opener.isConnected!==false&&typeof opener.focus==='function'?opener:$('main');opener=null;back?.focus?.({preventScroll:true})}

  document.addEventListener('click',event=>{if(event.target?.closest?.('[data-tour-open]'))open(asked.scene)})
  const asked=screen('how',()=>{})
  // The first time: decided once a week is on screen on one of the five tabs. Whatever the answer, it is not asked again
  // this visit, so nothing is read from storage on a refresh.
  screen(MAIN_VIEWS,(scene,view)=>{
    if(decided||!tourFits({scene,view,open:!!document.querySelector('dialog[open]'),visible:document.visibilityState!=='hidden'}))return
    decided=true
    if(tourDue())open(scene)
  })
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
