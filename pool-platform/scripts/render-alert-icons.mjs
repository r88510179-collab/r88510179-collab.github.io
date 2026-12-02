// Renders the Commercial app's raster icons from the SVG marks below (run from pool-platform/ with Playwright available:
// `node scripts/render-alert-icons.mjs`). The outputs are committed and listed in scripts/build.mjs STATIC_FILES; rerun
// only if a mark changes. An original mark for the Commercial product (no Personal Pool asset is used, README "Product
// boundary"): a white bell on a green disc. Android needs PNG notification icons and a white-on-transparent status-bar
// badge (it draws only the badge's alpha channel); iOS uses the apple-touch-icon for the Home Screen app and its
// notifications; the maskable icon keeps the mark inside the 80% safe zone on a full-bleed background.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const {chromium}=createRequire(import.meta.url)('playwright');
const HERE=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const BELL='M256 140c-11 0-20 9-20 20v8c-44 10-74 49-74 95v52l-24 34c-5 7 0 17 9 17h218c9 0 14-10 9-17l-24-34v-52c0-46-30-85-74-95v-8c0-11-9-20-20-20zM218 380h76c0 21-17 38-38 38s-38-17-38-38z';
const mark=({rounded})=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${rounded?112:0}" fill="#0a0d12"/>`+
  `<circle cx="256" cy="256" r="${rounded?184:172}" fill="#13a37f"/><path fill="#ffffff" d="${BELL}"/></svg>`;
const badge=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path fill="#ffffff" transform="translate(-24 -26) scale(1.1)" d="${BELL}"/></svg>`;
const jobs=[
  {file:'app-icon-192.png',size:192,svg:mark({rounded:true}),transparent:true},
  {file:'app-icon-512.png',size:512,svg:mark({rounded:true}),transparent:true},
  {file:'app-icon-maskable-512.png',size:512,svg:mark({rounded:false}),transparent:false},
  {file:'apple-touch-icon.png',size:180,svg:mark({rounded:false}),transparent:false},
  {file:'pool-alerts-badge-96.png',size:96,svg:badge,transparent:true}
];
const browser=await chromium.launch();
try{
  for(const job of jobs){
    const page=await browser.newPage({viewport:{width:job.size,height:job.size},deviceScaleFactor:1});
    await page.setContent(`<html><body style="margin:0;background:transparent"><div style="width:${job.size}px;height:${job.size}px">${job.svg.replace('<svg ',`<svg width="${job.size}" height="${job.size}" `)}</div></body></html>`);
    await page.locator('div').screenshot({path:path.join(HERE,job.file),omitBackground:job.transparent});
    await page.close();
    console.log(`wrote ${job.file}`);
  }
}finally{await browser.close()}
