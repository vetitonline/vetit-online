import type {DirectoryReleaseCommand,DirectoryReleaseIntake,DirectoryReleaseReceipt} from './directory-release.js';
export function requestDirectoryRelease(command:DirectoryReleaseCommand,fetchImpl?:typeof fetch):Promise<DirectoryReleaseIntake|DirectoryReleaseReceipt>;
export function bindDirectoryReleasePanel(panel:HTMLElement,options?:{send?:typeof requestDirectoryRelease}):void;
