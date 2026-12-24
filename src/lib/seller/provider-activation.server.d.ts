import type {ActivationData,ActivationView,OwnerActivation,ActivationCase} from './provider-activation.js';
type User={id:string;app_metadata?:Record<string,unknown>};
export function isActivationReviewer(user:unknown):boolean;
export function loadOwnerActivation(client:unknown,userId:string):Promise<OwnerActivation>;
export function loadActivationView(client:unknown,user:User,view:ActivationView):Promise<ActivationData>;
export function changeActivation(client:unknown,user:User,input:unknown):Promise<OwnerActivation|ActivationCase>;
