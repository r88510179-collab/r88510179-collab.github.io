// Pool Center page status: one plain line under the week band that says, on every view, when the page is not showing a
// normal, current week, and what to do about it. Loading while the week first arrives; the weekly data could not be loaded
// (with Try again); no week published yet; the device is offline; live scores are not arriving (with Refresh scores). It
// also marks <body> with the state (data-pool-state: loading, ready, failed) so the first paint can show placeholders
// instead of zeros. Presentation only: the state is read from what weekly-app.js already answers (its season state says
// whether the week loaded or why not; its share snapshot says whether this page's own scores have arrived or failed) and
// from the browser's own online flag. Nothing is fetched, retried or timed here: Try again reloads the page, and Refresh
// scores presses the page's own Refresh button.
const ask=(doc,type,detail)=>{doc.dispatchEvent(new CustomEvent(type,{detail}));return detail};
export const NO_WEEKS=/no published pool weeks/i;
// The one thing to say, most serious first; null when the page is simply showing the week.
export function pageStatus({season=null,pickem=null,online=true}={}){
  if(season?.failed===true){
    const reason=typeof season.reason==='string'?season.reason:'';
    if(NO_WEEKS.test(reason))return{state:'failed',tone:'info',text:'No pool week has been published yet. Standings, games and picks appear here once the first official sheet is published.',action:null};
    return online===false
      ?{state:'failed',tone:'warn',text:'This device is offline, so the week could not be loaded. Reconnect, then try again.',action:'reload'}
      :{state:'failed',tone:'bad',text:'The weekly pool data could not be loaded. Nothing is wrong with your picks; the page could not reach the published week.',action:'reload'};
  }
  const loaded=season?.ready===true||season?.switching===true;
  if(!loaded)return{state:'loading',tone:'info',text:'Loading the published week…',action:null};
  if(online===false)return{state:'ready',tone:'warn',text:'This device is offline. The week on screen is the last one loaded here; scores and new publications need a connection.',action:null};
  if(pickem?.ready===true&&pickem.feed?.failed===true)return{state:'ready',tone:'warn',text:'Live scores are not reaching this page. Standings show the last verified results until they do.',action:'refresh'};
  if(pickem&&pickem.ready!==true&&/could not be loaded/i.test(pickem.reason||''))return{state:'ready',tone:'warn',text:'Scores for this week could not be loaded yet, so nothing is graded. The page keeps trying.',action:'refresh'};
  return{state:'ready',tone:null,text:'',action:null};
}
const ACTIONS={reload:'Try again',refresh:'Refresh scores'};
// A table wider than its box scrolls sideways inside it, and a keyboard reaches such a box only if it can take focus.
// Each box that is scrolling is given a tab stop, the role of a group and the name of its section's heading; one that
// fits is left with none of the three, so the page has no stop that does nothing. A group, not a region: the section
// around it is already the landmark of that name, and two landmarks with one name cannot be told apart.
export function markScrollRegions(doc){
  for(const box of doc.querySelectorAll?.('.table-wrap,.scroll,.fr-scroll,.sb-scroll')||[]){
    if(!(box.scrollWidth>box.clientWidth+1)){for(const name of ['tabindex','role','aria-labelledby'])box.removeAttribute(name);continue}
    box.setAttribute('tabindex','0');box.setAttribute('role','group');
    const heading=box.closest?.('section[aria-labelledby]')?.getAttribute('aria-labelledby');
    if(heading)box.setAttribute('aria-labelledby',heading);
  }
}
export function boot(doc=document,win=globalThis){
  const node=doc.getElementById('appStatus');
  if(!node)return null;
  const text=doc.createElement('span'),button=doc.createElement('button');
  text.className='pc-status-text';button.type='button';button.className='pc-status-action';button.hidden=true;
  node.append(text,button);
  let action=null;
  button.addEventListener('click',()=>{if(action==='reload')win.location.reload();else if(action==='refresh')doc.getElementById('refresh')?.click()});
  const render=()=>{
    const pickem=ask(doc,'poolcenter:share',{contest:'pickem',snapshot:null}).snapshot;
    const season=ask(doc,'poolcenter:season',{op:'state'}).result??null;
    const status=pageStatus({season,pickem,online:win.navigator?.onLine!==false});
    // Red marks a leader only while someone trails: a group that is level has none (the share cards follow the same rule),
    // and neither has a week whose scores have not arrived, where nothing is graded yet. While another week is loading,
    // the week still on screen keeps the mark it had.
    const entries=Array.isArray(pickem?.entries)?pickem.entries:[];
    if(season?.switching!==true)doc.body.dataset.groupLevel=String(pickem?.ready!==true||(entries.length>1&&entries.every(e=>e?.leader===true)));
    doc.body.dataset.poolState=status.state;
    action=status.action;
    // The line is a live region, and this runs on every refresh: it is written only when it says something new, so the
    // same sentence is not announced again every few seconds.
    const label=status.action?ACTIONS[status.action]:'';
    if(text.textContent!==status.text)text.textContent=status.text;
    if(button.textContent!==label)button.textContent=label;
    node.hidden=!status.text;node.dataset.tone=status.tone||'';button.hidden=!status.action;
    // The lead is set by how much it has to say: one name is a headline; a shared lead, which names several, is set smaller.
    const lead=doc.getElementById('leaderName');
    if(lead?.dataset){const length=[...String(lead.textContent||'')].length;lead.dataset.fit=length>20?'long':length>10?'mid':'short'}
    markScrollRegions(doc);
    return status;
  };
  doc.addEventListener('poolcenter:update',event=>{if(event?.detail?.contest==='pickem')render()});
  win.addEventListener?.('online',render);win.addEventListener?.('offline',render);
  // A table that fitted may scroll after the window narrows or a view with a wider one is opened, and the other way round.
  win.addEventListener?.('resize',()=>markScrollRegions(doc));
  doc.addEventListener('click',event=>{if(event?.target?.closest?.('[data-view-target]'))win.setTimeout?.(()=>markScrollRegions(doc),0)});
  render();
  return{render};
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function'&&document.getElementById('appStatus'))boot();
