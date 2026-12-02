// drive-drop.gs, run as Apps Script would run it: the script's own source in a separate JavaScript context, with
// in-memory stand-ins for the services it uses (Drive, properties, cache, lock, Utilities with Java-style signed byte
// arrays) and, for end-to-end use, a loopback web server that answers a POST the way a deployed web app does: with a
// redirect to the answer, which the client must follow.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import vm from 'node:vm';

export const SOURCE=fs.readFileSync(new URL('../../ops/cloud/drive-drop.gs',import.meta.url),'utf8');
export const FOLDER_ID='1y-LRP-e0CjpAkQC6uPwrEVc3B7JjFV9u';
// Apps Script byte arrays are Java bytes: numbers from -128 to 127.
const signed=buffer=>Array.from(buffer,byte=>byte>127?byte-256:byte);
const bytesOf=value=>typeof value==='string'?Buffer.from(value,'utf8'):Buffer.from(value.map(byte=>byte&255));
const iterator=items=>{let i=0;return{hasNext:()=>i<items.length,next:()=>items[i++]}};

export function appsScriptDrop({folderName='Commercial Pool Backups',onStore=null,listsNewFiles=true}={}){
  const properties=new Map(),cache=new Map(),logs=[];
  const state={busy:false,calls:0,locks:0};
  const allFiles=new Map();
  let nextId=1;
  const makeFolder=name=>{
    const folder={name,trashed:false,files:[],folders:[]};
    folder.api={
      getName:()=>folder.name,isTrashed:()=>folder.trashed,
      getFoldersByName:wanted=>iterator(folder.folders.filter(child=>child.name===wanted).map(child=>child.api)),
      createFolder:wanted=>{const child=makeFolder(wanted);folder.folders.push(child);return child.api},
      // Drive's search may not list a file created moments ago (listsNewFiles false shows that).
      getFilesByName:wanted=>iterator(folder.files.filter(file=>file.name===wanted&&(listsNewFiles||!file.fresh)).map(file=>file.api)),
      createFile:blob=>{
        const file={name:blob.name,bytes:[...blob.bytes],id:`drive-file-${nextId++}`,type:blob.type,trashed:false,fresh:true};
        file.api={getName:()=>file.name,getId:()=>file.id,isTrashed:()=>file.trashed,getBlob:()=>({getBytes:()=>[...file.bytes]})};
        folder.files.push(file);
        allFiles.set(file.id,file);
        onStore?.(file,folder,root);
        return file.api;
      }
    };
    return folder;
  };
  const root=makeFolder(folderName);
  const context={
    PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties.get(key)??null,setProperty:(key,value)=>{properties.set(key,String(value))},
      setProperties:values=>{for(const [key,value] of Object.entries(values))properties.set(key,String(value))}})},
    LockService:{getScriptLock:()=>({tryLock:()=>{state.locks++;return!state.busy},releaseLock:()=>{}})},
    CacheService:{getScriptCache:()=>({get:key=>cache.get(key)??null,put:(key,value)=>{cache.set(key,value)}})},
    Utilities:{
      DigestAlgorithm:{SHA_256:'SHA_256'},
      computeDigest:(algorithm,value)=>{if(algorithm!=='SHA_256')throw new Error('digest');return signed(crypto.createHash('sha256').update(bytesOf(value)).digest())},
      computeHmacSha256Signature:(value,key)=>signed(crypto.createHmac('sha256',bytesOf(key)).update(bytesOf(value)).digest()),
      base64Decode:text=>signed(Buffer.from(text,'base64')),
      newBlob:(bytes,type,name)=>({bytes:[...bytes],type,name}),
      getUuid:()=>crypto.randomUUID()
    },
    DriveApp:{getFolderById:id=>{if(id!==FOLDER_ID)throw new Error('no such folder');return root.api},
      getFileById:id=>{const file=allFiles.get(id);if(!file)throw new Error('no such file');return file.api}},
    ContentService:{MimeType:{JSON:'application/json'},createTextOutput:text=>({text,mimeType:null,setMimeType(type){this.mimeType=type;return this}})},
    Logger:{log:line=>logs.push(String(line))}
  };
  vm.createContext(context);
  vm.runInContext(SOURCE,context,{filename:'drive-drop.gs'});
  context.setupDrop();
  const key=properties.get('DROP_KEY');
  const post=text=>{state.calls++;const output=context.doPost({postData:{contents:text}});return{text:output.text,mimeType:output.mimeType}};
  return{
    key,logs,state,root,context,properties,cache,post,
    // The deployed web app, without the network: a fetch for the client's fetchImpl.
    fetch:async(url,init={})=>{
      if(init.method!=='POST'){const output=context.doGet();return{status:200,ok:true,text:async()=>output.text}}
      const {text}=post(String(init.body));
      return{status:200,ok:true,text:async()=>text};
    },
    filesIn:folder=>folder.files.filter(file=>!file.trashed).map(file=>({name:file.name,size:file.bytes.length,id:file.id})),
    subfolder:name=>root.folders.find(folder=>folder.name===name)??null,
    bytesOf:file=>bytesOf(file.bytes)
  };
}

// The web app on a loopback port: POST /macros/s/<id>/exec answers 302 to /echo, where the answer waits once (as
// script.googleusercontent.com serves it). The client is told to accept this address in place of script.google.com.
export async function serveDrop(drop){
  const answers=new Map();
  const deployment=crypto.randomBytes(24).toString('base64url');
  const server=http.createServer((request,response)=>{
    const url=new URL(request.url,'http://127.0.0.1');
    if(request.method==='POST'&&url.pathname===`/macros/s/${deployment}/exec`){
      const chunks=[];
      request.on('data',chunk=>chunks.push(chunk));
      request.on('end',()=>{
        const {text}=drop.post(Buffer.concat(chunks).toString('utf8'));
        const id=crypto.randomBytes(8).toString('hex');
        answers.set(id,text);
        response.writeHead(302,{location:`/echo?user_content_key=${id}`});
        response.end();
      });
      return;
    }
    if(request.method==='GET'&&url.pathname==='/echo'&&answers.has(url.searchParams.get('user_content_key'))){
      const text=answers.get(url.searchParams.get('user_content_key'));
      answers.delete(url.searchParams.get('user_content_key'));
      response.writeHead(200,{'content-type':'application/json'});
      response.end(text);
      return;
    }
    response.writeHead(404,{'content-type':'text/html'});
    response.end('<html>not found</html>');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url=`http://127.0.0.1:${server.address().port}/macros/s/${deployment}/exec`;
  return{url,allowUrl:value=>value===url,close:()=>new Promise(resolve=>server.close(resolve))};
}
