import {requestDirectoryClaim} from './directory-claims-client.js';
import {createDirectoryClaimWorkspace} from './directory-claim-workspace.js';
export function bindDirectoryClaimPanel(panel:HTMLElement,options?:{send?:typeof requestDirectoryClaim}):ReturnType<typeof createDirectoryClaimWorkspace>;
