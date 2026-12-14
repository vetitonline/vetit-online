import 'react-native-url-polyfill/auto';
import {useEffect, useState} from 'react';
import {Platform} from 'react-native';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import {createSecureNativeModeration} from './secure-native-moderation';

export function useNativeTestAuth(apiOrigin: string, useInjectedSession: boolean) {
  const [owner, setOwner] = useState<ReturnType<typeof createSecureNativeModeration>>();

  useEffect(() => {
    if (useInjectedSession || process.env.EXPO_PUBLIC_VETIT_TEST_NATIVE_AUTH !== 'true' ||
        (Platform.OS !== 'ios' && Platform.OS !== 'android') || !apiOrigin.startsWith('https://')) return;

    let active = true;
    let sessionOwner: ReturnType<typeof createSecureNativeModeration> | undefined;
    void (async () => {
      try {
        if (!(await SecureStore.isAvailableAsync()) || !active) return;
        const storageOptions = {keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
        sessionOwner = createSecureNativeModeration({
          apiBaseUrl: apiOrigin,
          testApiOrigin: apiOrigin,
          platformCryptoApproved: true,
          requestId: randomUUID,
          auth: {
            testSupabaseUrl: process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL ?? '',
            publishableKey: process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_PUBLISHABLE_KEY ?? '',
            testAuthApproved: true,
            secureStorageApproved: true,
            createClient,
            storage: {
              kind: 'os-protected',
              getItem: key => SecureStore.getItemAsync(key, storageOptions),
              setItem: (key, value) => SecureStore.setItemAsync(key, value, storageOptions),
              removeItem: key => SecureStore.deleteItemAsync(key, storageOptions),
            },
          },
        });
        setOwner(sessionOwner);
      } catch {
        // Keep guest browsing available if secure Test authentication cannot initialize.
      }
    })();

    return () => {
      active = false;
      sessionOwner?.dispose();
      if (sessionOwner) setOwner(current => current === sessionOwner ? undefined : current);
    };
  }, [apiOrigin, useInjectedSession]);

  return useInjectedSession ? undefined : owner;
}
