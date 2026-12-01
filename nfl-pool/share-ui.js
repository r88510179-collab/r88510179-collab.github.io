// Pool Center Share Studio, the page part (share-card.js, swing-card.js and results-card.js build and check the cards;
// share-render.js draws them). Each Share button, hidden until this module runs, opens the Studio on its own card: it asks
// the app that owns the view for a snapshot with a poolcenter:share event, builds the card from it, draws it into a PNG and
// previews that same PNG. In the Studio the card can be changed (Pick'em standings, weekly results, Swing Games, Survivor,
// the combined dashboard), set as a Post (4:5), a Story (9:16) or a Square (1:1), and printed on Paper or at Night. Share
// hands the PNG to the device's share sheet where the browser can share files, Download saves it, and Copy link and Copy
// summary copy text. A card's snapshot is taken once, when that card is opened: the page keeps refreshing underneath, the
// card says when it was taken, and a change of format or look redraws the same snapshot. A card that cannot be made
// truthfully is not made: the Studio says why and offers nothing to share. The Home dashboard's share menu
// (home-dashboard.js) holds the same buttons and Copy dashboard link, all handled here: there is one share controller on
// the page. The format and look last chosen are remembered in this browser only.
import {buildCard,shareSupport,sharePayload} from './share-card.js?v=2';
import {buildSwingCard} from './swing-card.js?v=1';
import {buildResultsCard} from './results-card.js?v=1';
import {drawStudioCard,FORMATS,LOOKS,FONT_FACES,isFormat,isLook,asShared} from './share-render.js?v=1';

const TITLES={pickem:"Share Pick'em standings",results:'Share weekly results',swings:'Share Swing Games',survivor:'Share Survivor results',dashboard:'Share combined dashboard card'};
// The Studio's card switcher, in this order, whichever button opened it.
const KINDS=[['pickem','Standings'],['results','Results'],['swings','Swings'],['survivor','Survivor'],['dashboard','Combined']];
const STUDIO_KEY='poolcenter.share.studio';
// The look a new visitor's cards start in follows the page: Night on a dark page, Paper otherwise.
function pageLook(){
  const forced=document.documentElement?.getAttribute?.('data-theme');
  if(forced==='dark')return'night';if(forced==='light')return'paper';
  try{return globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.matches?'night':'paper'}catch{return'paper'}
}
function readStudio(){
  let stored=null;
  try{stored=JSON.parse(globalThis.localStorage?.getItem(STUDIO_KEY)??'null')}catch{stored=null}
  return{format:isFormat(stored?.format)?stored.format:'post',look:isLook(stored?.look)?stored.look:pageLook()};
}
function writeStudio(value){try{globalThis.localStorage?.setItem(STUDIO_KEY,JSON.stringify(value))}catch{}}
// A PNG export that has not finished in this time is treated as failed rather than left spinning.
const EXPORT_TIMEOUT_MS=15000;
let ui=null,current=null,generation=0,studio=null;

