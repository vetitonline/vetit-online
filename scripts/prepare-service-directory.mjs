import {open,writeFile} from 'node:fs/promises';
import {prepareDirectoryCandidates} from '../src/lib/services/directory-candidates.js';
// Explicit local input/output only; no network, database, provider or public writes.
async function main(){
 const args=process.argv.slice(2);
 if(args.length!==3)throw Error('Usage: node scripts/prepare-service-directory.mjs INPUT.json OUTPUT.json YYYY-MM-DD');
 const [input,output,asOf]=args;
 const handle=await open(input,'r');
 let data;
 try{
  const stat=await handle.stat();
  if(!stat.isFile()||stat.size>1024*1024)throw Error('Invalid directory input file.');
  const buf=Buffer.alloc(1024*1024+1);
  const {bytesRead}=await handle.read(buf,0,buf.length,0);
  if(bytesRead!==stat.size||bytesRead>1024*1024)throw Error('Invalid directory input file.');
  try{data=JSON.parse(buf.subarray(0,bytesRead).toString('utf8'));}catch{throw Error('Invalid directory input JSON.');}
 }finally{await handle.close();}
 const batch=prepareDirectoryCandidates(data,{asOf});
 // Exclusive create preserves existing research exports; permission restricted on POSIX.
 await writeFile(output,JSON.stringify(batch,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(`Prepared ${batch.count} private research candidates. Nothing was published or contacted.`);
}
main().catch(error=>{
 // Only validation errors known to contain row index/field names may be emitted.
 const msg=String(error?.message??'');
 console.error(/^Invalid directory (?:batch\.|row \d+: [A-Za-z/]+\.|input (?:file|JSON)\.)$/.test(msg)||msg.startsWith('Usage:')?msg:'Directory preparation failed; check local files and permissions. No publication was attempted.');
 process.exitCode=1;
});
