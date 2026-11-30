// Share Studio renderer: every shareable card drawn in the Pool Center look (pool-center.css): a printed sports page with
// a nameplate over a heavy rule, a kicker, a gothic headline, a dek, hairline tables and a dateline. Flat ink on paper,
// no images, gradients or shadows, so drawing never needs the network and can never taint the canvas. Three formats
// (Post 4:5, Story 9:16, Square 1:1) and two looks (Paper, Night). No DOM and no scoring: a card is drawn only from the
// model share-card.js, swing-card.js or results-card.js already built and checked, so the picture says exactly what the
// card's text says. Every string is fitted to the column it is given: set smaller down to a floor, then cut with an
// ellipsis, never drawn past its column or off the card; the drawing returns what it drew and where, for the tests.
import {wrapText} from './share-card.js?v=2';

export const FORMATS=Object.freeze({
  post:Object.freeze({id:'post',label:'Post',ratio:'4:5',width:1080,height:1350}),
  story:Object.freeze({id:'story',label:'Story',ratio:'9:16',width:1080,height:1920}),
  square:Object.freeze({id:'square',label:'Square',ratio:'1:1',width:1080,height:1080})
});
// The same inks as the page's two themes.
export const LOOKS=Object.freeze({
  paper:Object.freeze({id:'paper',label:'Paper',bg:'#F3EFE6',ink:'#17140F',ink2:'#4A4338',ink3:'#6B6355',hair:'#D8CFBD',sunken:'#E8E2D4',accent:'#C8281B',accentInk:'#A62114',win:'#17713F',loss:'#A62114',warn:'#7A5200'}),
  night:Object.freeze({id:'night',label:'Night',bg:'#13110E',ink:'#F4EFE5',ink2:'#C4BBAB',ink3:'#9A9181',hair:'#3A342B',sunken:'#28241E',accent:'#EE4B35',accentInk:'#FF7A64',win:'#57D08F',loss:'#FF8A75',warn:'#F0B94F'})
});
// The faces the cards are set in (the page's own, served from assets/fonts). share-ui.js asks the browser to load each
// before drawing; where one is missing the stacks below fall back to a condensed or plain system face.
export const FONT_FACES=Object.freeze(['400 96px "League Gothic"','500 32px "Public Sans"','700 32px "Public Sans"','italic 400 32px "Gelasio"']);
const DISPLAY='"League Gothic","Arial Narrow","Roboto Condensed",sans-serif-condensed,Impact,sans-serif',TEXT='"Public Sans",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif',SERIF='"Gelasio",Georgia,"Times New Roman",serif';
export const MARGIN=64;
// The smallest type on a card, in card pixels: about 6.5pt when the 1080px card fills a phone's width.
export const MIN_TYPE=18;
// How many Swing Games a card lists before the rest are counted in one line.
export const SWING_ROWS=Object.freeze({post:5,story:8,square:3});
const TONE={ok:'win',final:'ink',warn:'warn',bad:'loss'};