function requestSnapshot(contest){
  const detail={contest,snapshot:null};
  document.dispatchEvent(new CustomEvent('poolcenter:share',{detail}));
  return detail.snapshot;
}
// Weekly results are the Pick'em standings' own snapshot, shared only once the week is final (results-card.js).
const snapshotFor=contest=>contest==='dashboard'?{pickem:requestSnapshot('pickem'),survivor:requestSnapshot('survivor')}:requestSnapshot(contest==='results'?'pickem':contest);
const cardFor=(contest,snapshot,options)=>contest==='swings'?buildSwingCard(snapshot,options):contest==='results'?buildResultsCard(snapshot,options):buildCard(contest,snapshot,options);
// A Post keeps the card's own file name; a Story or a Square says so.
const fileNameFor=(card,format)=>format==='post'?card.fileName:card.fileName.replace(/\.png$/,`-${format}.png`);
function el(tag,props={},...children){
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(props)){
    if(key==='class')node.className=value;else if(key==='text')node.textContent=value;
    else if(key==='hidden')node.hidden=value;else node.setAttribute(key,value);
  }
  for(const child of children)node.appendChild(child);
  return node;
}
function ensureDialog(){
  if(ui)return ui;
  const title=el('h2',{id:'shareTitle'}),close=el('button',{type:'button',class:'share-close','aria-label':'Close share preview',text:'✕'});
  const image=el('img',{class:'share-image',alt:'',hidden:true}),message=el('div',{class:'share-placeholder'});
  const note=el('p',{class:'share-note',id:'shareNote'}),status=el('p',{class:'share-status',role:'status','aria-live':'polite'});
  const buttons={
    share:el('button',{type:'button',class:'share-action primary',text:'Share graphic'}),
    download:el('button',{type:'button',class:'share-action',text:'Download PNG'}),
    link:el('button',{type:'button',class:'share-action',text:'Copy link'}),
    summary:el('button',{type:'button',class:'share-action',text:'Copy summary'})
  };
  const actions=el('div',{class:'share-actions'},...Object.values(buttons));
  studio=readStudio();
  // The Studio's three choices: which card, which format, which look. Each is a row of toggle buttons.
  const choice=(attribute,items,pick)=>{const made=items.map(([value,label])=>{const b=el('button',{type:'button',class:'studio-choice',[attribute]:value,'aria-pressed':'false',text:label});b.addEventListener('click',()=>pick(value));return b});return made};
  const kinds=choice('data-studio-kind',KINDS,value=>void openCard(value,current?.opener??null));
  const formats=choice('data-studio-format',Object.values(FORMATS).map(f=>[f.id,f.label]),value=>restyle({format:value}));
  for(const b of formats)b.setAttribute('aria-label',`${FORMATS[b.getAttribute('data-studio-format')].label}, ${FORMATS[b.getAttribute('data-studio-format')].ratio.replace(':',' by ')}`);
  const looks=choice('data-studio-look',Object.values(LOOKS).map(l=>[l.id,l.label]),value=>restyle({look:value}));
  const preview=el('div',{class:'share-preview'},image,message);
  const dialog=el('dialog',{class:'share-dialog','aria-labelledby':'shareTitle','aria-describedby':'shareNote'},
    el('div',{class:'share-sheet'},el('div',{class:'share-head'},el('div',{},el('span',{class:'section-kicker',text:'Share Studio'}),title),close),
      el('div',{class:'studio-kinds',role:'group','aria-label':'Card'},...kinds),
      preview,
      el('div',{class:'studio-options'},
        el('div',{class:'studio-option',role:'group','aria-label':'Format'},el('span',{class:'studio-label',text:'Format'}),el('div',{class:'studio-seg'},...formats)),
        el('div',{class:'studio-option',role:'group','aria-label':'Look'},el('span',{class:'studio-label',text:'Look'}),el('div',{class:'studio-seg'},...looks))),
      note,actions,status));
  close.addEventListener('click',closeDialog);
  buttons.share.addEventListener('click',onShare);
  buttons.download.addEventListener('click',onDownload);
  buttons.link.addEventListener('click',()=>void copy('link'));
  buttons.summary.addEventListener('click',()=>void copy('summary'));
  // A tap on the backdrop closes, as Escape does (the browser's own cancel).
  dialog.addEventListener('click',event=>{if(event.target===dialog)closeDialog()});
  dialog.addEventListener('close',cleanup);
  document.body.appendChild(dialog);
  ui={dialog,title,image,message,note,status,actions,buttons,preview,kinds,formats,looks};
  return ui;
}
// The toggles say what is on screen: the card, the format and the look.
function markChoices(){
  if(!ui)return;
  const mark=(list,attribute,value)=>{for(const b of list)b.setAttribute('aria-pressed',String(b.getAttribute(attribute)===value))};
  mark(ui.kinds,'data-studio-kind',current?.contest??null);mark(ui.formats,'data-studio-format',studio.format);mark(ui.looks,'data-studio-look',studio.look);
  ui.preview.className=`share-preview is-${studio.format}`;
}
function setStatus(text,error=false){if(ui){ui.status.textContent=text;ui.status.className=error?'share-status error':'share-status'}}
function release(){if(current?.url)URL.revokeObjectURL(current.url)}
// Focus goes back to the control that opened the Studio. One inside a menu that has since closed is not on the page, so
// the menu's own button takes it instead of the focus being dropped.
function giveFocusBack(opener){
  if(!opener)return;
  const drawn=typeof opener.getClientRects!=='function'||opener.getClientRects().length>0;
  (drawn?opener:opener.closest?.('details')?.querySelector?.('summary')||opener).focus?.();
}
function cleanup(){generation++;const opener=current?.opener;release();current=null;giveFocusBack(opener)}
function closeDialog(){
  if(!ui)return;
  if(typeof ui.dialog.close==='function'&&ui.dialog.open)ui.dialog.close();else{ui.dialog.removeAttribute('open');cleanup()}
}
async function exportPng(card,{format,look}){
  // The cards are set in the page's own faces: each is asked for by name, since one the page has not used yet is not
  // loaded yet. A face that does not arrive in time is replaced by the stack's next one; the card is never held up.
  const fonts=document.fonts;
  if(fonts?.load)await Promise.race([Promise.allSettled(FONT_FACES.map(face=>fonts.load(face))),new Promise(resolve=>setTimeout(resolve,1500))]);
  else if(fonts?.ready)await Promise.race([fonts.ready,new Promise(resolve=>setTimeout(resolve,1500))]);
  const size=isFormat(format)?FORMATS[format]:FORMATS.post,canvas=document.createElement('canvas');canvas.width=size.width;canvas.height=size.height;
  const ctx=canvas.getContext?.('2d');if(!ctx)throw new Error('this browser has no canvas drawing');
  drawStudioCard(ctx,card,{format,look});
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('the PNG took too long to create')),EXPORT_TIMEOUT_MS);
    try{canvas.toBlob(blob=>{clearTimeout(timer);blob?resolve(blob):reject(new Error('the PNG could not be created'))},'image/png')}
    catch(error){clearTimeout(timer);reject(error)}
  });
}
async function openCard(contest,opener){
  const id=++generation,view=ensureDialog();
  release();current={contest,opener,card:null,url:null,file:null,support:null};
  view.title.textContent=TITLES[contest];view.image.hidden=true;view.image.removeAttribute('src');view.image.alt='';
  view.message.hidden=false;view.message.textContent='Preparing card…';view.note.textContent='';setStatus('');
  for(const button of Object.values(view.buttons)){button.disabled=true;button.hidden=false}
  view.buttons.download.className='share-action';view.actions.hidden=false;
  markChoices();
  if(!view.dialog.open){if(typeof view.dialog.showModal==='function')view.dialog.showModal();else view.dialog.setAttribute('open','')}
  // The one snapshot of this card: everything below is built from it, whatever the page does next.
  const snapshot=snapshotFor(contest),options={now:Date.now(),href:location.href};
  // The card as it is shared: its text and description say "in progress" and when, never LIVE (share-render.js).
  const card=asShared(cardFor(contest,snapshot,options),snapshot);
  if(!card.ok){
    view.message.textContent=card.reason;view.actions.hidden=true;
    // Weekly results wait for the week to end, which is not "a moment" away; the other cards return on their own.
    view.note.textContent=contest==='results'?'No card was made, so nothing misleading can be shared.':'No card was made, so nothing misleading can be shared. The page keeps updating; try Share again in a moment.';
    return;
  }
  current.card=card;view.buttons.link.disabled=false;view.buttons.summary.disabled=false;
  view.note.textContent=`Snapshot ${card.snapshot}. The page keeps updating behind this preview; close and reopen Share for newer results.`;
  await paint(id);
}
// Draws the open card in the chosen format and look and shows that PNG: when the card opens, and again when the format or
// the look changes. A drawing that a later one (or a closed Studio) has overtaken shows nothing.
async function paint(id){
  const view=ui,card=current.card,format=studio.format;
  try{
    const blob=await exportPng(card,studio);
    if(id!==generation)return;
    current.url=URL.createObjectURL(blob);current.fileName=fileNameFor(card,format);
    try{current.file=new File([blob],current.fileName,{type:'image/png'})}catch{current.file=null}
    current.support=shareSupport(navigator,current.file);
    view.image.src=current.url;view.image.alt=card.alt;view.image.hidden=false;view.message.hidden=true;
    view.buttons.download.disabled=false;
    if(current.support.files)view.buttons.share.disabled=false;
    else{
      view.buttons.share.hidden=true;view.buttons.download.className='share-action primary';
      setStatus('This browser can’t share images directly. Download the PNG, or copy the link or the summary.');
    }
  }catch(error){
    if(id!==generation)return;
    view.message.textContent=`The image could not be created on this device (${error?.message||error}). You can still copy the link or the summary.`;
    view.buttons.share.hidden=true;view.buttons.download.hidden=true;
  }
}
// A new format or look: remembered, and the open card redrawn from the snapshot it already holds.
function restyle(change){
  const next={...studio,...change};
  if(!isFormat(next.format)||!isLook(next.look)||(next.format===studio.format&&next.look===studio.look))return;
  studio=next;writeStudio(studio);markChoices();
  const c=current;if(!c?.card)return;
  const id=++generation;
  release();c.url=null;c.file=null;c.support=null;
  ui.image.hidden=true;ui.image.removeAttribute('src');ui.message.hidden=false;ui.message.textContent='Preparing card…';setStatus('');
  for(const key of ['share','download']){ui.buttons[key].disabled=true;ui.buttons[key].hidden=false}
  ui.buttons.download.className='share-action';
  void paint(id);
}
// navigator.share is called in the tap itself, with the PNG already made, so the tap's user activation is never lost to a
// wait. Cancelling the share sheet only says so: nothing is downloaded or sent instead.
// One share at a time: the button waits for the sheet to close, so a second tap never starts a share the browser refuses.
function onShare(){
  const c=current,button=ui.buttons.share;if(!c?.file||!c.support?.files||button.disabled)return;
  let pending;
  setStatus('');button.disabled=true;
  try{pending=navigator.share(sharePayload(c.card,c.file,navigator))}catch(error){button.disabled=false;shareFailed(error);return}
  Promise.resolve(pending).then(()=>{if(current===c)setStatus('Shared.')},error=>{if(current!==c)return;if(error?.name==='AbortError')setStatus('Share canceled. Nothing was sent.');else shareFailed(error)})
    .finally(()=>{if(current===c)button.disabled=false});
}
function shareFailed(error){setStatus(`Sharing didn’t work here (${error?.message||error?.name||error}). Use Download PNG or Copy link instead.`,true)}
function onDownload(){
  const c=current;if(!c?.url)return;
  const name=c.fileName||c.card.fileName,link=el('a',{href:c.url,download:name,rel:'noopener',hidden:true});
  ui.dialog.appendChild(link);link.click();link.remove();
  setStatus(`Downloading ${name}.`);
}
async function copyText(value,host=ui?.dialog){
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(value);return true}}catch{}
  // The legacy copy command on a selected text area inside the dialog (the page behind a modal dialog cannot take focus),
  // or in the page itself for the Home share menu.
  try{
    const area=el('textarea',{class:'share-copy',readonly:''});area.value=value;(host||document.body).appendChild(area);area.select();
    const ok=document.execCommand('copy')===true;area.remove();return ok;
  }catch{return false}
}
async function copy(kind){
  const c=current;if(!c?.card)return;
  const value=kind==='link'?c.card.link:c.card.summary,label=kind==='link'?'Link':'Summary',ok=await copyText(value);
  if(current!==c)return;
  if(ok)setStatus(`${label} copied.`);else setStatus(`Couldn’t copy automatically. Press and hold to copy the ${label.toLowerCase()}:\n${value}`,true);
}

