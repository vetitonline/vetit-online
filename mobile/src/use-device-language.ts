import {useEffect,useRef,useState} from 'react';
import * as SecureStore from 'expo-secure-store';
import {createLanguagePreference,languagePreference,selectableMarketLanguage} from '../../src/lib/i18n/language-preference.js';
import type {LanguagePreferenceState} from '../../src/lib/i18n/language-preference.js';

export function useDeviceLanguage(){
 const [state,setState]=useState<LanguagePreferenceState>({...languagePreference('en'),persistence:'loading'});
 const controller=useRef<ReturnType<typeof createLanguagePreference>|null>(null);
 useEffect(()=>{
  const storage={
   getItem:async(key:string)=>{if(!await SecureStore.isAvailableAsync())throw Error('Unavailable');return SecureStore.getItemAsync(key);},
   setItem:async(key:string,value:string)=>{if(!await SecureStore.isAvailableAsync())throw Error('Unavailable');await SecureStore.setItemAsync(key,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});}
  };
  const host=createLanguagePreference({storage,render:setState});controller.current=host;void host.restore();
  return()=>{host.dispose();if(controller.current===host)controller.current=null;};
 },[]);
 return {state,choose:(value:string)=>selectableMarketLanguage(value)?(controller.current?.choose(value)??Promise.resolve(false)):Promise.resolve(false)};
}
