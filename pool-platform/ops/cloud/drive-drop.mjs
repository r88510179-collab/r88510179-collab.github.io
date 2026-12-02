// The client of drive-drop.gs: checks that the "Commercial Pool Backups" Google Drive folder is there, and stores one
// verified, age-encrypted package in it, checking the drop's answer byte for byte (size and SHA-256 computed again
// from the stored file). The drop's URL and key are secrets: they are never printed, and only an
// https://script.google.com/macros/s/…/exec address is accepted (a test may allow its own loopback address).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export class DropError extends Error{constructor(message){super(message);this.name='DropError'}}
export const DROP_URL=/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,200}\/exec$/;
export const DROP_FOLDER='Commercial Pool Backups';
export const REHEARSAL_FOLDER='Rehearsals (synthetic)';
// The largest package the drop accepts (drive-drop.gs MAX_BYTES; a test holds the two equal).
export const MAX_BYTES=30*1024*1024;
const NAME=/^commercial-(prod|rehearsal-today|rehearsal-final)-\d{8}T\d{6}Z-\d{1,10}\.tar\.gz\.age$/;

// The same seven lines drive-drop.gs signs (empty where an operation has no value).
export const canonical=({op,name='',size='',sha256='',ts,nonce})=>['v1',op,name,size,sha256,ts,nonce].join('\n');
export const signRequest=({key,...fields})=>crypto.createHmac('sha256',Buffer.from(key,'utf8')).update(canonical(fields)).digest('hex');

function checkSettings({url,key,allowUrl}){
  if(!url||!allowUrl(url))throw new DropError('the Drive drop address is missing or is not an Apps Script web app address');
  if(typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key))throw new DropError('the Drive drop key is missing or malformed');
}
// One signed request, tried again only when the drop was busy or could not be reached (a fresh timestamp and nonce
// each time: the drop refuses a request it has seen). A refusal is final.
async function send({url,key,fields,extra={},now,fetchImpl,attempts}){
  let last='no answer';
  for(let attempt=1;attempt<=attempts;attempt++){
    const ts=now(),nonce=crypto.randomBytes(16).toString('hex');
    const body=JSON.stringify({v:1,...fields,ts,nonce,sig:signRequest({key,...fields,ts,nonce}),...extra});
    let answer;
    try{
      const response=await fetchImpl(url,{method:'POST',headers:{'content-type':'application/json'},body,redirect:'follow',signal:AbortSignal.timeout(300000)});
      const text=await response.text();
      try{answer=JSON.parse(text)}catch{answer={ok:false,error:`HTTP ${response.status}, not JSON`}}
      if(!answer||typeof answer!=='object')answer={ok:false,error:`HTTP ${response.status}, not an answer`};
    }catch(error){answer={ok:false,error:`unreachable (${error.cause?.code??error.name})`}}
    if(answer.ok===true)return answer;
    last=String(answer.error??'refused').slice(0,80);
    if(!/^(busy|unreachable|internal|HTTP 5\d\d)/.test(last))break;
  }
  throw new DropError(last);
}

// Is the folder there, and does the drop accept this key? Nothing is written.
export async function checkDrop({url,key,now=()=>Date.now(),fetchImpl=fetch,allowUrl=value=>DROP_URL.test(value),attempts=3}){
  checkSettings({url,key,allowUrl});
  let answer;
  try{answer=await send({url,key,fields:{op:'check'},now,fetchImpl,attempts})}
  catch(error){throw new DropError(`the Drive drop did not answer the check (${error.message})`)}
  if(answer.folder!==DROP_FOLDER)throw new DropError(`the Drive drop answers for a folder that is not "${DROP_FOLDER}"`);
  return{folder:answer.folder};
}

export async function dropToDrive({url,key,file,now=()=>Date.now(),fetchImpl=fetch,allowUrl=value=>DROP_URL.test(value),attempts=3}){
  checkSettings({url,key,allowUrl});
  const name=path.basename(file);
  if(!NAME.test(name))throw new DropError('only a Commercial backup package can be stored');
  const size=fs.statSync(file).size;
  if(size<1||size>MAX_BYTES)throw new DropError(`the package is ${size} bytes; the drop accepts 1 byte to ${MAX_BYTES/1048576} MB`);
  const bytes=fs.readFileSync(file);
  const sha256=crypto.createHash('sha256').update(bytes).digest('hex');
  let answer;
  try{answer=await send({url,key,fields:{op:'put',name,size,sha256},extra:{data:bytes.toString('base64')},now,fetchImpl,attempts})}
  catch(error){throw new DropError(`the Drive drop did not store the package (${error.message})`)}
  const folder=name.startsWith('commercial-rehearsal-')?REHEARSAL_FOLDER:DROP_FOLDER;
  if(answer.name!==name||answer.size!==size||answer.sha256!==sha256)throw new DropError('the drop stored a file that does not read back identically');
  if(answer.folder!==folder)throw new DropError(`the drop stored the package outside "${folder}"`);
  return{stored:true,name,size,sha256,id:String(answer.id??''),folder,retried:answer.existing===true};
}