// Copy dashboard link (the Home share menu): the link that opens Home with the weeks both contests show, exactly the combined
// card's link; with only one contest on screen, that contest's week; with neither, Home itself. Never a week the page has not
// verified.
function dashboardLink(){
  const pk=requestSnapshot('pickem'),sv=requestSnapshot('survivor'),u=new URL('./',location.href);u.search='';u.hash='';
  u.searchParams.set('view','home');
  const season=pk?.ready===true?pk.season:sv?.ready===true?sv.season:null;
  if(season!==null)u.searchParams.set('season',String(season));
  if(pk?.ready===true)u.searchParams.set('week',String(pk.week));
  if(sv?.ready===true&&sv.season===season)u.searchParams.set('sw',String(sv.week));
  return u.href;
}
async function copyDashboardLink(){
  const value=dashboardLink(),ok=await copyText(value,document.body),status=document.querySelector?.('[data-share-link-status]');
  if(!status)return;
  status.textContent=ok?'Dashboard link copied.':`Couldn’t copy automatically. Press and hold to copy the link:\n${value}`;
  status.className=ok?'share-status':'share-status error';
}

for(const button of document.querySelectorAll('[data-share-card]')){
  const contest=button.dataset.shareCard;if(!TITLES[contest])continue;
  button.addEventListener('click',()=>void openCard(contest,button));
  button.hidden=false;
}
for(const button of document.querySelectorAll('[data-share-link]')){
  if(button.dataset.shareLink!=='dashboard')continue;
  button.addEventListener('click',()=>void copyDashboardLink());
  button.hidden=false;
}
