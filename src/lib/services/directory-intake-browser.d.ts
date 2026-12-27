type Preview=Readonly<{body:string;requestId:string;row:number;batchFingerprint:string;candidateFingerprint:string;summary:string[];note:string;reviewedOn:string}>;
export function prepareDirectoryIntakePreview(input:{actorId:string;requestId:string;row:number;batchFile:File;reviewFile:File}):Promise<Preview>;
export function submitDirectoryIntakePreview(preview:Preview,send?:typeof fetch):Promise<{state:'recorded';savedAt:string}|{state:'uncertain'|'conflict'|'rejected'}>;
export function bindDirectoryIntakePanel(panel:HTMLElement,options?:{send?:typeof fetch}):void;
