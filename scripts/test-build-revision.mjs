import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isBuildRevision} from '../src/lib/api/test-runtime-status.js';
const root=fileURLToPath(new URL('../',import.meta.url));

/** A dirty/unversioned checkout cannot claim an exact source revision. */
export function cleanCheckoutRevision(run=execFileSync){
 const git=args=>run('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:5000}).trim();
 const revision=git(['rev-parse','HEAD']);
 if(!isBuildRevision(revision)||git(['status','--porcelain','--untracked-files=normal']))throw Error('Clean committed checkout required.');
 return revision;
}
