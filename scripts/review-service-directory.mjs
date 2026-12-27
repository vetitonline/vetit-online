import {open,writeFile} from 'node:fs/promises';
import {createDirectoryReviewTemplate,validateDirectoryReview} from '../src/lib/services/directory-review.server.js';
async function read(path){
 const handle=await open(path,'r');
 try{
  const meta=await handle.stat(),limit=8*1024*1024;
  if(!meta.isFile()||meta.size>limit)throw Error('Invalid local review file.');
  const bytes=Buffer.alloc(limit+1);
  const {bytesRead}=await handle.read(bytes,0,bytes.length,0);
  if(bytesRead>limit||bytesRead!==meta.size)throw Error('Invalid local review file.');
  try{return JSON.parse(bytes.subarray(0,bytesRead).toString('utf8'));}catch{throw Error('Invalid local review file.');}
 }finally{await handle.close();}
}
async function main(){
 const [mode,...args]=process.argv.slice(2);
 if(!((mode==='template'&&args.length===2)||(mode==='validate'&&args.length===4)))throw Error('Usage: template BATCH OUTPUT | validate BATCH REVIEW OUTPUT YYYY-MM-DD');
 const batch=await read(args[0]);
 const result=mode==='template'?createDirectoryReviewTemplate(batch):validateDirectoryReview(batch,await read(args[1]),{asOf:args[3]});
 await writeFile(mode==='template'?args[1]:args[2],JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(mode==='template'?`Prepared ${result.rows.length} private review rows.`:`Validated ${result.count} decisions; ${result.readyCount} ready for staff intake only. Nothing was published.`);
}
main().catch(e=>{const msg=String(e?.message??'');console.error(/^Directory review(?: row \d+)?: [a-z ]+\.$/.test(msg)||msg==='Invalid local review file.'||msg.startsWith('Usage:')?msg:'Directory review failed; check local files and permissions. Nothing was published.');process.exitCode=1;});
