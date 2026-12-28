import {requestDirectoryInterest} from './directory-interest-client.js';
import {createDirectoryInterestWorkspace} from './directory-interest-workspace.js';
export function bindDirectoryInterestPanel(panel:HTMLElement,options?:{send?:typeof requestDirectoryInterest;createElement?:(tag:string)=>HTMLElement}):ReturnType<typeof createDirectoryInterestWorkspace>;
