// Share Studio renderer: every shareable card drawn in the Pool Center look (pool-center.css): a printed sports page under
// a reversed nameplate band, with a kicker, a gothic headline, a verdict line, hairline tables whose records are reverse
// slugs (the leader's in the accent) and a sign-off. Flat ink on paper, no images, gradients or shadows, so drawing never needs
// the network and can never taint the canvas. A card is a still picture, so a week in progress is stamped with the
// time it shows ("AS OF 4:12 PM EST"), never with the word LIVE. Three formats
// (Post 4:5, Story 9:16, Square 1:1) and two looks (Paper, Night). No DOM and no scoring: a card is drawn only from the
// model share-card.js, swing-card.js or results-card.js already built and checked, so the picture says exactly what the
// card's text says. Every string is fitted to the column it is given: set smaller down to a floor, then cut with an
// ellipsis, never drawn past its column or off the card; the drawing returns what it drew and where, for the tests.
import {wrapText} from './share-card.js?v=2';
import {markMap} from './entry-marks.js?v=1';

export const FORMATS=Object.freeze({
  post:Object.freeze({id:'post',label:'Post',ratio:'4:5',width:1080,height:1350}),
  story:Object.freeze({id:'story',label:'Story',ratio:'9:16',width:1080,height:1920}),
  square:Object.freeze({id:'square',label:'Square',ratio:'1:1',width:1080,height:1080})
});
// The same inks as the page's two themes, token for token (pool-center.css): Paper is the light theme, Night the dark one.
// The accent is the page's slate; red is the loss ink alone. app-shell.test.mjs compares every ink here with the token the
// page resolves, so a card cannot drift from the page.
export const LOOKS=Object.freeze({
  paper:Object.freeze({id:'paper',label:'Paper',bg:'#F3EFE6',ink:'#17140F',ink2:'#4A4338',ink3:'#645C4F',hair:'#D8CFBD',sunken:'#E8E2D4',track:'#D3C9B5',accent:'#374452',accentInk:'#314357',onAccent:'#FFFFFF',win:'#17713F',loss:'#B01C24',warn:'#7A5200'}),
  night:Object.freeze({id:'night',label:'Night',bg:'#13110E',ink:'#F4EFE5',ink2:'#C4BBAB',ink3:'#9A9181',hair:'#3A342B',sunken:'#28241E',track:'#3F392E',accent:'#5C7084',accentInk:'#C4D6E8',onAccent:'#FFFFFF',win:'#57D08F',loss:'#FF8A8E',warn:'#F0B94F'})
});
// The faces the cards are set in (the page's own, served from assets/fonts). share-ui.js asks the browser to load each
// before drawing; where one is missing the stacks below fall back to a condensed or plain system face.
// A name is a format or a look only when the table itself lists it. "constructor" and "toString", which every object
// inherits, are not: a stored choice comes from the browser's storage, which any page on the site can write.
const listed=(table,key)=>typeof key==='string'&&Object.prototype.hasOwnProperty.call(table,key);
export const isFormat=key=>listed(FORMATS,key),isLook=key=>listed(LOOKS,key);
export const FONT_FACES=Object.freeze(['400 96px "League Gothic"','500 32px "Public Sans"','700 32px "Public Sans"','italic 400 32px "Gelasio"']);
const DISPLAY='"League Gothic","Arial Narrow","Roboto Condensed",sans-serif-condensed,Impact,sans-serif',TEXT='"Public Sans",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif',SERIF='"Gelasio",Georgia,"Times New Roman",serif';
export const MARGIN=64;
// The smallest type on a card, in card pixels: about 6.5pt when the 1080px card fills a phone's width.
export const MIN_TYPE=18;
// How many Swing Games a card lists before the rest are counted in one line.
export const SWING_ROWS=Object.freeze({post:5,story:8,square:3});
// A stamp's ink by tone. 'ok' (a week in progress) and 'final' are filled; 'good' is an entry still alive; 'idle' (a week that
// has not started) is outlined in plain ink.
const TONE={ok:'accent',good:'win',final:'ink',warn:'warn',bad:'loss',idle:'ink2'};

