export type DirectoryConversionScope={region:string|null;city:string|null};
export type DirectoryConversionCountKey='released'|'visible'|'expired'|'withdrawn'|'claimOffered'|'claimAccepted'|'ownershipAssociated'|'awaitingReview'|'associatedVisible';
export type DirectoryConversionSummary={state:'available';scope:'private-directory-conversion';market:'IN';cohort:'ever-released';region:string|null;city:string|null;snapshotAt:string;counts:Record<DirectoryConversionCountKey,number>;contactEventsMeasured:false;bookingsMeasured:false;feesActivated:false};
export const directoryConversionCountKeys:readonly DirectoryConversionCountKey[];
export function normalizeDirectoryConversionQuery(params:URLSearchParams):DirectoryConversionScope;
export function projectDirectoryConversionSummary(value:unknown,scope:DirectoryConversionScope):DirectoryConversionSummary;
