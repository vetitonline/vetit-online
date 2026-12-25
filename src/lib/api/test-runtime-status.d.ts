export const NATIVE_TEST_API_ORIGIN: string;
export const TEST_REVISION_HEADER: string;
export function isBuildRevision(value: unknown): value is string;
export function resolveTestBuildRevision(providerRevision: unknown,bakedRevision: unknown): string|null;
export function testRuntimeStatus(input?: {enabled?:boolean;config?:{url:string;publishableKey:string}|null;revision?:string|null}): {status:number;body:Record<string,unknown>};
export function runtimeStatusResponse(request:Request,input?:Parameters<typeof testRuntimeStatus>[0]):Response;
