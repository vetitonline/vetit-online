import {requestDirectoryCorrection} from './directory-corrections-client.js';
import {createDirectoryCorrectionWorkspace} from './directory-corrections-workspace.js';
export function bindDirectoryCorrectionPanel(panel:HTMLElement,options?:{send?:typeof requestDirectoryCorrection;createElement?:(tag:string)=>HTMLElement}):ReturnType<typeof createDirectoryCorrectionWorkspace>;