// ---- Type. One helper sets, fits and records every string.
const fontOf=(o,size)=>`${o.italic?'italic ':''}${o.weight||400} ${size}px ${o.family||DISPLAY}`;
// Width with tracking: the canvas letterSpacing property is not in every browser, so tracked labels are spaced by hand.
function widthOf(ctx,text,track,size){const w=ctx.measureText(text).width;return track?w+track*size*Math.max(0,[...text].length-1):w}
function fit(ctx,value,o){
  // Nothing is set smaller than MIN_TYPE (unless it was asked for smaller): a string that still does not fit is cut.
  let text=o.upper?String(value??'').toUpperCase():String(value??''),size=Number.isFinite(o.size)&&o.size>0?o.size:MIN_TYPE;const min=Math.min(size,Math.max(MIN_TYPE,o.min??Math.round(size*0.6))),max=o.max??Infinity,track=o.track||0;
  // The size only falls towards min, so this ends; the count stops it too should a measure ever come back unusable.
  for(let tries=0;tries<200;tries++){
    ctx.font=fontOf(o,size);
    const w=widthOf(ctx,text,track,size);
    if(w<=max)return{text,size,width:w};
    if(size<=min)break;
    size=Math.max(min,Math.floor(size*0.94));
  }
  const chars=[...text];
  while(chars.length>1){chars.pop();const cut=`${chars.join('').trimEnd()}…`;if(widthOf(ctx,cut,track,size)<=max)return{text:cut,size,width:widthOf(ctx,cut,track,size),truncated:true}}
  return{text:'…',size,width:widthOf(ctx,'…',track,size),truncated:true};
}
function put(ctx,L,value,x,y,o){
  const f=fit(ctx,value,o),align=o.align||'left',left=align==='right'?x-f.width:align==='center'?x-f.width/2:x,track=o.track||0;
  ctx.font=fontOf(o,f.size);ctx.fillStyle=o.color;ctx.textBaseline='alphabetic';ctx.textAlign='left';
  if(track){let cx=left;for(const ch of f.text){ctx.fillText(ch,cx,y);cx+=ctx.measureText(ch).width+track*f.size}}
  else ctx.fillText(f.text,left,y);
  L.texts.push({text:f.text,x:left,y,width:f.width,size:f.size,role:o.role||null,limit:o.max??null,truncated:f.truncated===true,fill:o.color});
  return f;
}
const rule=(ctx,x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
// A status as a printed stamp: filled for FINAL (ink) and for a week in progress (the accent), outlined for anything
// qualified. Returns its width; drawn ending at xRight.
function stamp(ctx,L,T,label,tone,xRight,baseline,{size=28,max=520}={}){
  const o={size,weight:700,family:TEXT,track:.06,upper:true,max:max-28,min:18},f=fit(ctx,label,o),w=f.width+28,h=Math.round(f.size*1.62),x=xRight-w,y=baseline-Math.round(f.size*1.12),color=T[TONE[tone]||'ink2'];
  if(tone==='final'){rule(ctx,x,y,w,h,T.ink);put(ctx,L,label,x+14,baseline,{...o,color:T.bg,role:'stamp'})}
  else if(tone==='ok'){rule(ctx,x,y,w,h,T.accent);put(ctx,L,label,x+14,baseline,{...o,color:T.onAccent,role:'stamp'})}
  else{rule(ctx,x,y,w,3,color);rule(ctx,x,y+h-3,w,3,color);rule(ctx,x,y,3,h,color);rule(ctx,x+w-3,y,3,h,color);put(ctx,L,label,x+14,baseline,{...o,color,role:'stamp'})}
  return w;
}
// What a status is stamped as on a still picture: a week in progress shows the time of the picture.
const clock=card=>{const parts=String(card.snapshot||'').split(', ');return parts.length>=3?parts[parts.length-1]:''};
// ---- Words that leave the page. The page may say LIVE, because the page keeps updating. A card, the text sent with it
// and its description are a snapshot: they say "in progress" and when the snapshot was taken, never LIVE.
// idle: the Pick'em week this text is about has not started, so its status (the one LIVE the card builder says of a clean,
// unfinished week) is NOT STARTED, not "in progress". On the combined card only Pick'em's LIVE is that one.
export const snapshotWords=(text,{idle=false,dashboard=false}={})=>{
  if(typeof text!=='string')return text;
  const said=!idle?text:dashboard?text.replace(/(\b(?:Pick|PICK)['’](?:em|EM)(?: Week \d+)?(?: ·)?) LIVE\b/g,'$1 NOT STARTED'):text.replace(/\bLIVE\b/g,'NOT STARTED');
  return said.replace(/\bLIVE\b/g,'IN PROGRESS').replace(/\bLive\b/g,'In progress').replace(/\blive\b/g,'in progress');
};
// ---- The week's state, in the words every surface uses. The card builder (share-card.js) calls any clean, unfinished week LIVE,
// whether or not a game has been played, and a clean finished one FINAL; every other state it names is already specific
// (INCOMPLETE, DELAYED, ON HOLD, UNDER REVIEW, ...STALE, FEED UNAVAILABLE). A week has not started while nothing in it is final
// and nothing is in progress (a game the feed has halted is counted in `live`, and a week with one is INCOMPLETE anyway). A void does
// not say whether its game was played, so a week with a void and nothing else decided has not started only when the page says so
// (started:false: the feed shows no game kicked off or finished); a page that does not say counts a void as a game decided.
export const notStarted=games=>!!games&&[games.total,games.final,games.void,games.live,games.remaining].every(n=>Number.isInteger(n))&&games.total>0&&games.final===0&&games.live===0&&games.remaining>0&&(games.void===0||games.started===false);
// A status as the page says it: LIVE becomes NOT STARTED or IN PROGRESS; any other status is returned as it is.
export function weekStatus(status,games){
  if(!status||status.label!=='LIVE')return status;
  return notStarted(games)?{...status,label:'NOT STARTED',tone:'idle'}:{...status,label:'IN PROGRESS'};
}
const stampOf=(card,status=card.status)=>status.label==='LIVE'?{...status,label:clock(card)?`As of ${clock(card)}`:'In progress'}:{...status,label:snapshotWords(status.label)};

// ---- The page furniture: nameplate, kicker and stamp, headline, dek, dateline.
function nameplate(ctx,L,T,F,issue){
  // A band the width of the card, reversed (ink on Paper, paper on Night), the accent mark at its left edge.
  const W=F.width,top=F.id==='story'?120:0,h=132,base=top+h-38;
  rule(ctx,0,top,W,h,T.ink);rule(ctx,MARGIN,top+34,14,h-68,T.accent);
  put(ctx,L,'Pool Center',MARGIN+34,base,{size:82,upper:true,color:T.bg,max:520,role:'brand'});
  put(ctx,L,issue,W-MARGIN,base-6,{size:28,weight:700,family:TEXT,track:.08,upper:true,color:T.bg,align:'right',max:400,role:'issue'});
  return top+h+16;
}
function dateline(ctx,L,T,F,card,meta){
  // The sign-off: the thick-and-thin rule of the page, then what the picture is of and when.
  const W=F.width,bottom=F.height-(F.id==='story'?190:MARGIN-12),top=bottom-66;
  rule(ctx,MARGIN,top,W-2*MARGIN,6,T.ink);rule(ctx,MARGIN,top+11,W-2*MARGIN,2,T.ink);
  put(ctx,L,meta||`Snapshot ${card.snapshot} · revision ${card.revision}`,MARGIN,top+52,{size:24,weight:700,family:TEXT,track:.05,upper:true,color:T.ink2,max:W-2*MARGIN,min:15,role:'snapshot'});
  return top;
}
// The kicker with the status stamp at its right, the headline under it, then up to two lines of dek. Returns the y below.
function lede(ctx,L,T,F,y,{kicker,status,headline,second=null,dek=null,dekLines=2,headlineSize}){
  const W=F.width,span=W-2*MARGIN,size=headlineSize||(F.id==='square'?150:F.id==='story'?210:184);
  const sw=status?stamp(ctx,L,T,status.label,status.tone,W-MARGIN,y+56):0,prose=!!dek&&!/\d/.test(dek);
  put(ctx,L,kicker,MARGIN,y+56,{size:28,weight:700,family:TEXT,track:.1,upper:true,color:T.ink2,max:span-sw-24,min:18,role:'kicker'});
  // The headline is fitted first, so a long one set smaller sits on its own baseline and everything under it moves up.
  const fitted=fit(ctx,headline,{size,upper:true,max:span,min:Math.round(size*0.42)});
  let at=y+78+Math.round(fitted.size*0.8);
  put(ctx,L,headline,MARGIN,at,{size:fitted.size,upper:true,color:T.ink,max:span,min:fitted.size,role:'headline'});
  if(second){const s2=Math.round(size*0.5);at+=Math.round(s2*1.04);put(ctx,L,second,MARGIN,at,{size:s2,upper:true,color:T.accentInk,max:span,min:Math.round(s2*0.6),role:'second'})}
  if(dek){
    // The dek is set a little smaller before any of it is cut: a qualified status is spelled out in full where it can be.
    let ds=F.id==='square'?28:prose?34:30,lines;const face=prose?{italic:true,family:SERIF}:{weight:500,family:TEXT};
    for(const floor=ds-8;;ds-=2){ctx.font=fontOf(face,ds);lines=wrapText(ctx,dek,span,dekLines);if(!lines[lines.length-1]?.endsWith('…')||ds<=floor)break}
    at+=Math.round(ds*0.5);
    for(const line of lines){at+=Math.round(ds*1.26);put(ctx,L,line,MARGIN,at,{size:ds,...face,color:T.ink2,max:span,min:ds,role:'dek'})}
  }
  return at+26;
}
const statusDek=st=>snapshotWords([...(st.flags||[]),st.detail].filter(Boolean).join(' · '));
// A status that is anything but a clean LIVE or FINAL: its qualifiers and its detail are then the dek, on up to three lines.
const qualified=st=>st.tone==='warn'||st.tone==='bad'||(st.flags||[]).length>0;

// ---- Bodies.
// The tracked group as a table: place, entry (with what its record alone does not say), record, full-pool rank.
function standingsTable(ctx,L,T,F,rows,top,bottom,{maxRow=150}={}){
  const W=F.width,n=rows.length,rowH=Math.max(48,Math.min(maxRow,Math.floor((bottom-top)/n))),lead=rows.some(r=>!r.leader);
  // The slug is as wide as the widest record needs, the same for every row, so the records line up as a column.
  const recordSize=Math.min(112,Math.round(rowH*0.62)),slugH=Math.round(recordSize*1.06);
  ctx.font=fontOf({},recordSize);
  const slugW=Math.min(300,Math.max(...rows.map(r=>ctx.measureText(String(r.record)).width))+Math.round(recordSize*0.44));
  rule(ctx,MARGIN,top,W-2*MARGIN,3,T.ink);
  rows.forEach((r,i)=>{
    // Type follows the row's height up to what the columns can hold: the card is 1080 wide on every format.
    const y=top+i*rowH,hot=lead&&r.leader,nameSize=Math.min(60,Math.round(rowH*0.36)),noteSize=Math.max(20,Math.min(26,Math.round(rowH*0.18))),mid=y+rowH/2,base=Math.round(mid+recordSize*0.36);
    if(i)rule(ctx,MARGIN,y,W-2*MARGIN,2,T.hair);
    rule(ctx,W-MARGIN-slugW,Math.round(mid-slugH/2)+1,slugW,slugH,hot?T.accent:T.ink);
    put(ctx,L,r.record,W-MARGIN-slugW/2,base,{size:recordSize,color:hot?T.onAccent:T.bg,align:'center',max:slugW-16,role:'record'});
    put(ctx,L,r.place,MARGIN,Math.round(mid+nameSize*0.34),{size:Math.min(40,Math.round(rowH*0.26)),weight:700,family:TEXT,color:hot?T.accentInk:T.ink3,max:96,role:'place'});
    const nameX=MARGIN+110,side=W-MARGIN-slugW-28,nameMax=(r.overall?side-250:side)-nameX;
    put(ctx,L,r.name,nameX,r.note?Math.round(mid-noteSize*0.2):Math.round(mid+nameSize*0.34),{size:nameSize,weight:700,family:TEXT,color:T.ink,max:nameMax,min:Math.max(26,Math.round(nameSize*0.6)),role:'name'});
    if(r.note)put(ctx,L,r.note,nameX,Math.round(mid+noteSize*1.3),{size:noteSize,weight:500,family:TEXT,color:T.ink3,max:nameMax,min:16,role:'note'});
    if(r.overall){
      put(ctx,L,r.overall,side,Math.round(mid-noteSize*0.1),{size:Math.min(42,Math.round(rowH*0.28)),weight:700,family:TEXT,color:T.ink,align:'right',max:220,role:'overall'});
      put(ctx,L,`${r.overallOf} overall`,side,Math.round(mid+noteSize*1.3),{size:noteSize,weight:500,family:TEXT,color:T.ink3,align:'right',max:220,min:16,role:'overall-of'});
    }
  });
  const end=top+n*rowH;rule(ctx,MARGIN,end,W-2*MARGIN,2,T.hair);
  return end;
}
// A row of figures under small labels, ruled above and below.
function figures(ctx,L,T,F,items,top,{height=132}={}){
  const W=F.width,span=W-2*MARGIN,cell=span/items.length;
  rule(ctx,MARGIN,top,span,2,T.hair);
  items.forEach((m,i)=>{
    const x=MARGIN+i*cell+(i?22:0);
    if(i)rule(ctx,MARGIN+i*cell,top+14,2,height-28,T.hair);
    const tight=height<120;
    put(ctx,L,m.label,x,top+(tight?30:40),{size:tight?18:21,weight:700,family:TEXT,track:.08,upper:true,color:T.ink3,max:cell-30,min:14,role:'figure-label'});
    put(ctx,L,m.value,x,top+height-(tight?14:22),{size:Math.round(height*(tight?0.5:0.56)),color:m.accent?T.accentInk:T.ink,max:cell-30,role:'figure'});
  });
  rule(ctx,MARGIN,top+height,span,2,T.hair);
  return top+height;
}
const SURVIVOR_TONE={ALIVE:'good',LIVE:'warn',PENDING:'warn',RULING:'warn',HOLD:'bad',OUT:'bad'};
function survivorTable(ctx,L,T,F,rows,top,bottom,{maxRow=140}={}){
  const W=F.width,n=rows.length,rowH=Math.max(48,Math.min(maxRow,Math.floor((bottom-top)/n))),roomy=rowH>=84;
  rule(ctx,MARGIN,top,W-2*MARGIN,3,T.ink);
  rows.forEach((r,i)=>{
    const y=top+i*rowH,base=y+Math.round(rowH*(roomy?0.5:0.66)),nameSize=Math.min(64,Math.round(rowH*(roomy?0.34:0.44))),noteSize=Math.max(20,Math.min(30,Math.round(rowH*0.18)));
    if(i)rule(ctx,MARGIN,y,W-2*MARGIN,2,T.hair);
    const sw=stamp(ctx,L,T,snapshotWords(r.status),SURVIVOR_TONE[r.status]||'warn',W-MARGIN,base+(roomy?4:0),{size:Math.max(18,Math.min(34,Math.round(rowH*(roomy?0.2:0.3)))),max:240});
    put(ctx,L,r.team||'No pick',W-MARGIN-sw-26,base+(roomy?Math.round(rowH*0.08):0),{size:r.team?Math.min(110,Math.round(rowH*(roomy?0.5:0.6))):Math.min(34,Math.round(rowH*(roomy?0.24:0.3))),family:r.team?DISPLAY:TEXT,weight:r.team?400:700,color:r.team?T.ink:T.ink3,align:'right',max:200,role:'team'});
    put(ctx,L,r.name,MARGIN+4,base,{size:nameSize,weight:700,family:TEXT,color:T.ink,max:470,min:Math.max(26,Math.round(nameSize*0.6)),role:'name'});
    if(r.note&&roomy)put(ctx,L,r.note,MARGIN+4,base+Math.round(noteSize*1.5),{size:noteSize,weight:500,family:TEXT,color:T.ink3,max:W-2*MARGIN-8,min:16,role:'note'});
  });
  const end=top+n*rowH;rule(ctx,MARGIN,end,W-2*MARGIN,2,T.hair);
  return end;
}
// One Swing Game per row. Who is on which side is the reason to share it, so it is set large: each team's code with the
// tracked entries' marks under it (an entry out of the race hollow), the field's split between the two as a two-sided
// bar with a mark at half, and the game's state under the bar.
function swingRows(ctx,L,T,F,games,top,bottom,limit){
  const W=F.width,span=W-2*MARGIN,shown=games.slice(0,limit),more=games.length-shown.length,room=bottom-top-(more?54:0),rowH=Math.max(120,Math.min(F.id==='story'?186:156,Math.floor(room/Math.max(1,shown.length))));
  const marks=markMap([...new Set(games.flatMap(g=>[...g.away.pickers,...g.home.pickers].map(p=>p.name)))]);
  const code=Math.round(rowH*0.44),markSize=Math.max(34,Math.round(rowH*0.27)),markH=Math.round(markSize*1.18),pct=Math.round(rowH*0.2),small=Math.max(19,Math.round(rowH*0.14)),barX=MARGIN+300,barW=span-600,barH=Math.round(rowH*0.1);
  // The marks of one side, as reverse slugs from the card's edge toward its middle, stopping short of it so the game's
  // state always has room between the two sides; marks that do not fit are counted. Returns the x the side reaches.
  const camp=(side,x,y,dir)=>{
    if(!side.pickers.length){const f=put(ctx,L,'No tracked pick',x,y+Math.round(markH*0.7),{size:small,weight:500,family:TEXT,color:T.ink3,align:dir>0?'left':'right',max:260,role:'pickers'});return x+dir*f.width}
    const list=dir>0?side.pickers:[...side.pickers].reverse(),reach=W/2-110;let at=x,drawn=0;
    for(const p of list){
      const text=String(marks.get(p.name)||p.name).toUpperCase();ctx.font=fontOf({},markSize);
      const w=Math.round(ctx.measureText(text).width+markSize*0.5),left=dir>0?at:at-w;
      if(drawn&&(dir>0?left+w>reach:left<W-reach))break;
      if(p.out){rule(ctx,left,y,w,3,T.ink3);rule(ctx,left,y+markH-3,w,3,T.ink3);rule(ctx,left,y,3,markH,T.ink3);rule(ctx,left+w-3,y,3,markH,T.ink3);rule(ctx,left+6,y+Math.round(markH/2)-1,w-12,3,T.ink3)}
      else rule(ctx,left,y,w,markH,T.ink);
      put(ctx,L,text,left+w/2,y+Math.round(markH*0.8),{size:markSize,color:p.out?T.ink3:T.bg,align:'center',max:w-8,min:markSize,role:'pickers'});
      at+=dir*(w+8);drawn++;
    }
    if(list.length>drawn){const f=put(ctx,L,`+${list.length-drawn}`,at,y+Math.round(markH*0.76),{size:Math.round(markSize*0.7),weight:700,family:TEXT,color:T.ink2,align:dir>0?'left':'right',max:90,role:'pickers'});at+=dir*(f.width+8)}
    return at;
  };
  rule(ctx,MARGIN,top,span,3,T.ink);
  shown.forEach((g,i)=>{
    const y=top+i*rowH,base=y+Math.round(rowH*0.46),a=g.away,h=g.home,markY=base+Math.round(rowH*0.1),barY=base-Math.round(code*0.5);
    if(i)rule(ctx,MARGIN,y,span,2,T.hair);
    // The live colour is for a game being played: a game the feed has halted, or the page reports a problem with or
    // holds, keeps its score as it stood, in plain ink.
    const playing=g.live&&g.halted!==true&&g.stopped!==true;
    if(playing)rule(ctx,MARGIN,y+(i?2:3),span,5,T.accent);
    put(ctx,L,a.team,MARGIN,base,{size:code,color:T.ink,max:230,role:'team'});
    put(ctx,L,h.team,W-MARGIN,base,{size:code,color:T.ink,align:'right',max:230,role:'team'});
    const leftEnd=camp(a,MARGIN,markY,1),rightStart=camp(h,W-MARGIN,markY,-1),room=2*Math.min(W/2-leftEnd,rightStart-W/2)-28;
    if(a.field&&h.field){
      put(ctx,L,`${a.field.pct}%`,barX-14,barY+barH+Math.round(pct*0.22),{size:pct,weight:800,family:TEXT,color:a.field.pct<=35?T.warn:T.ink2,align:'right',max:110,role:'share'});
      put(ctx,L,`${h.field.pct}%`,barX+barW+14,barY+barH+Math.round(pct*0.22),{size:pct,weight:800,family:TEXT,color:h.field.pct<=35?T.warn:T.ink2,max:110,role:'share'});
      const cut=Math.round(barW*a.field.pct/100);
      rule(ctx,barX,barY,barW,barH,T.ink3);rule(ctx,barX,barY,Math.max(0,cut-3),barH,T.ink);rule(ctx,barX+Math.round(barW/2)-2,barY-7,4,barH+14,T.bg);rule(ctx,barX+Math.round(barW/2)-1,barY-7,2,barH+14,T.ink2);
    }
    const state=g.live?`${g.awayScore??'—'}–${g.homeScore??'—'} · ${g.status}`:g.status;
    put(ctx,L,state,W/2,markY+Math.round(markH*0.72),{size:Math.round(small*1.15),weight:700,family:TEXT,color:playing?T.accentInk:T.ink3,align:'center',max:Math.max(160,room),min:14,role:'status'});
  });
  let end=top+shown.length*rowH;rule(ctx,MARGIN,end,span,2,T.hair);
  if(more){put(ctx,L,`+ ${more} more Swing ${more===1?'Game':'Games'} at Pool Center`,MARGIN,end+38,{size:24,weight:700,family:TEXT,track:.05,upper:true,color:T.ink2,max:span,min:16,role:'more'});end+=54}
  return end;
}

// ---- The five cards.
// The tallest a table row is set on each format: a story has the room, a square does not.
const ROW_MAX=Object.freeze({post:150,story:210,square:120});
const groupLead=card=>{const leaders=card.rows.filter(r=>r.leader),all=leaders.length===card.rows.length&&card.rows.length>1;return{names:all?'All level':leaders.map(r=>r.name).join(' / '),record:leaders[0]?.record||'',all,many:leaders.length>1}};
function pickemCard(ctx,L,T,F,card){
  const y=nameplate(ctx,L,T,F,`${card.season} · Week ${card.week}`),bottom=dateline(ctx,L,T,F,card),lead=groupLead(card),first=card.rows.find(r=>r.leader);
  const second=lead.all?`at ${lead.record}`:`${lead.many?'lead':'leads'} the group at ${lead.record}`;
  const q=qualified(card.status),at=lede(ctx,L,T,F,y,{kicker:'Pick’em standings',status:stampOf(card),headline:lead.names,second,dekLines:q?3:2,
    dek:q?statusDek(card.status):snapshotWords([first?.overall&&!lead.all?`${first.overall} ${first.overallOf} in the full pool`:null,card.status.detail].filter(Boolean).join(' · '))});
  const end=standingsTable(ctx,L,T,F,card.rows,at,bottom-(F.id==='square'?44:64),{maxRow:ROW_MAX[F.id]});
  put(ctx,L,card.fieldNote||`${card.fieldSize} entries in the published pool`,MARGIN,Math.min(end+40,bottom-18),{size:24,weight:500,family:TEXT,color:T.ink3,max:F.width-2*MARGIN,min:16,role:'pool'});
}
function resultsCard(ctx,L,T,F,card){
  const y=nameplate(ctx,L,T,F,`${card.season} · Week ${card.week}`),bottom=dateline(ctx,L,T,F,card);
  const second=card.level?`at ${card.record}`:`${card.winners.length>1?'share the group lead':'wins the group'} at ${card.record}`;
  const at=lede(ctx,L,T,F,y,{kicker:'Weekly results',status:stampOf(card),headline:card.headline,second,dek:snapshotWords([card.overall&&!card.level&&card.winners.length===1?card.overall:null,card.status.detail].filter(Boolean).join(' · '))});
  const end=standingsTable(ctx,L,T,F,card.rows,at,bottom-(F.id==='square'?44:64),{maxRow:ROW_MAX[F.id]});
  put(ctx,L,card.fieldNote||`${card.fieldSize} entries in the published pool`,MARGIN,Math.min(end+40,bottom-18),{size:24,weight:500,family:TEXT,color:T.ink3,max:F.width-2*MARGIN,min:16,role:'pool'});
}
function survivorCard(ctx,L,T,F,card){
  const y=nameplate(ctx,L,T,F,`${card.season} · Week ${card.week}`),bottom=dateline(ctx,L,T,F,card),c=card.counts;
  const at=lede(ctx,L,T,F,y,{kicker:'Survivor pool',status:stampOf(card),headline:`${c.active} of ${card.fieldSize}`,second:'still in',dek:statusDek(card.status),dekLines:qualified(card.status)?3:2,headlineSize:F.id==='square'?140:F.id==='story'?200:170});
  const fig=figures(ctx,L,T,F,[{label:'Total field',value:String(card.fieldSize)},{label:'Out',value:String(c.out)},{label:'Submitted',value:String(c.submitted)},{label:'Pending',value:String(c.pending),accent:c.pending>0}],at,{height:F.id==='square'?104:132});
  survivorTable(ctx,L,T,F,card.rows,fig+18,bottom-20,{maxRow:F.id==='story'?250:F.id==='square'?110:190});
}
function swingsCard(ctx,L,T,F,card){
  const y=nameplate(ctx,L,T,F,`${card.season} · Week ${card.week}`),bottom=dateline(ctx,L,T,F,card),n=card.games.length;
  // Like the other cards, a state that is not cleanly live or final is said under the headline, flags and all; and the
  // field's split is promised only when the field was published. A game in progress is still open, not "to play".
  const q=qualified(card.status),field=card.games.some(g=>g.away?.field||g.home?.field);
  const dek=q?statusDek(card.status):n?(field?'The games the tracked entries disagree on, with the published field’s split.':'The games the tracked entries disagree on. The field’s picks were not published this week.'):'The race is decided by finalized results and, if needed, the tiebreak.';
  const at=lede(ctx,L,T,F,y,{kicker:'Swing games',status:stampOf(card),headline:n?`${n} still open`:'None remain',dek,dekLines:q?3:2,headlineSize:F.id==='square'?128:F.id==='story'?170:150});
  if(n)swingRows(ctx,L,T,F,card.games,at,bottom-18,SWING_ROWS[F.id]);
}
// Both contests on one card, each under its own kicker and stamp, so neither status stands for the other.
function dashboardCard(ctx,L,T,F,card){
  const W=F.width,y=nameplate(ctx,L,T,F,`${card.season} · ${card.pickem.week===card.survivor.week?`Week ${card.pickem.week}`:'Weekly dashboard'}`);
  const bottom=dateline(ctx,L,T,F,card,`Snapshot ${card.snapshot} · Pick’em rev. ${card.revision} · Survivor rev. ${card.survivorRevision}`),span=bottom-y,split=y+Math.round(span*(F.id==='square'?0.56:0.58));
  const part=(top,end,kicker,sub,headline,second)=>{
    const shown=stampOf(card,sub.status);stamp(ctx,L,T,shown.label,shown.tone,W-MARGIN,top+52,{size:24,max:430});
    put(ctx,L,`${kicker} · Week ${sub.week}`,MARGIN,top+52,{size:26,weight:700,family:TEXT,track:.1,upper:true,color:T.ink2,max:470,min:16,role:'kicker'});
    const size=F.id==='story'?150:F.id==='square'?70:104,base=top+(F.id==='square'?60:70)+Math.round(size*0.8),h=put(ctx,L,headline,MARGIN,base,{size,upper:true,color:T.ink,max:W-2*MARGIN-(second?250:0),min:Math.round(size*0.5),role:'headline'});
    if(second)put(ctx,L,second,MARGIN+h.width+22,base,{size:Math.round(size*0.5),upper:true,color:T.accentInk,max:W-2*MARGIN-h.width-22,min:20,role:'second'});
    // A contest that is not cleanly LIVE or FINAL says why, on its own line under its own headline.
    if(!qualified(sub.status))return base+(F.id==='square'?14:22);
    const ds=F.id==='square'?22:26,face={weight:500,family:TEXT},room=W-2*MARGIN,dek=statusDek(sub.status);
    // The status is spelled out in full: one line, set a little smaller if need be; where it still does not fit, two
    // lines broken between its parts (the wrapping the other cards use) rather than cut with an ellipsis.
    let dekSize=ds,floor=ds-4,lines=[dek];
    if(fit(ctx,dek,{size:ds,...face,max:room,min:floor}).truncated){dekSize=floor;ctx.font=fontOf(face,dekSize);lines=wrapText(ctx,dek,room,2)}
    lines.forEach((line,i)=>put(ctx,L,line,MARGIN,base+Math.round(ds*1.5)+i*Math.round(dekSize*1.3),{size:dekSize,...face,color:T.ink2,max:room,min:floor,role:'dek'}));
    return base+Math.round(ds*1.5)+(lines.length-1)*Math.round(dekSize*1.3)+(F.id==='square'?12:18);
  };
  const lead=groupLead(card.pickem),pk=part(y,split,'Pick’em',card.pickem,lead.names,lead.all?`at ${lead.record}`:lead.record);
  standingsTable(ctx,L,T,F,card.pickem.rows,pk,split-16,{maxRow:F.id==='story'?170:96});
  rule(ctx,MARGIN,split,W-2*MARGIN,8,T.ink);
  const c=card.survivor.counts,sv=part(split+8,bottom,'Survivor',card.survivor,`${c.active} of ${card.survivor.fieldSize}`,'still in');
  survivorTable(ctx,L,T,F,card.survivor.rows,sv,bottom-14,{maxRow:F.id==='story'?170:92});
}

const PAINT={pickem:pickemCard,results:resultsCard,survivor:survivorCard,swings:swingsCard,dashboard:dashboardCard};
export const CARD_KINDS=Object.freeze(Object.keys(PAINT));
// The picture's description. The Swing Games card's own was written for the picture it used to draw, which printed what
// each result would do; the Studio's shows the matchups, the tracked picks and, when it was published, the field's split.
export const altFor=card=>card?.contest==='swings'&&typeof card.alt==='string'
  ?card.alt.replace('Game matchups, tracked picks, field ownership and rooting impact shown.',card.games?.some(g=>g.away?.field||g.home?.field)?'Game matchups, tracked picks and the field’s split shown.':'Game matchups and tracked picks shown.')
  :card?.alt??'';
// The names on a card that hold the word a snapshot must not say (an entry called "Live Wire"), longest first. A name
// that is nothing but that word cannot be told from the status in a line of text, so it is not kept: the status wins.
function namesWithTheWord(card){
  const found=new Set();
  const walk=(node,depth)=>{
    if(!node||typeof node!=='object'||depth>6)return;
    for(const [key,value] of Array.isArray(node)?node.entries():Object.entries(node)){
      if(key==='name'&&typeof value==='string'&&/\blive\b/i.test(value)&&!/^\s*live\s*$/i.test(value))found.add(value);
      else if(value&&typeof value==='object')walk(value,depth+1);
    }
  };
  walk(card,0);
  return[...found].sort((a,b)=>b.length-a.length);
}
// The page's line of totals ("8 of 14 games final · 2 live") counts the games the feed describes as in progress, and
// the feed describes a suspended game so. That count is the page's and stays as it is there (HDC-11). On a card,
// which leaves the page, the games the feed has halted and the games the page will not count for another reason are
// said apart from the games being played. games: the snapshot's own counts; with none to say apart, or counts that
// do not add up, the line is returned as it was.
export function apartFromPlaying(text,games){
  const some=n=>Number.isInteger(n)&&n>0?n:0;
  const live=games?.live,halted=some(games?.halted),unverified=some(games?.unverified);
  if(typeof text!=='string'||!Number.isInteger(live)||halted+unverified<1||halted+unverified>live)return text;
  const playing=live-halted-unverified,said=[playing?`${playing} live`:'',halted?`${halted} halted`:'',unverified?`${unverified} unverified`:''].filter(Boolean).join(' · ');
  return text.replace(new RegExp(`(\\d+ of \\d+ games final(?: · \\d+ void)?) · ${live} live\\b`),`$1 · ${said}`);
}
// A card as it is shared: the same card, with its words made a snapshot's. The first line of the share text also says
// when the snapshot was taken, in the device's own time zone with its name; the summary already ends with that line.
// An address is left exactly as it is.
// snapshot (optional): what the card was built from; its game counts let the line of totals say halted games apart.
export function asShared(card,snapshot=null){
  if(!card||card.ok!==true)return card;
  const games=card.contest==='dashboard'?snapshot?.pickem?.games:snapshot?.games,apart=text=>apartFromPlaying(text,games);
  const status=st=>st&&typeof st.detail==='string'&&apart(st.detail)!==st.detail?{...st,detail:apart(st.detail)}:st;
  if(games){card={...card,...(card.status?{status:status(card.status)}:{}),summary:apart(card.summary),alt:apart(card.alt)};if(card.pickem?.status)card.pickem={...card.pickem,status:status(card.pickem.status)}}
  // A Pick'em week that has not started is said so: its stamp is outlined NOT STARTED, not "as of" a time on the filled stamp
  // of a week in progress, and its words never call it in progress. Survivor's own status is left as the card builder made it.
  const dash=card.contest==='dashboard',idle=card.contest!=='survivor'&&notStarted(games)&&(dash?card.pickem?.status:card.status)?.label==='LIVE';
  if(idle){const said=st=>({...st,label:'NOT STARTED',tone:'idle'});card=dash?{...card,pickem:{...card.pickem,status:said(card.pickem.status)}}:{...card,status:said(card.status)}}
  const keep=namesWithTheWord(card);
  // A line's words are a snapshot's, except inside an entry's name, which is left as its owner wrote it.
  const snapshotLine=line=>{
    let parts=[line];
    for(const name of keep)parts=parts.flatMap(part=>typeof part!=='string'?[part]:part.split(name).flatMap((piece,i)=>i?[{name},piece]:[piece]));
    return parts.map(part=>typeof part==='string'?snapshotWords(part,{idle,dashboard:dash}):part.name).join('');
  };
  const words=text=>typeof text==='string'?text.split('\n').map(line=>/^https?:\/\//.test(line)?line:snapshotLine(line)).join('\n'):text;
  const when=typeof card.snapshot==='string'&&card.snapshot.trim()?card.snapshot.trim():'';
  const [first='',...rest]=String(card.shareText??'').split('\n');
  const head=words(first)+(when&&!first.includes(when)?` · snapshot ${when}`:'');
  // The description read to someone who cannot see the picture ends with the snapshot time the picture carries.
  const said=words(altFor(card)),alt=when&&typeof said==='string'&&!said.includes(when)?`${said}${/[.!?]$/.test(said)?'':'.'} Snapshot ${when}.`:said;
  return{...card,shareText:[head,...rest].join('\n'),summary:words(card.summary),alt};
}
// Draws a built card (card.ok true) on a Canvas 2D context of the format's size and returns what was drawn.
export function drawStudioCard(ctx,card,{format='post',look='paper'}={}){
  const F=isFormat(format)?FORMATS[format]:FORMATS.post,T=isLook(look)?LOOKS[look]:LOOKS.paper,paint=listed(PAINT,card?.contest)?PAINT[card.contest]:null;
  if(!card||card.ok!==true||!paint)throw new Error('there is no card to draw');
  const L={width:F.width,height:F.height,format:F.id,look:T.id,contest:card.contest,texts:[]};
  ctx.save();
  rule(ctx,0,0,F.width,F.height,T.bg);
  paint(ctx,L,T,F,card);
  ctx.restore();
  return L;
}