// ---- Type. One helper sets, fits and records every string.
const fontOf=(o,size)=>`${o.italic?'italic ':''}${o.weight||400} ${size}px ${o.family||DISPLAY}`;
// Width with tracking: the canvas letterSpacing property is not in every browser, so tracked labels are spaced by hand.
function widthOf(ctx,text,track,size){const w=ctx.measureText(text).width;return track?w+track*size*Math.max(0,[...text].length-1):w}
function fit(ctx,value,o){
  // Nothing is set smaller than MIN_TYPE (unless it was asked for smaller): a string that still does not fit is cut.
  let text=o.upper?String(value??'').toUpperCase():String(value??''),size=o.size;const min=Math.min(size,Math.max(MIN_TYPE,o.min??Math.round(size*0.6))),max=o.max??Infinity,track=o.track||0;
  for(;;){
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
// A status as a printed stamp: an outlined box, or a filled one for FINAL. Returns its width; drawn ending at xRight.
function stamp(ctx,L,T,label,tone,xRight,baseline,{size=28,max=520}={}){
  const o={size,weight:700,family:TEXT,track:.08,upper:true,max:max-28,min:18},f=fit(ctx,label,o),w=f.width+28,h=Math.round(f.size*1.62),x=xRight-w,y=baseline-Math.round(f.size*1.12),color=T[TONE[tone]||'ink2'];
  if(tone==='final'){rule(ctx,x,y,w,h,T.ink);put(ctx,L,label,x+14,baseline,{...o,color:T.bg,role:'stamp'})}
  else{rule(ctx,x,y,w,3,color);rule(ctx,x,y+h-3,w,3,color);rule(ctx,x,y,3,h,color);rule(ctx,x+w-3,y,3,h,color);put(ctx,L,label,x+14,baseline,{...o,color,role:'stamp'})}
  return w;
}

// ---- The page furniture: nameplate, kicker and stamp, headline, dek, dateline.
function nameplate(ctx,L,T,F,issue){
  const W=F.width,top=F.id==='story'?150:MARGIN-8;
  put(ctx,L,'Pool Center',MARGIN,top+62,{size:70,upper:true,color:T.ink,max:480,role:'brand'});
  put(ctx,L,issue,W-MARGIN,top+54,{size:26,weight:700,family:TEXT,track:.1,upper:true,color:T.ink2,align:'right',max:440,role:'issue'});
  rule(ctx,MARGIN,top+80,W-2*MARGIN,8,T.ink);rule(ctx,MARGIN,top+94,W-2*MARGIN,2,T.ink);
  return top+96;
}
function dateline(ctx,L,T,F,card,meta){
  const W=F.width,bottom=F.height-(F.id==='story'?190:MARGIN-8),top=bottom-88;
  rule(ctx,MARGIN,top,W-2*MARGIN,2,T.ink);
  put(ctx,L,meta||`Snapshot ${card.snapshot} · revision ${card.revision}`,MARGIN,top+40,{size:24,weight:700,family:TEXT,track:.06,upper:true,color:T.ink2,max:W-2*MARGIN,min:15,role:'snapshot'});
  put(ctx,L,card.linkLabel,MARGIN,top+78,{size:25,weight:500,family:TEXT,color:T.ink3,max:W-2*MARGIN,min:16,role:'site'});
  return top;
}
// The kicker with the status stamp at its right, the headline under it, then up to two lines of dek. Returns the y below.
function lede(ctx,L,T,F,y,{kicker,status,headline,second=null,dek=null,dekLines=2,headlineSize}){
  const W=F.width,span=W-2*MARGIN,size=headlineSize||(F.id==='square'?150:F.id==='story'?210:184);
  const sw=status?stamp(ctx,L,T,status.label,status.tone,W-MARGIN,y+56):0;
  put(ctx,L,kicker,MARGIN,y+56,{size:28,weight:700,family:TEXT,track:.12,upper:true,color:T.accentInk,max:span-sw-24,min:18,role:'kicker'});
  // The headline is fitted first, so a long one set smaller sits on its own baseline and everything under it moves up.
  const fitted=fit(ctx,headline,{size,upper:true,max:span,min:Math.round(size*0.42)});
  let at=y+78+Math.round(fitted.size*0.8);
  put(ctx,L,headline,MARGIN,at,{size:fitted.size,upper:true,color:T.ink,max:span,min:fitted.size,role:'headline'});
  if(second){const s2=Math.round(size*0.44);at+=Math.round(s2*1.06);put(ctx,L,second,MARGIN,at,{size:s2,upper:true,color:T.accentInk,max:span,min:Math.round(s2*0.6),role:'second'})}
  if(dek){
    // The dek is set a little smaller before any of it is cut: a qualified status is spelled out in full where it can be.
    let ds=F.id==='square'?30:34,lines;
    for(const floor=ds-8;;ds-=2){ctx.font=fontOf({italic:true,family:SERIF},ds);lines=wrapText(ctx,dek,span,dekLines);if(!lines[lines.length-1]?.endsWith('…')||ds<=floor)break}
    at+=Math.round(ds*0.5);
    for(const line of lines){at+=Math.round(ds*1.24);put(ctx,L,line,MARGIN,at,{size:ds,italic:true,family:SERIF,color:T.ink2,max:span,min:ds,role:'dek'})}
  }
  return at+26;
}
const statusDek=st=>[...(st.flags||[]),st.detail].filter(Boolean).join(' · ');
// A status that is anything but a clean LIVE or FINAL: its qualifiers and its detail are then the dek, on up to three lines.
const qualified=st=>st.tone==='warn'||st.tone==='bad'||(st.flags||[]).length>0;

// ---- Bodies.
// The tracked group as a table: place, entry (with what its record alone does not say), record, full-pool rank.
function standingsTable(ctx,L,T,F,rows,top,bottom,{maxRow=150}={}){
  const W=F.width,n=rows.length,rowH=Math.max(48,Math.min(maxRow,Math.floor((bottom-top)/n))),lead=rows.some(r=>!r.leader);
  rule(ctx,MARGIN,top,W-2*MARGIN,3,T.ink);
  rows.forEach((r,i)=>{
    // Type follows the row's height up to what the columns can hold: the card is 1080 wide on every format.
    const y=top+i*rowH,hot=lead&&r.leader,nameSize=Math.min(64,Math.round(rowH*0.36)),noteSize=Math.max(20,Math.min(28,Math.round(rowH*0.19))),recordSize=Math.min(124,Math.round(rowH*0.66)),base=y+Math.round(rowH/2+recordSize*0.3);
    if(i)rule(ctx,MARGIN,y,W-2*MARGIN,2,T.hair);
    if(hot)rule(ctx,MARGIN,y+3,10,rowH-3,T.accent);
    put(ctx,L,r.place,MARGIN+30,base-Math.round(recordSize*0.08),{size:Math.min(46,Math.round(rowH*0.3)),weight:700,family:TEXT,color:hot?T.accentInk:T.ink3,max:96,role:'place'});
    put(ctx,L,r.name,MARGIN+140,(r.note?base-Math.round(noteSize*0.72):base)-Math.round(recordSize*0.08),{size:nameSize,weight:700,family:TEXT,color:T.ink,max:r.overall?330:560,min:Math.max(26,Math.round(nameSize*0.6)),role:'name'});
    if(r.note)put(ctx,L,r.note,MARGIN+140,base+Math.round(noteSize*0.62),{size:noteSize,weight:500,family:TEXT,color:T.ink3,max:r.overall?330:560,min:16,role:'note'});
    put(ctx,L,r.record,W-MARGIN-(r.overall?250:0),base,{size:recordSize,color:T.ink,align:'right',max:200,role:'record'});
    if(r.overall){
      put(ctx,L,r.overall,W-MARGIN,base-Math.round(noteSize*0.72)-Math.round(recordSize*0.08),{size:Math.min(46,Math.round(rowH*0.3)),weight:700,family:TEXT,color:T.ink,align:'right',max:220,role:'overall'});
      put(ctx,L,`${r.overallOf} overall`,W-MARGIN,base+Math.round(noteSize*0.62),{size:noteSize,weight:500,family:TEXT,color:T.ink3,align:'right',max:220,min:16,role:'overall-of'});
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
const SURVIVOR_TONE={ALIVE:'ok',LIVE:'warn',PENDING:'warn',RULING:'warn',HOLD:'bad',OUT:'bad'};
function survivorTable(ctx,L,T,F,rows,top,bottom,{maxRow=140}={}){
  const W=F.width,n=rows.length,rowH=Math.max(48,Math.min(maxRow,Math.floor((bottom-top)/n))),roomy=rowH>=84;
  rule(ctx,MARGIN,top,W-2*MARGIN,3,T.ink);
  rows.forEach((r,i)=>{
    const y=top+i*rowH,base=y+Math.round(rowH*(roomy?0.5:0.66)),nameSize=Math.min(64,Math.round(rowH*(roomy?0.34:0.44))),noteSize=Math.max(20,Math.min(30,Math.round(rowH*0.18)));
    if(i)rule(ctx,MARGIN,y,W-2*MARGIN,2,T.hair);
    const sw=stamp(ctx,L,T,r.status,SURVIVOR_TONE[r.status]||'warn',W-MARGIN,base+(roomy?4:0),{size:Math.max(18,Math.min(34,Math.round(rowH*(roomy?0.2:0.3)))),max:240});
    put(ctx,L,r.team||'No pick',W-MARGIN-sw-26,base+(roomy?Math.round(rowH*0.08):0),{size:r.team?Math.min(110,Math.round(rowH*(roomy?0.5:0.6))):Math.min(34,Math.round(rowH*(roomy?0.24:0.3))),family:r.team?DISPLAY:TEXT,weight:r.team?400:700,color:r.team?T.ink:T.ink3,align:'right',max:200,role:'team'});
    put(ctx,L,r.name,MARGIN+4,base,{size:nameSize,weight:700,family:TEXT,color:T.ink,max:470,min:Math.max(26,Math.round(nameSize*0.6)),role:'name'});
    if(r.note&&roomy)put(ctx,L,r.note,MARGIN+4,base+Math.round(noteSize*1.5),{size:noteSize,weight:500,family:TEXT,color:T.ink3,max:W-2*MARGIN-8,min:16,role:'note'});
  });
  const end=top+n*rowH;rule(ctx,MARGIN,end,W-2*MARGIN,2,T.hair);
  return end;
}
// One Swing Game per row: the two teams with the field's split between them as a bar, and who is on each side beneath.
function swingRows(ctx,L,T,F,games,top,bottom,limit){
  const W=F.width,span=W-2*MARGIN,shown=games.slice(0,limit),more=games.length-shown.length,room=bottom-top-(more?54:0),rowH=Math.max(108,Math.min(F.id==='story'?176:150,Math.floor(room/Math.max(1,shown.length))));
  const names=s=>s.pickers.length?s.pickers.map(p=>p.name+(p.out?' (out)':'')).join(', '):'No tracked pick';
  rule(ctx,MARGIN,top,span,3,T.ink);
  shown.forEach((g,i)=>{
    const y=top+i*rowH,base=y+Math.round(rowH*0.52),code=Math.round(rowH*0.5),pct=Math.round(rowH*0.3),small=Math.max(19,Math.round(rowH*0.17)),barX=MARGIN+250,barW=span-500,a=g.away,h=g.home;
    if(i)rule(ctx,MARGIN,y,span,2,T.hair);
    put(ctx,L,a.team,MARGIN,base,{size:code,color:T.ink,max:130,role:'team'});
    put(ctx,L,h.team,W-MARGIN,base,{size:code,color:T.ink,align:'right',max:130,role:'team'});
    if(a.field&&h.field){
      put(ctx,L,`${a.field.pct}%`,barX-16,base-4,{size:pct,color:a.field.pct<=35?T.warn:T.ink2,align:'right',max:100,role:'share'});
      put(ctx,L,`${h.field.pct}%`,barX+barW+16,base-4,{size:pct,color:h.field.pct<=35?T.warn:T.ink2,max:100,role:'share'});
      rule(ctx,barX,base-Math.round(pct*0.72),barW,Math.round(pct*0.56),T.sunken);rule(ctx,barX,base-Math.round(pct*0.72),Math.round(barW*a.field.pct/100),Math.round(pct*0.56),T.ink3);
    }else put(ctx,L,g.live?`${g.awayScore??'—'}–${g.homeScore??'—'}`:'at',W/2,base-4,{size:pct,color:T.ink3,align:'center',max:barW,role:'versus'});
    put(ctx,L,names(a),MARGIN,base+Math.round(small*1.7),{size:small,weight:700,family:TEXT,color:T.ink2,max:span/2-150,min:15,role:'pickers'});
    put(ctx,L,names(h),W-MARGIN,base+Math.round(small*1.7),{size:small,weight:700,family:TEXT,color:T.ink2,align:'right',max:span/2-150,min:15,role:'pickers'});
    put(ctx,L,g.live?`${g.awayScore??'—'}–${g.homeScore??'—'} · ${g.status}`:g.status,W/2,base+Math.round(small*1.7),{size:small,weight:500,family:TEXT,color:g.live?T.accentInk:T.ink3,align:'center',max:270,min:14,role:'status'});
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
  const q=qualified(card.status),at=lede(ctx,L,T,F,y,{kicker:'Pick’em standings',status:card.status,headline:lead.names,second,dekLines:q?3:2,
    dek:q?statusDek(card.status):[first?.overall&&!lead.all?`${first.overall} ${first.overallOf} in the full pool`:null,card.status.detail].filter(Boolean).join(' · ')});
  const end=standingsTable(ctx,L,T,F,card.rows,at,bottom-(F.id==='square'?44:64),{maxRow:ROW_MAX[F.id]});
  put(ctx,L,card.fieldNote||`${card.fieldSize} entries in the published pool`,MARGIN,Math.min(end+40,bottom-18),{size:24,weight:500,family:TEXT,color:T.ink3,max:F.width-2*MARGIN,min:16,role:'pool'});
}
function resultsCard(ctx,L,T,F,card){
  const y=nameplate(ctx,L,T,F,`${card.season} · Week ${card.week}`),bottom=dateline(ctx,L,T,F,card);
  const second=card.level?`at ${card.record}`:`${card.winners.length>1?'share the group lead':'wins the group'} at ${card.record}`;
  const at=lede(ctx,L,T,F,y,{kicker:'Weekly results',status:card.status,headline:card.headline,second,dek:[card.overall&&!card.level&&card.winners.length===1?card.overall:null,card.status.detail].filter(Boolean).join(' · ')});
  const end=standingsTable(ctx,L,T,F,card.rows,at,bottom-(F.id==='square'?44:64),{maxRow:ROW_MAX[F.id]});
  put(ctx,L,card.fieldNote||`${card.fieldSize} entries in the published pool`,MARGIN,Math.min(end+40,bottom-18),{size:24,weight:500,family:TEXT,color:T.ink3,max:F.width-2*MARGIN,min:16,role:'pool'});
}
function survivorCard(ctx,L,T,F,card){
  const y=nameplate(ctx,L,T,F,`${card.season} · Week ${card.week}`),bottom=dateline(ctx,L,T,F,card),c=card.counts;
  const at=lede(ctx,L,T,F,y,{kicker:'Survivor pool',status:card.status,headline:`${c.active} of ${card.fieldSize}`,second:'still in',dek:statusDek(card.status),dekLines:qualified(card.status)?3:2,headlineSize:F.id==='square'?140:F.id==='story'?200:170});
  const fig=figures(ctx,L,T,F,[{label:'Total field',value:String(card.fieldSize)},{label:'Out',value:String(c.out)},{label:'Submitted',value:String(c.submitted)},{label:'Pending',value:String(c.pending),accent:c.pending>0}],at,{height:F.id==='square'?104:132});
  survivorTable(ctx,L,T,F,card.rows,fig+18,bottom-20,{maxRow:F.id==='story'?250:F.id==='square'?110:190});
}
function swingsCard(ctx,L,T,F,card){
  const y=nameplate(ctx,L,T,F,`${card.season} · Week ${card.week}`),bottom=dateline(ctx,L,T,F,card),n=card.games.length;
  const at=lede(ctx,L,T,F,y,{kicker:'Swing games',status:card.status,headline:n?`${n} still to play`:'None remain',dek:n?'The games the tracked entries disagree on, with the published field’s split.':'The race is decided by finalized results and, if needed, the tiebreak.',headlineSize:F.id==='square'?128:F.id==='story'?170:150});
  if(n)swingRows(ctx,L,T,F,card.games,at,bottom-18,SWING_ROWS[F.id]);
}
// Both contests on one card, each under its own kicker and stamp, so neither status stands for the other.
function dashboardCard(ctx,L,T,F,card){
  const W=F.width,y=nameplate(ctx,L,T,F,`${card.season} · ${card.pickem.week===card.survivor.week?`Week ${card.pickem.week}`:'Weekly dashboard'}`);
  const bottom=dateline(ctx,L,T,F,card,`Snapshot ${card.snapshot} · Pick’em rev. ${card.revision} · Survivor rev. ${card.survivorRevision}`),span=bottom-y,split=y+Math.round(span*(F.id==='square'?0.56:0.58));
  const part=(top,end,kicker,sub,headline,second)=>{
    stamp(ctx,L,T,sub.status.label,sub.status.tone,W-MARGIN,top+52,{size:24,max:430});
    put(ctx,L,`${kicker} · Week ${sub.week}`,MARGIN,top+52,{size:26,weight:700,family:TEXT,track:.12,upper:true,color:T.accentInk,max:470,min:16,role:'kicker'});
    const size=F.id==='story'?150:F.id==='square'?70:104,base=top+(F.id==='square'?60:70)+Math.round(size*0.8),h=put(ctx,L,headline,MARGIN,base,{size,upper:true,color:T.ink,max:W-2*MARGIN-(second?250:0),min:Math.round(size*0.5),role:'headline'});
    if(second)put(ctx,L,second,MARGIN+h.width+22,base,{size:Math.round(size*0.5),upper:true,color:T.accentInk,max:W-2*MARGIN-h.width-22,min:20,role:'second'});
    // A contest that is not cleanly LIVE or FINAL says why, on its own line under its own headline.
    if(!qualified(sub.status))return base+(F.id==='square'?14:22);
    const ds=F.id==='square'?22:26;
    put(ctx,L,statusDek(sub.status),MARGIN,base+Math.round(ds*1.5),{size:ds,italic:true,family:SERIF,color:T.ink2,max:W-2*MARGIN,min:ds-4,role:'dek'});
    return base+Math.round(ds*1.5)+(F.id==='square'?12:18);
  };
  const lead=groupLead(card.pickem),pk=part(y,split,'Pick’em',card.pickem,lead.names,lead.all?`at ${lead.record}`:lead.record);
  standingsTable(ctx,L,T,F,card.pickem.rows,pk,split-16,{maxRow:F.id==='story'?170:96});
  rule(ctx,MARGIN,split,W-2*MARGIN,8,T.ink);
  const c=card.survivor.counts,sv=part(split+8,bottom,'Survivor',card.survivor,`${c.active} of ${card.survivor.fieldSize}`,'still in');
  survivorTable(ctx,L,T,F,card.survivor.rows,sv,bottom-14,{maxRow:F.id==='story'?170:92});
}

const PAINT={pickem:pickemCard,results:resultsCard,survivor:survivorCard,swings:swingsCard,dashboard:dashboardCard};
export const CARD_KINDS=Object.freeze(Object.keys(PAINT));
// Draws a built card (card.ok true) on a Canvas 2D context of the format's size and returns what was drawn.
export function drawStudioCard(ctx,card,{format='post',look='paper'}={}){
  const F=FORMATS[format]||FORMATS.post,T=LOOKS[look]||LOOKS.paper,paint=PAINT[card?.contest];
  if(!card||card.ok!==true||!paint)throw new Error('there is no card to draw');
  const L={width:F.width,height:F.height,format:F.id,look:T.id,contest:card.contest,texts:[]};
  ctx.save();
  rule(ctx,0,0,F.width,F.height,T.bg);
  paint(ctx,L,T,F,card);
  ctx.restore();
  return L;
}
