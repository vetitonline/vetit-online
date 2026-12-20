// Windows 10+, Node 18+. Launch from the existing Vetit checkout.
// --install starts at user sign-in. --uninstall removes only our startup entry.
// Close the window to pause. --once checks once. Backups cover committed Git history only.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';

const branch='codex/development-readiness-2026-10-21';
const ref='refs/remotes/origin/'+branch;
const backup='D:\\Vetit\\GitBackups\\development.git';
const here=fileURLToPath(import.meta.url);
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:120000,
  windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GIT_SSH_COMMAND:'ssh -o BatchMode=yes -o StrictHostKeyChecking=yes'}}).trim();
const validate=()=>{
  if(!/^(https:\/\/github\.com\/|git@github\.com:)vetitonline\/vetit-online(\.git)?$/i.test(git('remote','get-url','origin')))
    throw Error('Check the origin URL before continuing.');
};
export function fetchFailure(error){
  const details=String(error?.stderr ?? '');
  if(/could not resolve (host|proxy)|temporary failure in name resolution/i.test(details))return {label:'DNS lookup failed',retry:true};
  if(error?.code==='ETIMEDOUT'||/failed to connect|connection (?:timed out|reset)|operation timed out|network is unreachable|remote end hung up|returned error: (?:429|502|503|504)\b/i.test(details))return {label:'Temporary network or GitHub failure',retry:true};
  if(/authentication failed|could not read username|permission denied|repository not found/i.test(details))return {label:'GitHub sign-in or repository access failed',retry:false};
  return {label:'GitHub fetch failed. Check branch access and local Git status.',retry:false};
}

export async function fetchWithRetry(fetch, pause=delay, report=console.log){
  const waits=[10_000,30_000];
  for(let attempt=0;;attempt++){
    try{return await fetch();}
    catch(error){
      const failure=fetchFailure(error);
      const wait=waits[attempt];
      if(!failure.retry||wait===undefined)return failure;
      report(`RETRY     ${failure.label}. Trying again in ${wait/1000} seconds.`);
      await pause(wait);
    }
  }
}
let last='No verified backup this session',lastSync='None this session';
const time=()=>new Date().toLocaleString('en-GB');
async function check(){
  console.clear();
  console.log('VETIT ONLINE    |    Development sync    |    '+time()+'\n'+branch+'\n');
  let stage='Open the existing Vetit repository';
  try{
    validate();
    const head=git('rev-parse','HEAD');
    console.log('Laptop       '+head.slice(0,10)+'   '+git('branch','--show-current'));
    stage='Check internet, GitHub sign-in and branch access';
    const failure=await fetchWithRetry(()=>{
      git('fetch','--no-tags','--no-recurse-submodules','origin','refs/heads/'+branch+':'+ref);
    });
    if(failure)return console.log('PAUSED    '+failure.label);
    const remote=git('rev-parse',ref);
    console.log('GitHub       '+remote.slice(0,10)+'   '+git('log','-1','--format=%s',remote).replace(/[\x00-\x1f\x7f]/g,' '));
    stage='Check D: drive space and backup permissions';
    const dest='refs/heads/'+branch;
    if(!fs.existsSync(backup)){
      fs.mkdirSync(path.dirname(backup),{recursive:true});
      git('init','--bare',backup);
    }
    const save=(...args)=>git('--git-dir='+backup,...args);
    if(save('rev-parse','--is-bare-repository')!=='true')throw Error('Unexpected backup folder');
    let saved='';
    try{saved=save('rev-parse','--verify',dest)}catch{}
    if(saved!==remote){
      save('fetch','--no-tags','--no-recurse-submodules',process.cwd(),remote+':'+dest);
    }
    if(!last.startsWith(remote.slice(0,10)+' '))save('fsck','--connectivity-only','--no-dangling',dest);
    if(save('rev-parse',dest)!==remote)throw Error('Backup mismatch');
    save('cat-file','-e',remote+'^{commit}');
    last=remote.slice(0,10)+' verified '+time();
    stage='Check the laptop checkout and Git status';
    if(git('branch','--show-current')!==branch)return console.log('PAUSED    Another branch is open.');
    const busy=['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-apply','rebase-merge','sequencer','index.lock','BISECT_START']
      .some(name=>fs.existsSync(git('rev-parse','--git-path',name)));
    if(busy||git('status','--porcelain','--untracked-files=normal'))
      return console.log('PAUSED    Local work or a Git operation needs attention.');
    if(head!==remote){
      stage='Local history differs or update blocked. Ask Codex to review.';
      git('merge-base','--is-ancestor',head,remote);
      if(git('rev-parse','HEAD')!==head||git('branch','--show-current')!==branch)throw Error('Checkout changed');
      git('merge','--ff-only','--no-overwrite-ignore',remote);
      if(git('rev-parse','HEAD')!==remote)throw Error('Different head');
      lastSync=time();
    }
    console.log('UP TO DATE   '+remote.slice(0,10));
  }catch{console.log('PAUSED    '+stage)}
  finally{
    console.log('\nGit backup   '+last+'\n             '+backup+'\nLast update  '+lastSync);
    if(!process.argv.includes('--once'))console.log('\nChecks every 5 minutes. Close this window to pause until next sign-in.');
  }
}
function run(){
if(process.platform!=='win32')throw Error('Use the Windows laptop.');
const root=process.argv.includes('--watch')?process.argv[process.argv.indexOf('--watch')+1]:path.dirname(path.dirname(here));
process.chdir(root);
const startup=path.join(process.env.APPDATA,'Microsoft','Windows','Start Menu','Programs','Startup','VetitOnlineSync.cmd');
const marker='@rem Vetit Online development monitor v1';
if(process.argv.includes('--uninstall')){
  if(fs.existsSync(startup)&&fs.readFileSync(startup,'utf8').startsWith(marker))fs.unlinkSync(startup);
}else{
  validate();
  if(process.argv.includes('--install')){
    if(/[^\x20-\x7e]|[%!]/.test(here+process.execPath))throw Error('Use a manual shortcut for this path.');
    const pinned=path.join(process.env.LOCALAPPDATA,'VetitOnlineSync-v1.mjs');
    if(/[^\x20-\x7e]|[%!]/.test(pinned))throw Error('Use a manual shortcut for this path.');
    if(fs.existsSync(startup))throw Error('Startup entry exists.');
    if(fs.existsSync(pinned)){
      if(!fs.readFileSync(pinned).equals(fs.readFileSync(here)))throw Error('Review existing monitor first.');
    }else fs.copyFileSync(here,pinned,fs.constants.COPYFILE_EXCL);
    fs.writeFileSync(startup,marker+'\r\n@echo off\r\ntitle Vetit Online - Development sync\r\n"'+process.execPath+'" "'+pinned+'" --watch "'+root+'"\r\n',{flag:'wx'});
  }
  const lock=net.createServer();
  lock.on('error',()=>{console.error('Monitor already running or lock unavailable.');process.exitCode=1});
  const cycle=async()=>{
    const start=Date.now();
    await check();
    if(process.argv.includes('--once'))lock.close();
    else setTimeout(cycle,Math.max(0,300000-(Date.now()-start)));
  };
  lock.listen('\\\\.\\pipe\\VetitOnlineDevSync',cycle);
}
}
if(process.argv[1]&&path.resolve(process.argv[1])===here)run();
