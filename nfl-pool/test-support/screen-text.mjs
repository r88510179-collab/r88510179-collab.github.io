// Writes what a visitor would read on every screen, in every moment of the sample week, as plain text: one file for each,
// <moment>-<view>.txt, in the folder given. Hidden parts are left out, a block is a line, table cells are parted by " | ",
// a button is in [brackets] ([*pressed*]), a menu shows its choice with ▾, upper case is as the stylesheet writes it.
//   node nfl-pool/test-support/screen-text.mjs <folder>
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {open,VIEWS} from './whole-page.mjs'
const out=process.argv[2];if(!out){console.error('usage: node screen-text.mjs <folder>');process.exit(2)}
mkdirSync(out,{recursive:true})
let files=0,problems=0
const write=(name,page,note)=>{writeFileSync(join(out,name+'.txt'),`${note}\n${'='.repeat(note.length)}\n${page.text()}\n`);files++}
for(const moment of['pre','live','auto','final']){
  const page=await open({moment})
  if(moment==='auto')await page.advance(65000)
  const when=new Date(page.clock.now).toLocaleString('en-US',{timeZone:'America/New_York',weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
  for(const view of VIEWS){
    await page.visit(view);await page.settle(900)
    write(`${moment}-${view}`,page,`${moment} · ${view} · the page's clock says ${when} ET`)
    if(view==='whatif'){const sides=page.visible('#whatifGames button');if(sides.length){await page.press(sides[0]);if(sides.length>3)await page.press(sides.at(-1));write(`${moment}-whatif-picked`,page,`${moment} · whatif, after pressing ${sides.length>3?'the first and the last side offered':'the first side offered'}`)}}
    if(view==='compare'&&page.shown('#compareNow')){await page.press('#compareNow');write(`${moment}-compare-chooser`,page,`${moment} · compare, with the chooser open`);const quick=page.visible('#compareQuick button,#compareQuick a');if(quick.length){await page.press(quick[0]);write(`${moment}-compare-chosen`,page,`${moment} · compare, after the first quick choice`)}}
    if(view==='more'){await page.press('[data-dash-customize]');write(`${moment}-more-customize`,page,`${moment} · more, with Customize Home open`);await page.key('Escape')}
  }
  if(page.problems.length||page.said.error.length){problems+=page.problems.length+page.said.error.length;for(const x of[...page.problems,...page.said.error])console.error(`${moment}: ${String(x).slice(0,400)}`)}
  page.close()
}
{ // The tour, as a first visit sees it.
  const page=await open({moment:'live',tour:true});await page.settle(1500)
  write('live-home-first-visit',page,'live · home, on a first visit (the tour)');page.close()
}
console.log(`${files} files in ${out}${problems?`, ${problems} problems on the way`:''}`)
