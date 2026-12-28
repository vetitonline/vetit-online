export function validDirectoryPrivacyEmail(value:unknown):value is string;
export function directoryPrivacyEmail(origin:unknown,flag:unknown,mailbox:unknown):string|null;
export function handleDirectoryPrivacyContact(request:Request,email:unknown):Response;
export function requestDirectoryPrivacyContact(options:{apiBaseUrl:string;testApiOrigin:string;signal?:AbortSignal;fetchImpl?:typeof fetch}):Promise<string>;
