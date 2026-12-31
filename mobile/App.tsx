import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveMobileApiBase } from '../src/lib/supabase/test-endpoints.js';
import {nativePaymentNotificationsEnabled} from '../src/lib/buyer/payment-notifications.js';
import {nativeReturnHistoryEnabled} from '../src/lib/buyer/return-history.js';
import {nativeOrderNotificationsEnabled} from '../src/lib/buyer/order-notifications.js';
import {nativeSupportEnabled} from '../src/lib/support/intake.js';
import {allowNativeTestDeletionIntake} from '../src/lib/legal/account-deletion.js';
import {nativeLegalPreviewEnabled} from '../src/lib/legal/policy-preview.js';
import type {ModerationWorkspaceProps} from './src/ModerationWorkspace';
import type {NativeModerationProps} from './src/NativeModeration';
import {NativeLanguagePreference} from './src/NativeLanguagePreference';
import {useDeviceLanguage} from './src/use-device-language';
import {nativeInterfaceLocale,nativeShellCopy,type NativeCartMessage} from '../src/lib/i18n/native-shell.js';
import {nativeReturnSafetyEnabled,returnCategorySignal,returnSafetyCopy} from '../src/lib/commerce/return-policy-screening.js';
import {nativeStockHealthEnabled} from '../src/lib/seller/stock-health.js';
import {mergeNativeRepeatBasket,mergeNativeSavedBasket} from '../src/lib/buyer/order-repeat-basket.js';
import type {CheckoutQuoteResponse} from '../src/lib/commerce/checkout-quote.js';
import {repeatOption,repeatCopy,repeatOptionMessage,type RepeatTarget} from '../src/lib/buyer/order-repeat.js';
import {nativeRemindersEnabled} from '../src/lib/buyer/animal-reminders.js';
import {nativeAnimalProfilesEnabled} from '../src/lib/buyer/animal-profiles.js';
import {nativeReviewEnabled} from '../src/lib/buyer/verified-reviews.js';
import {NativePublicReviews} from './src/NativePublicReviews';
import {nativeFavouritesEnabled,type FavouriteTarget} from '../src/lib/buyer/favourites.js';
import {nativeCommunityEnabled} from '../src/lib/community/community.js';
import {NativeAccount,type AccountScreen} from './src/NativeAccount';
import {useNativeTestAuth} from './src/use-native-test-auth';
import {NativeCheckoutReview} from './src/NativeCheckoutReview';
import {NativeSavedCart} from './src/NativeSavedCart';
import {NativeServiceBooking} from './src/NativeServiceBooking';
import {NativeProviderProfile} from './src/NativeProviderProfile';
import {NativeServiceDirectory} from './src/NativeServiceDirectory';
import {nativeDirectoryInterestEnabled} from './src/directory-interest.js';
import {nativeDirectoryCorrectionsEnabled} from './src/directory-correction.js';
import {nativeDirectoryPublicEnabled} from './src/directory-discovery.js';
import {ProductPhoto} from './src/ProductPhoto';
import {NativeCatalogueAssistant} from './src/NativeCatalogueAssistant';
import {ShopSelectionMenu} from './src/ShopSelectionMenu';
import {MarketplaceShortcuts} from './src/MarketplaceShortcuts';
import {SpeciesDiscovery} from './src/SpeciesDiscovery';
import {isNativeAccountLink,marketplaceNavigation,type MarketplaceDestinationKey} from '../src/lib/marketplace/navigation.js';
import { canAddPreviewProduct, changePreviewCart, previewCartSubtotal } from '../src/lib/marketplace/preview-cart.js';
import type { PreviewCartLine } from '../src/lib/marketplace/preview-cart.js';
import { workspaceCopy, formatWorkspaceMoney } from '../src/lib/marketplace/workspace-copy.js';
import { categoryNavigation } from '../src/lib/marketplace/category-navigation.js';
import {catalogPriceRange} from '../src/lib/marketplace/catalog-contract.js';
import {categoryDiscoveryArt} from '../src/lib/marketplace/discovery-images.js';
import {discoveryImageSource} from './src/discovery-images';
import {
  ActivityIndicator, AppState, BackHandler, Image, Keyboard, Linking, Platform, Pressable, ScrollView, StatusBar, StyleSheet,
  Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, initialWindowMetrics } from 'react-native-safe-area-context';
import type { CatalogApiResponse, CatalogRequestFilters, CatalogWindowResponse } from '../src/lib/marketplace/catalog-client';
import { CatalogClientError, fetchCatalog, fetchCatalogWindow } from '../src/lib/marketplace/catalog-client';
import type { FeaturedProduct, ProductAnimal, ProductCategory } from '../src/lib/marketplace/catalog-types';
import * as Location from 'expo-location';
import {createServiceDiscovery,SERVICE_RADII,type ServiceDiscoveryState} from './src/service-discovery.js';
import {serviceCategoryOptions,serviceCoverageNotice,serviceEmptyNotice} from '../src/lib/services/service-search.js';
import {canRequestServiceAppointments,serviceAppointmentNotice} from '../src/lib/services/service-client.js';
import { requestAppointmentSlots, formatAppointmentAvailability, AppointmentClientError } from '../src/lib/services/appointment-client.js';
import type { AppointmentSlotResponse } from '../src/lib/services/appointment-client.js';
import { appointmentTime } from './src/appointments.js';

type Tab = 'home' | 'shop' | 'services' | 'cart' | 'account';
type CartLine = PreviewCartLine;
type LoadState = { loading: boolean; data: CatalogApiResponse | CatalogWindowResponse | null; error: string | null };
type AvailabilityState = { loading: boolean; message?: string; result?: AppointmentSlotResponse };

const TEST_BUILD_REVISION = process.env.EXPO_PUBLIC_VETIT_TEST_BUILD === '1'
  ? (/^[a-f0-9]{40}$/.test(process.env.EXPO_PUBLIC_VETIT_TEST_BUILD_REVISION ?? '') ? process.env.EXPO_PUBLIC_VETIT_TEST_BUILD_REVISION! : null)
  : undefined;
const DIRECTORY_PUBLIC=nativeDirectoryPublicEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_DIRECTORY_PUBLIC,TEST_BUILD_REVISION);
const DIRECTORY_CORRECTIONS=nativeDirectoryCorrectionsEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_DIRECTORY_CORRECTIONS,TEST_BUILD_REVISION);
const DIRECTORY_INTEREST=nativeDirectoryInterestEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_DIRECTORY_INTEREST,TEST_BUILD_REVISION);
const LEGAL_PREVIEW=nativeLegalPreviewEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_LEGAL_PREVIEW,TEST_BUILD_REVISION);
const RETURN_HISTORY=nativeReturnHistoryEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_RETURN_HISTORY,TEST_BUILD_REVISION);
const ORDER_NOTIFICATIONS=nativeOrderNotificationsEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_ORDER_NOTIFICATIONS,TEST_BUILD_REVISION);
const PAYMENT_NOTIFICATIONS=nativePaymentNotificationsEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_PAYMENT_NOTIFICATIONS,TEST_BUILD_REVISION);
const RETURN_SAFETY=nativeReturnSafetyEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_RETURN_SAFETY,TEST_BUILD_REVISION);
const STOCK_HEALTH=nativeStockHealthEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_STOCK_HEALTH,TEST_BUILD_REVISION);
const ANIMAL_REMINDERS=nativeRemindersEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_ANIMAL_REMINDERS,process.env.EXPO_PUBLIC_VETIT_TEST_ANIMAL_PROFILES,TEST_BUILD_REVISION);
const ANIMALS=nativeAnimalProfilesEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_ANIMAL_PROFILES,TEST_BUILD_REVISION);
const REVIEWS=nativeReviewEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_VERIFIED_REVIEWS,TEST_BUILD_REVISION);
const FAVOURITES=nativeFavouritesEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_FAVOURITES,TEST_BUILD_REVISION);
const COMMUNITY=nativeCommunityEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_COMMUNITY,TEST_BUILD_REVISION);
const SUPPORT_INTAKE=nativeSupportEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_SUPPORT_INTAKE,TEST_BUILD_REVISION);
const DELETION_INTAKE=allowNativeTestDeletionIntake(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_ACCOUNT_DELETION_INTAKE,TEST_BUILD_REVISION);
const API_BASE_URL = resolveMobileApiBase(process.env.EXPO_PUBLIC_VETIT_API_BASE_URL, process.env.EXPO_PUBLIC_VETIT_TEST_API_ORIGIN);
const testWebOrigin = process.env.EXPO_PUBLIC_VETIT_TEST_WEB_ORIGIN;
const WEB_BASE_URL = testWebOrigin ? resolveMobileApiBase(testWebOrigin, testWebOrigin) : API_BASE_URL;
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const tabs: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Home' }, { id: 'shop', label: 'Shop' }, { id: 'services', label: 'Services' },
  { id: 'cart', label: 'Cart' }, { id: 'account', label: 'Account' },
];

function money(product: FeaturedProduct) {
  return product.priceMinor === null ? 'Price on request' : `${product.priceIsFrom ? 'From ' : ''}${currency.format(product.priceMinor / 100)}`;
}

function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={[styles.chip, selected && styles.chipSelected]} accessibilityRole="button">
    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
  </Pressable>;
}

function ProductTile({ product, onPress, onAdd }: { product: FeaturedProduct; onPress: () => void; onAdd: () => void }) {
  return <View style={styles.productCard}>
    <Pressable onPress={onPress} testID={`product-open-${product.slug}`} accessibilityRole="button" accessibilityLabel={`View ${product.title}`}>
      <ProductPhoto uri={product.imageUrl} style={styles.productImage} fallbackStyle={styles.imageFallback} label={product.imageAlt || product.title} fallback={`${product.category} · Seller photo unavailable`} />
      <View style={styles.productInfo}>
        <Text style={styles.sellerName} numberOfLines={1}>{product.sellerName}</Text>
        <Text style={styles.productTitle} numberOfLines={2}>{product.title}</Text>
        <Text style={styles.productPrice}>{money(product)}</Text>
      </View>
    </Pressable>
    <Pressable disabled={!product.priceIsFrom&&!canAddPreviewProduct(product)} onPress={product.priceIsFrom?onPress:onAdd} style={[styles.addButton, !product.priceIsFrom&&!canAddPreviewProduct(product) && styles.buttonDisabled]} accessibilityRole="button" accessibilityLabel={product.priceIsFrom?`View ${product.title} details`:`Add ${product.title} to cart`}>
      <Text style={styles.addButtonText}>{product.priceIsFrom ? 'View product details' : !canAddPreviewProduct(product) ? 'Price unavailable' : 'Add to cart'}</Text>
    </Pressable>
  </View>;
}

function ProductDetail({ product, onBack, onAdd, onCategory, onFavourite, buyAgain, language='en' }: { product: FeaturedProduct; onBack: () => void; onAdd: (variantId?:string) => void; onCategory:()=>void; onFavourite?:()=>void;buyAgain?:RepeatTarget|null;language?:string }) {
  const previousOption=repeatOption(product,buyAgain??null),safety=returnSafetyCopy(language);
  const options = product.variants?.filter(option => canAddPreviewProduct(product, option.id)) ?? [];
  return <View>
    <Pressable onPress={onBack}><Text style={styles.backLink}>‹ Back to browsing</Text></Pressable>
    <ProductPhoto uri={product.imageUrl} testID={`product-photo-${product.slug}`} style={styles.detailImage} fallbackStyle={styles.imageFallback} label={product.imageAlt || product.title} fallback={`${product.category} · Seller photo unavailable`} />
    <Pressable accessibilityRole="button" accessibilityLabel={`Browse ${product.category}`} onPress={onCategory}><Text style={styles.eyebrow}>{product.category}</Text></Pressable>
    <Text style={styles.detailTitle}>{product.title}</Text>
    <Text style={styles.sellerName}>{product.sellerName}</Text>
    <Text style={styles.productPrice}>{money(product)}</Text>
    {REVIEWS&&<NativePublicReviews key={product.id} kind="product" targetId={product.id} apiBaseUrl={API_BASE_URL} testApiOrigin={API_BASE_URL}/>}
    {onFavourite&&<Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={onFavourite}><Text style={styles.secondaryButtonText}>♡ Favourite product</Text></Pressable>}
    {previousOption&&<View style={{gap:6}}><Text style={styles.note}>{repeatOptionMessage(previousOption,language)}</Text><Text style={styles.note}>{repeatCopy(language).intro}</Text></View>}
    <Text style={styles.description}>{product.description || 'Product details have not been provided.'}</Text>
    {RETURN_SAFETY&&<View style={{gap:6}}><Text accessibilityRole="header" style={{fontWeight:'700'}}>{safety.title}</Text><Text>{safety[returnCategorySignal(product.categorySlug)]}</Text><Text>{safety.rights}</Text><Text>{safety.pending}</Text></View>}
    {options.length > 0 && <Text accessibilityRole="header" style={styles.sectionTitle}>Choose an option</Text>}
    {options.map(option => <Pressable key={option.id} accessibilityRole="button" accessibilityLabel={`Add ${option.label} to cart`}
      onPress={() => onAdd(option.id)} style={styles.secondaryButton}>
      <Text style={styles.secondaryButtonText}>{option.label} · {currency.format(option.priceMinor / 100)} · Add to cart</Text>
    </Pressable>)}
    {!product.priceIsFrom && <Pressable accessibilityRole="button" disabled={!canAddPreviewProduct(product)} onPress={() => onAdd()} style={[styles.primaryButton, !canAddPreviewProduct(product) && styles.buttonDisabled]}>
      <Text style={styles.primaryButtonText}>{canAddPreviewProduct(product) ? 'Add to cart' : 'Price unavailable'}</Text>
    </Pressable>}
    {product.priceIsFrom && !options.length && <Text style={styles.note}>No priced options are available.</Text>}
  </View>;
}

export default function App({moderation,nativeModeration: injectedNativeSession}: {moderation?:ModerationWorkspaceProps;nativeModeration?:NativeModerationProps} = {}) {
  const nativeTestAuth = useNativeTestAuth(API_BASE_URL, Boolean(moderation || injectedNativeSession));
  const nativeModeration = injectedNativeSession ?? nativeTestAuth;
  const preference=useDeviceLanguage();
  const [showLanguageSettings,setShowLanguageSettings]=useState(false);
  const [cartMessage, setCartMessage] = useState<NativeCartMessage|''>('');
  const [tab, setTab] = useState<Tab>('home');
  const [favouriteTarget,setFavouriteTarget]=useState<FavouriteTarget|null>(null);
  const [accountScreen, setAccountScreen] = useState<AccountScreen | null>(null);
  const [providerDetail,setProviderDetail]=useState<string|null>(null);
  const [showDirectory,setShowDirectory]=useState(false);
  useEffect(()=>{if(tab!=='services')setShowDirectory(false);},[tab]);
  const [detailKey, setRawDetailKey] = useState<string | null>(null);
  const surface=detailKey?'product':tab==='services'&&DIRECTORY_PUBLIC&&showDirectory?'directory':tab==='services'&&providerDetail?'provider':tab;
  const locale=nativeInterfaceLocale(preference.state.requestedLanguage,surface);
  const language=locale.language;
  const shell=nativeShellCopy(language);
  const copy=workspaceCopy(language);
  const [buyAgain,setBuyAgain]=useState<RepeatTarget|null>(null);
  const setDetailKey=(key:string|null)=>{setBuyAgain(null);setRawDetailKey(key);};
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (detailKey) {
        setDetailKey(null);
        return true;
      }
      if(tab==='services'&&showDirectory){setShowDirectory(false);return true;}
      if(tab==='services'&&providerDetail){setProviderDetail(null);return true;}
      if (tab === 'home') return false;
      if (tab === 'account' && accountScreen) {
        setAccountScreen(null);
        return true;
      }
      setTab('home');
      return true;
    });
    return () => subscription.remove();
  }, [accountScreen, detailKey, tab,providerDetail,showDirectory]);
  const [query, setQuery] = useState('');
  const [animalSlug, setAnimalSlug] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [appliedPrice, setAppliedPrice] = useState({min:'',max:''});
  const [priceError, setPriceError] = useState<string|null>(null);
  const [sort, setSort] = useState<CatalogRequestFilters['sort']>('newest');
  const [page, setPage] = useState(1);
  const [cursorMode,setCursorMode]=useState(false);
  const [loadedWindowScope,setLoadedWindowScope]=useState('');
  const [cursorPosition,setCursorPosition]=useState<{scope:string;token?:string}>({scope:''});
  const [browseReload, setBrowseReload] = useState(0);
  const [detailReload, setDetailReload] = useState(0);
  const [serviceCity, setServiceCity] = useState('');
  const [serviceLocality, setServiceLocality] = useState('');
  const [servicePostalCode, setServicePostalCode] = useState('');
  const [serviceCategory, setServiceCategory] = useState('');
  const [appliedServiceLocation, setAppliedServiceLocation] = useState({city:'',locality:'',postalCode:''});
  const [serviceReload, setServiceReload] = useState(0);
  const [serviceResults,setServiceResults]=useState<ServiceDiscoveryState>({loading:false,data:null,error:null,nearby:false,radiusKm:null,stage:'idle'});
  const [serviceRadius,setServiceRadius]=useState(25);
  const serviceDiscovery=useRef<ReturnType<typeof createServiceDiscovery>|null>(null);
  const [serviceCategories,setServiceCategories]=useState<NonNullable<ServiceDiscoveryState['data']>['categories']>([]);
  const [bookingService,setBookingService]=useState<string|null>(null);
  const [availability, setAvailability] = useState<Record<string, AvailabilityState>>({});
  const [cart, setCart] = useState<CartLine[]>([]);
  const currentCart=useRef(cart);currentCart.current=cart;
  const addWholeOrder=(quote:CheckoutQuoteResponse)=>{const next=mergeNativeRepeatBasket(currentCart.current,quote);if(!next)return false;currentCart.current=next;setCart(next);setCartMessage('');return true;};
  const restoreSavedBasket=(quote:CheckoutQuoteResponse)=>{const next=mergeNativeSavedBasket(currentCart.current,quote);if(!next)return false;currentCart.current=next;setCart(next);setCartMessage('');return true;};
  const [catalog, setCatalog] = useState<LoadState>({ loading: true, data: null, error: null });
  const [detail, setDetail] = useState<LoadState & {key?:string}>({ loading: false, data: null, error: null });
  const [webHandoff,setWebHandoff]=useState<{path:string;failed:boolean;secureRequired?:boolean}|null>(null);
  const handoff=useRef({active:true,pending:false});
  useEffect(()=>{handoff.current.active=true;return()=>{handoff.current.active=false;};},[]);
  useEffect(() => {
    let active = true;
    const navigate = (url: string | null | undefined) => {
      if (active && isNativeAccountLink(url)) {
        setDetailKey(null);
        setAccountScreen(null);
        setTab('account');
      }
    };
    void Linking.getInitialURL?.().then(navigate).catch(() => {});
    const listener = Linking.addEventListener?.('url', event => navigate(event.url));
    return () => { active = false; listener?.remove(); };
  }, []);
  const openWeb=async(path:string)=>{
    if(handoff.current.pending)return;
    if (/^\/(login|orders|appointments|seller|admin|account-deletion)(?:[/?#]|$)/.test(path) && !WEB_BASE_URL.startsWith('https://')) {
      setWebHandoff({path,failed:true,secureRequired:true});
      return;
    }
    handoff.current.pending=true;setWebHandoff({path,failed:false});
    try{
      await Linking.openURL(`${WEB_BASE_URL}${path}`);
      if(handoff.current.active)setWebHandoff(null);
    }catch{
      if(handoff.current.active)setWebHandoff({path,failed:true});
    }finally{handoff.current.pending=false;}
  };

  const filters = useMemo<CatalogRequestFilters>(() => ({
    query: query.trim() || undefined,
    animal: animalSlug || undefined,
    category: categorySlug || undefined,
    minPriceRupees: appliedPrice.min || undefined,
    maxPriceRupees: appliedPrice.max || undefined,
    sort,
    page,
    pageSize: 24,
  }), [query, animalSlug, categorySlug, appliedPrice, sort, page]);

  const windowMode=cursorMode&&sort==='newest';
  const cursorScope=JSON.stringify([query.trim(),animalSlug,categorySlug,appliedPrice.min,appliedPrice.max]);
  const cursorToken=cursorPosition.scope===cursorScope?cursorPosition.token:undefined;
  const loadBrowse = useCallback(async (signal?: AbortSignal) => {
    const data = windowMode?await fetchCatalogWindow({...filters,cursor:cursorToken},{baseUrl:API_BASE_URL,signal}):await fetchCatalog(filters, { baseUrl: API_BASE_URL, signal });
    return data;
  }, [filters,windowMode,cursorToken]);

  useEffect(() => {
    if (tab !== 'home' && tab !== 'shop') return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setCatalog((current) => ({ ...current, loading: true, error: null }));
      void loadBrowse(controller.signal).then((data) => {
        if (!controller.signal.aborted) {setCatalog({ loading: false, data, error: null });setLoadedWindowScope(cursorScope);}
      }).catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof CatalogClientError ? error.message : 'The catalogue is unavailable right now.';
        setCatalog((current) => ({ ...current, loading: false, error: message }));
      });
    }, query ? 300 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [tab, loadBrowse, query, browseReload]);

  useEffect(() => {
    if (!detailKey) return;
    const controller = new AbortController();
    setDetail({key:detailKey, loading: true, data: null, error: null });
    void fetchCatalog({ product: detailKey, pageSize: 1 }, { baseUrl: API_BASE_URL, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setDetail({key:detailKey, loading: false, data, error: null }); })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDetail({key:detailKey, loading: false, data: null, error: error instanceof Error ? error.message : 'Product details are unavailable.' });
      });
    return () => controller.abort();
  }, [detailKey, detailReload]);

  useEffect(()=>{setBookingService(null);setProviderDetail(null);},[tab,appliedServiceLocation,serviceCategory,serviceReload]);
  useEffect(() => {
    if(tab!=='services'||showDirectory)return;
    const controller=createServiceDiscovery({
      baseUrl:API_BASE_URL,requestPermission:()=>Location.requestForegroundPermissionsAsync(),
      getPosition:()=>Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced}),
      render:state=>{setServiceResults(state);if(state.data)setServiceCategories(state.data.categories);}
    });
    serviceDiscovery.current=controller;
    const manual=()=>controller.manual({...appliedServiceLocation,category:serviceCategory,countryCode:'IN'});
    void manual();
    let backgrounded=false;
    const listener=AppState.addEventListener('change',value=>{
      if(value==='background'){backgrounded=true;controller.clear();setBookingService(null);}
      else if(value==='active'&&backgrounded){backgrounded=false;void manual();}
    });
    return()=>{listener.remove();controller.dispose();if(serviceDiscovery.current===controller)serviceDiscovery.current=null;};
  }, [tab, serviceReload, appliedServiceLocation, serviceCategory,showDirectory]);

  const products = catalog.data?.products ?? [];
  const numbered=catalog.data&&'pagination' in catalog.data?catalog.data.pagination:null;
  const cursorWindow=catalog.data&&'window' in catalog.data?catalog.data.window:null;

  const checkAvailability = useCallback(async (serviceListingId: string) => {
    setAvailability((current) => ({ ...current, [serviceListingId]: { loading: true, message: 'Loading available times…' } }));
    try {
      const result = await requestAppointmentSlots({ baseUrl: API_BASE_URL, serviceListingId });
      setAvailability((current) => ({ ...current, [serviceListingId]: { loading: false, result } }));
    } catch (error) {
      const message = error instanceof AppointmentClientError ? error.message : 'Availability could not be loaded.';
      setAvailability((current) => ({ ...current, [serviceListingId]: { loading: false, message } }));
    }
  }, []);
  const candidate = detail.key===detailKey?detail.data?.products[0]??null:null;
  const selectedProduct=buyAgain&&candidate?.id.toLowerCase()!==buyAgain.listingId?null:candidate;
  const taxonomy = catalog.data?.taxonomy;
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = previewCartSubtotal(cart);
  const categoryTree = categoryNavigation(taxonomy?.categories ?? [], taxonomy?.animals.find(item => item.slug === animalSlug)?.id, categorySlug);

  const browseCategory = (category: ProductCategory) => {
    resetFilters(); setCategorySlug(category.slug); setTab('shop'); setDetailKey(null);
  };
  const browseAnimal = (animal: ProductAnimal | null) => {
    resetFilters(); setAnimalSlug(animal?.slug ?? ''); setTab('shop'); setDetailKey(null);
  };
  const browseProductCategory = (product: FeaturedProduct) => {
    resetFilters();
    if (product.species.includes(animalSlug)) setAnimalSlug(animalSlug);
    setCategorySlug(product.categorySlug); setTab('shop'); setDetailKey(null);
  };
  const addToCart = (product: FeaturedProduct, variantId?:string) => {
    if (!canAddPreviewProduct(product,variantId)) return;
    const matchingLine = cart.find(line => line.product.id === product.id && line.variant?.id === variantId);
    if (cart.length >= 50 && !matchingLine) { setCartMessage('limit'); return; }
    if (matchingLine && matchingLine.quantity >= 99) { setCartMessage('maximum'); return; }
    setCartMessage('added');
    setCart((current) => {
      try { return changePreviewCart(current,{action:'add',product,variantId}); }
      catch { return current; }
    });
  };

  const resetFilters = () => {
    setQuery(''); setAnimalSlug(''); setCategorySlug(''); setMinPrice(''); setMaxPrice(''); setSort('newest'); setPage(1);
    setAppliedPrice({min:'',max:''}); setPriceError(null); setCursorMode(false);
  };
  const applyPrices = () => {
    const range=catalogPriceRange(minPrice,maxPrice);
    setPriceError(range.issue?.message??null);
    if(range.issue)return;
    setAppliedPrice({min:minPrice.trim(),max:maxPrice.trim()}); setPage(1);
  };

  const applyAssistantFilters=useCallback((filters:CatalogRequestFilters)=>{
    const min=filters.minPriceRupees==null?'':String(filters.minPriceRupees),max=filters.maxPriceRupees==null?'':String(filters.maxPriceRupees);
    setQuery(filters.query??'');setAnimalSlug(filters.animal??'');setCategorySlug(filters.category??'');
    setMinPrice(min);setMaxPrice(max);setAppliedPrice({min,max});setPriceError(null);setSort(filters.sort??'newest');setPage(1);setCursorMode(false);setCursorPosition({scope:''});
  },[]);

  const productList = (list: FeaturedProduct[]) => catalog.data?.state==='unconfigured'
    ? <View style={styles.emptyBox}><Text style={styles.emptyTitle}>Marketplace connection is not configured</Text><Text style={styles.muted}>Published products cannot be loaded yet. Try again after the Test website connection is configured.</Text></View>
    : list.length === 0
    ? <View style={styles.emptyBox}><Text style={styles.emptyTitle}>No products found</Text><Text style={styles.muted}>Try another category or clear your filters.</Text><Pressable onPress={resetFilters}><Text style={styles.inlineLink}>Clear filters</Text></Pressable></View>
    : <View style={styles.productList}>{list.map((product) => <ProductTile key={product.id} product={product} onPress={() => setDetailKey(product.slug || product.id)} onAdd={() => addToCart(product)} />)}</View>;

  const renderHome = () => <>
    <View style={styles.hero}>
      <Text style={styles.heroTitle}>Everything your pets & livestock need.</Text>
      <Text style={styles.heroBody}>Browse real products from Vetit’s marketplace.</Text>
      <Pressable onPress={() => { resetFilters(); setTab('shop'); }} style={styles.primaryButton}><Text style={styles.primaryButtonText}>Explore marketplace</Text></Pressable>
    </View>
    <MarketplaceShortcuts language={language} onNavigate={(key:MarketplaceDestinationKey)=>{
      const target=marketplaceNavigation(key);
      if(target.clearFilters)resetFilters();
      setDetailKey(null);if(target.tab==='account')setAccountScreen(null);setTab(target.tab);
    }}/>
    {COMMUNITY&&<View style={styles.hero}><Text style={styles.heroTitle}>Vetit Community</Text><Text style={styles.heroBody}>Share pet and livestock experiences and recommendations.</Text><Pressable accessibilityRole="button" onPress={()=>{setDetailKey(null);setAccountScreen('community');setTab('account');}} style={styles.primaryButton}><Text style={styles.primaryButtonText}>Join the discussion</Text></Pressable></View>}
    <Text style={styles.sectionTitle}>Shop by pets & livestock</Text>
    <SpeciesDiscovery animals={taxonomy?.animals??[]} categories={taxonomy?.categories??[]}
      selectedSlug={animalSlug} onSelect={browseAnimal}/>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
      <Chip label="All" selected={!animalSlug} onPress={() => browseAnimal(null)} />
      {(taxonomy?.animals ?? []).map((animal) => <Chip key={animal.id} label={animal.label} selected={animalSlug === animal.slug} onPress={() => browseAnimal(animal)} />)}
    </ScrollView>
    <Text style={styles.sectionTitle}>Browse categories</Text>
    <View style={styles.categoryGrid}>
      {(taxonomy?.categories ?? []).filter((category) => !category.parentId).map((category, index) => (
        <Pressable key={category.id} testID={`home-category-${category.slug}`} onPress={() => browseCategory(category)} style={[styles.categoryCard, index % 2 === 0 ? styles.categoryViolet : styles.categoryOrange]}>
          <ProductPhoto asset={discoveryImageSource(categoryDiscoveryArt(category,taxonomy?.categories??[],taxonomy?.animals??[]))} label={category.label} fallback={category.label} style={{width:'100%',height:94,borderRadius:8}}/><Text style={styles.categoryTitle}>{category.label}</Text><Text style={styles.categoryLink}>Explore ›</Text>
        </Pressable>
      ))}
    </View>
    <Text style={styles.sectionTitle}>Published products</Text>
    {catalog.loading && !catalog.data ? <LoadingState /> : catalog.error ? <ErrorState message={catalog.error} onRetry={() => setBrowseReload((current) => current + 1)} /> : productList(products.slice(0, 6))}
    <Pressable onPress={() => setTab('shop')} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>Browse all products</Text></Pressable>
  </>;

  const renderShop = () => <>
    <Text style={styles.pageTitle}>Marketplace</Text>
    <Text style={styles.muted}>Find products for pets, livestock and the farm.</Text>
    {process.env.EXPO_PUBLIC_VETIT_TEST_AI_SEARCH_UI==='true'&&nativeModeration&&taxonomy&&catalog.data?.state==='available'&&<NativeCatalogueAssistant session={nativeModeration.session} taxonomy={taxonomy} apiBaseUrl={API_BASE_URL} testApiOrigin={API_BASE_URL} language={preference.state.requestedLanguage} onApply={applyAssistantFilters}/>}
    <TextInput value={query} onChangeText={(value) => { setQuery(value); setPage(1); }} placeholder="Search products" placeholderTextColor={colors.muted} style={styles.input} returnKeyType="search" accessibilityLabel="Search products" />
    <Pressable accessibilityRole="button" onPress={()=>{setCursorMode(current=>!current);setSort('newest');setPage(1);setCursorPosition({scope:cursorScope});}}><Text style={styles.inlineLink}>{windowMode?'Use numbered pages':'Browse latest arrivals'}</Text></Pressable>
    {windowMode&&<Text style={styles.note}>Newest first, without page numbers. Products can change while you browse.</Text>}
    <ShopSelectionMenu testID="shop-animal" label="Pets & livestock" options={[{slug: '', label: 'All'}, ...(taxonomy?.animals ?? [])]}
      selectedSlug={animalSlug} onSelect={slug => { setAnimalSlug(slug); setCategorySlug(''); setPage(1); }} />
    <ShopSelectionMenu testID="shop-category" label="Categories" options={[{slug: '', label: 'All categories'}, ...categoryTree.roots]}
      selectedSlug={categoryTree.breadcrumbs[0]?.slug ?? categorySlug} onSelect={slug => { setCategorySlug(slug); setPage(1); }} />
    {!!categoryTree.breadcrumbs.length && <View style={styles.filterRow} accessibilityLabel="Category breadcrumb">{categoryTree.breadcrumbs.map(category=><Chip key={category.id} label={category.label} selected={categorySlug===category.slug} onPress={()=>{setCategorySlug(category.slug);setPage(1);}}/>)}</View>}
    {!!categoryTree.children.length && <ShopSelectionMenu testID="shop-subcategory" label="Subcategories" options={categoryTree.children}
      selectedSlug={categorySlug} onSelect={slug => { setCategorySlug(slug); setPage(1); }} />}
    <View style={styles.filterRow}>
      <TextInput value={minPrice} onChangeText={setMinPrice} placeholder="Min ₹" keyboardType="decimal-pad" style={[styles.input, styles.priceInput]} accessibilityLabel="Minimum price in rupees" />
      <TextInput value={maxPrice} onChangeText={setMaxPrice} placeholder="Max ₹" keyboardType="decimal-pad" style={[styles.input, styles.priceInput]} accessibilityLabel="Maximum price in rupees" />
      <View style={styles.sortGroup}>
        {(['newest', 'price-asc', 'price-desc','name'] as const).map((option) => <Chip key={option} label={option === 'newest' ? 'Recent' : option === 'price-asc' ? '₹ Low' : option==='name'?'Name':'₹ High'} selected={sort === option} onPress={() => { setSort(option); setCursorMode(false); setPage(1); }} />)}
      </View>
    </View>
    {!!priceError&&<Text accessibilityRole="alert" style={styles.note}>{priceError} Your filters have been kept; correct the range and apply again.</Text>}
    {(minPrice.trim()!==appliedPrice.min||maxPrice.trim()!==appliedPrice.max)&&<Text style={styles.note}>Price changes have not been applied. Results still use the previous range.</Text>}
    <View style={styles.filterRow}><Pressable accessibilityRole="button" onPress={applyPrices} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>Apply price range</Text></Pressable><Pressable accessibilityRole="button" onPress={resetFilters}><Text style={styles.inlineLink}>Clear filters</Text></Pressable></View>
    {catalog.loading && catalog.data && <Text style={styles.note} accessibilityLiveRegion="polite">{language==='hi'?'परिणाम अपडेट हो रहे हैं…':'Updating results…'}</Text>}
    {numbered?.truncated&&<Text style={styles.note}>Results are limited to the first 1,000 published listings.</Text>}
    {catalog.loading && !catalog.data ? <LoadingState /> : catalog.error ? <ErrorState message={catalog.error} onRetry={() => setBrowseReload((current) => current + 1)} /> : productList(products)}
    {numbered && !windowMode && !catalog.error && <View style={styles.pagination}>
      <Pressable disabled={catalog.loading || !numbered.hasPrevious} onPress={() => setPage(Math.max(1,(numbered?.page??1)-1))}><Text style={numbered.hasPrevious ? styles.inlineLink : styles.disabledLink}>‹ Previous</Text></Pressable>
      <Text style={styles.muted}>Page {numbered.page} of {numbered.pageCount}</Text>
      <Pressable disabled={catalog.loading || !numbered.hasNext} onPress={() => setPage((numbered?.page??1)+1)}><Text style={numbered.hasNext ? styles.inlineLink : styles.disabledLink}>Next ›</Text></Pressable>
    </View>}
    {cursorWindow&&windowMode&&!catalog.error&&<View style={styles.pagination}>
     <Pressable accessibilityRole="button" disabled={!windowMode||loadedWindowScope!==cursorScope||catalog.loading||!cursorWindow.previousCursor} onPress={()=>setCursorPosition({scope:cursorScope,token:cursorWindow.previousCursor??undefined})}><Text style={cursorWindow.previousCursor?styles.inlineLink:styles.disabledLink}>‹ Previous</Text></Pressable>
     <Text style={styles.muted}>{products.length} products shown</Text>
     <Pressable accessibilityRole="button" disabled={!windowMode||loadedWindowScope!==cursorScope||catalog.loading||!cursorWindow.nextCursor} onPress={()=>setCursorPosition({scope:cursorScope,token:cursorWindow.nextCursor??undefined})}><Text style={cursorWindow.nextCursor?styles.inlineLink:styles.disabledLink}>Next ›</Text></Pressable>
    </View>}
  </>;

  const renderCart = () => <>
    <Text style={styles.pageTitle}>{copy.cart}</Text>
    <Text style={styles.muted}>{copy.preview} {shell.cartMemory}</Text>
    {cart.length === 0 ? <View style={styles.emptyBox}><Text style={styles.emptyTitle}>{shell.emptyCart}</Text><Pressable onPress={() => setTab('shop')}><Text style={styles.inlineLink}>{copy.shop}</Text></Pressable></View> : <>
      {cart.map((line) => {
        const lineTotal = previewCartSubtotal([line]);
        const lineTitle = line.variant ? `${line.product.title} · ${line.variant.label}` : line.product.title;
        return <View key={`${line.product.id}:${line.variant?.id ?? ''}`} testID={`cart-line-${line.product.slug}`} style={styles.cartLine}>
        <View style={styles.cartLineText}><Text style={styles.productTitle}>{lineTitle}</Text><Text style={styles.muted}>{line.variant ? currency.format(line.variant.priceMinor / 100) : money(line.product)} × {line.quantity} = {lineTotal === null ? '—' : formatWorkspaceMoney(lineTotal,'INR',language)}</Text>
          <View style={styles.filterRow}>
            <Pressable style={styles.cartStep} disabled={line.quantity <= 1} accessibilityRole="button" accessibilityLabel={`${copy.decrease}: ${lineTitle}`} onPress={() => { setCartMessage(''); setCart(items => changePreviewCart(items,{action:'quantity',id:line.product.id,variantId:line.variant?.id,quantity:line.quantity-1})); }}><Text style={line.quantity <= 1 ? styles.disabledLink : styles.inlineLink}>−</Text></Pressable>
            <Text accessibilityLiveRegion="polite" style={styles.productTitle}>{copy.qty} {line.quantity}</Text>
            <Pressable style={styles.cartStep} disabled={line.quantity >= 99} accessibilityRole="button" accessibilityLabel={`${copy.increase}: ${lineTitle}`} onPress={() => { setCartMessage(''); setCart(items => changePreviewCart(items,{action:'quantity',id:line.product.id,variantId:line.variant?.id,quantity:line.quantity+1})); }}><Text style={line.quantity >= 99 ? styles.disabledLink : styles.inlineLink}>＋</Text></Pressable>
          </View>
        </View>
        <Pressable style={styles.cartRemove} accessibilityRole="button" accessibilityLabel={`${copy.remove}: ${lineTitle}`} onPress={() => { setCartMessage(''); setCart(items => changePreviewCart(items,{action:'remove',id:line.product.id,variantId:line.variant?.id})); }}><Text style={styles.inlineLink}>{copy.remove}</Text></Pressable>
      </View>;
      })}
      <Text accessibilityLiveRegion="polite" style={styles.productPrice}>{copy.subtotal}: {cartTotal === null ? '—' : formatWorkspaceMoney(cartTotal,'INR',language)}</Text>
      <Text style={styles.note}>{copy.unknownTotal} {copy.unavailable}</Text>
    </>}
    {nativeModeration&&<NativeCheckoutReview session={nativeModeration.session} apiBaseUrl={API_BASE_URL} testApiOrigin={API_BASE_URL} lines={cart.map(line=>({listingId:line.product.id,variantId:line.variant?.id,quantity:line.quantity}))} language={language} onManageAddresses={()=>{setDetailKey(null);setAccountScreen('addresses');setTab('account');}}/>}
    {!!cart.length&&<>
      <Pressable disabled style={[styles.primaryButton,styles.buttonDisabled]} accessibilityRole="button" accessibilityState={{disabled:true}}><Text style={styles.primaryButtonText}>{copy.checkout}</Text></Pressable>
      <Pressable onPress={() => setCart([])} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>{shell.clearCart}</Text></Pressable>
    </>}
    {nativeModeration&&<NativeSavedCart onRestore={restoreSavedBasket} session={nativeModeration.session} apiBaseUrl={API_BASE_URL} testApiOrigin={API_BASE_URL} preview={cart.map(line=>({listingId:line.product.id,variantId:line.variant?.id,quantity:line.quantity,title:line.variant?line.product.title+' · '+line.variant.label:line.product.title}))} language={language} onSignIn={()=>{setDetailKey(null);setAccountScreen('profile');setTab('account');}}/>}
  </>;

  const serviceFiltered=!!(serviceCategory||Object.values(appliedServiceLocation).some(value=>value.trim()));
  const serviceEmpty=serviceEmptyNotice({truncated:serviceResults.data?.truncated,filtered:serviceFiltered,nearby:serviceResults.nearby});
  const clearServiceFilters=()=>{Keyboard.dismiss();setServiceCity('');setServiceLocality('');setServicePostalCode('');setServiceCategory('');setAppliedServiceLocation({city:'',locality:'',postalCode:''});setBookingService(null);setAvailability({});};
  const renderServices = () => DIRECTORY_PUBLIC&&showDirectory?<NativeServiceDirectory apiBaseUrl={API_BASE_URL} testApiOrigin={API_BASE_URL} language={language} correctionSession={DIRECTORY_CORRECTIONS?nativeModeration?.session:undefined} interestSession={DIRECTORY_INTEREST?nativeModeration?.session:undefined} onSeller={()=>{setShowDirectory(false);setAccountScreen('seller');setTab('account');}} onSignIn={()=>{setShowDirectory(false);setAccountScreen('profile');setTab('account');}} onClose={()=>setShowDirectory(false)} onVerified={city=>{setServiceCity(city);setServiceLocality('');setServicePostalCode('');setServiceCategory('');setAppliedServiceLocation({city,locality:'',postalCode:''});setBookingService(null);setProviderDetail(null);setAvailability({});setShowDirectory(false);}}/>:providerDetail?<NativeProviderProfile key={providerDetail} reviews={REVIEWS} businessId={providerDetail} apiBaseUrl={API_BASE_URL} testApiOrigin={API_BASE_URL} language={language}
    onFavourite={FAVOURITES?()=>{setFavouriteTarget({kind:'provider',targetId:providerDetail});setProviderDetail(null);setAccountScreen('favourites');setTab('account');}:undefined} onClose={()=>setProviderDetail(null)} renderBooking={nativeModeration?(id,close)=><NativeServiceBooking key={id} session={nativeModeration.session} apiBaseUrl={API_BASE_URL} testApiOrigin={API_BASE_URL} serviceListingId={id} language={language}
      onSignIn={()=>{setProviderDetail(null);setAccountScreen('profile');setTab('account');}} onManage={()=>{setProviderDetail(null);setAccountScreen('appointments');setTab('account');}} onClose={close}/>:undefined}/>:<>
    <Text style={styles.pageTitle}>Pet & vet services</Text>
    <Text style={styles.muted}>Find published, verified veterinary, grooming, boarding, daycare, training and livestock services by location.</Text>
    {DIRECTORY_PUBLIC&&<Pressable accessibilityRole="button" onPress={()=>{setBookingService(null);setProviderDetail(null);setAvailability({});setShowDirectory(true);}} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>{language==='hi'?'स्थानीय संपर्क निर्देशिका':'Browse local contact-only directory'}</Text></Pressable>}
    <TextInput value={serviceCity} onChangeText={setServiceCity} placeholder="City" placeholderTextColor={colors.muted} style={styles.input} accessibilityLabel="Service city" />
    <TextInput value={serviceLocality} onChangeText={setServiceLocality} placeholder="Area or locality" placeholderTextColor={colors.muted} style={styles.input} accessibilityLabel="Service locality" />
    <TextInput value={servicePostalCode} onChangeText={setServicePostalCode} placeholder="Postcode / PIN code" placeholderTextColor={colors.muted} style={styles.input} accessibilityLabel="Service postcode" autoCapitalize="characters" />
    <Pressable accessibilityRole="button" onPress={() => {Keyboard.dismiss();setAppliedServiceLocation({city:serviceCity,locality:serviceLocality,postalCode:servicePostalCode});}} style={styles.primaryButton}><Text style={styles.primaryButtonText}>Search services</Text></Pressable>
    {(serviceFiltered||serviceResults.nearby||!!(serviceCity||serviceLocality||servicePostalCode))&&<Pressable accessibilityRole="button" onPress={clearServiceFilters} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>Clear service filters</Text></Pressable>}
    <Text style={styles.filterLabel}>Nearby search distance</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
      {SERVICE_RADII.map(radius=><Chip key={radius} label={radius+' km'} selected={serviceRadius===radius} onPress={()=>setServiceRadius(radius)}/>)}
    </ScrollView>
    <Pressable accessibilityRole="button" disabled={serviceResults.loading} onPress={()=>{setBookingService(null);setAvailability({});void serviceDiscovery.current?.nearby(serviceCategory,serviceRadius);}} style={[styles.secondaryButton,serviceResults.loading&&styles.buttonDisabled]}><Text style={styles.secondaryButtonText}>Use my location</Text></Pressable>
    <Text style={styles.note}>With permission, approximate location is sent once to find nearby services in India. It is not saved on this device. Nearby search replaces the entered city, area or postcode.</Text>
    {serviceResults.stage==='permission'&&<Text accessibilityLiveRegion="polite">Waiting for location permission…</Text>}
    {serviceResults.stage==='locating'&&<Text accessibilityLiveRegion="polite">Finding your approximate location…</Text>}
    {serviceResults.nearby&&serviceResults.stage==='ready'&&<Text accessibilityLiveRegion="polite">Searched within {serviceResults.radiusKm} km of your location, not the entered city or postcode. Search again to change distance.</Text>}
    <Text style={styles.filterLabel}>Service type</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
      <Chip label="All services" selected={!serviceCategory} onPress={() => setServiceCategory('')} />
      {serviceCategoryOptions(serviceCategories).map((category) => <Chip key={category.slug} label={category.label} selected={serviceCategory === category.slug} onPress={() => setServiceCategory(category.slug)} />)}
    </ScrollView>
    {serviceResults.loading && serviceResults.data && <Text style={styles.note} accessibilityLiveRegion="polite">{language==='hi'?'सेवाएँ अपडेट हो रही हैं…':'Updating services…'}</Text>}
    {(serviceResults.loading || serviceResults.stage==='idle') && !serviceResults.data ? <LoadingState /> : serviceResults.error ? <ErrorState message={serviceResults.error} onRetry={() => {if(serviceResults.nearby)void serviceDiscovery.current?.nearby(serviceCategory,serviceRadius);else setServiceReload(current=>current+1);}} /> : (serviceResults.data?.services.length ?? 0) === 0 ?
      <View style={styles.emptyBox} accessibilityLiveRegion="polite"><Text style={styles.emptyTitle}>{serviceEmpty.title}</Text><Text style={styles.muted}>{serviceEmpty.message}</Text></View> :
      <View style={styles.serviceList}>{serviceResults.data?.services.map((service) => {
        const times = availability[service.id]?.result;
        const appointmentOptions=canRequestServiceAppointments(service);
        const nativeBookingAllowed=appointmentOptions&&!!nativeModeration;
        return <View key={service.id} style={styles.serviceCard}>
        <Text style={styles.eyebrow}>{service.categoryName}</Text><Text style={styles.productTitle}>{service.title}</Text>
        <Text style={styles.sellerName}>{service.providerName}</Text>
        {!!service.description && <Text style={styles.muted}>{service.description}</Text>}
        <Text style={styles.muted}>{[service.locality, service.city].filter(Boolean).join(', ') || 'Location details not listed'}</Text>
        <Text style={styles.productPrice}>{service.pricePaise === null ? 'Price not listed' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: service.currencyCode, maximumFractionDigits: 2 }).format(service.pricePaise / 100)}</Text>
        {service.distanceKm !== null && <Text style={styles.muted}>{service.distanceKm} km away</Text>}
        {appointmentOptions&&<>
        <Pressable disabled={availability[service.id]?.loading} onPress={() => void checkAvailability(service.id)} style={[styles.secondaryButton, availability[service.id]?.loading && styles.buttonDisabled]} accessibilityRole="button" accessibilityLabel={`Check appointment availability for ${service.title}`}><Text style={styles.secondaryButtonText}>Check availability</Text></Pressable>
        {!!availability[service.id]?.message && <Text style={styles.muted} accessibilityLiveRegion="polite">{availability[service.id].message}</Text>}
        {times && <>
          <Text style={styles.muted} accessibilityLiveRegion="polite">{formatAppointmentAvailability(times, value => appointmentTime(value, language))}</Text>
          {times.slots.slice(1, 4).map(slot => <Text key={slot.id} style={styles.muted}>{appointmentTime(slot.startsAt, language)}</Text>)}
        </>}
        {nativeBookingAllowed&&<Pressable onPress={()=>setBookingService(service.id)} style={styles.primaryButton} accessibilityRole="button" accessibilityLabel={`Book appointment in app for ${service.title}`}><Text style={styles.primaryButtonText}>Book appointment in app</Text></Pressable>}
        {nativeModeration&&nativeBookingAllowed&&bookingService===service.id&&!serviceResults.loading&&<NativeServiceBooking key={service.id} session={nativeModeration.session} apiBaseUrl={API_BASE_URL} testApiOrigin={API_BASE_URL} serviceListingId={service.id} language={language}
          onSignIn={()=>{setBookingService(null);setAccountScreen('profile');setTab('account');}}
          onManage={()=>{setBookingService(null);setAccountScreen('appointments');setTab('account');}} onClose={()=>setBookingService(null)}/>}
        {!nativeBookingAllowed&&<Pressable onPress={() => openWeb(`/appointments?service=${encodeURIComponent(service.id)}`)} style={styles.secondaryButton} accessibilityRole="button"><Text style={styles.secondaryButtonText}>Appointments and waiting list online</Text></Pressable>}
        </>}
        {!appointmentOptions&&<Text style={styles.muted}>{serviceAppointmentNotice(service)}</Text>}
        {/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(service.businessId)&&<Pressable accessibilityRole="button" onPress={()=>{setBookingService(null);setProviderDetail(service.businessId);}} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>View provider</Text></Pressable>}
      </View>; })}</View>}
    {serviceResults.data?.truncated&&serviceResults.data.services.length>0&&<Text style={styles.note}>{serviceCoverageNotice(true,serviceResults.data.services.length)}</Text>}
    <Text style={styles.note}>Check availability and request appointments using your signed-in account. Appointment management requires the enabled Test service; online access remains available.</Text>
  </>;

  return <SafeAreaProvider initialMetrics={initialWindowMetrics}>
  <SafeAreaView edges={['top','left','right']} style={styles.app}>
    <StatusBar barStyle="dark-content" />
    <View style={styles.topBar}><View style={styles.topLogoSlot}><Image source={require('../Vetit-online-transparent.png')} style={styles.topLogo} resizeMode="contain" /></View><Pressable style={styles.headerAction} accessibilityRole="button" accessibilityLabel={shell.chooseLanguage} onPress={() => setShowLanguageSettings(current=>!current)}><Text style={styles.inlineLink}>{shell.language}</Text></Pressable><Pressable style={styles.headerAction} accessibilityRole="button" onPress={() => { setDetailKey(null); setTab('cart'); }}><Text style={styles.cartBadge}>{copy.cart} · {cartCount}</Text></Pressable></View>
    <ScrollView contentContainerStyle={styles.screenContent} keyboardShouldPersistTaps="handled">
      {webHandoff&&<View style={styles.emptyBox} accessibilityLiveRegion="polite"><Text style={styles.emptyTitle}>{webHandoff.failed?shell.websiteFailed:shell.openingWebsite}</Text><Text style={styles.muted}>{webHandoff.secureRequired?shell.secureWebsite:webHandoff.failed?shell.websiteRetryHint:shell.websiteHandoff}</Text>{webHandoff.failed&&<>{!webHandoff.secureRequired&&<Pressable accessibilityRole="button" onPress={()=>void openWeb(webHandoff.path)}><Text style={styles.inlineLink}>{shell.retryWebsite}</Text></Pressable>}<Pressable accessibilityRole="button" onPress={()=>setWebHandoff(null)}><Text style={styles.inlineLink}>{shell.stay}</Text></Pressable></>}</View>}
      {showLanguageSettings&&<NativeLanguagePreference state={preference.state} language={language} onChoose={preference.choose} onClose={()=>setShowLanguageSettings(false)}/>}
      {locale.fallback&&!showLanguageSettings&&<Text style={styles.note} accessibilityLiveRegion="polite">{shell.fallback}</Text>}
      {!!cartMessage && <Text style={styles.note} accessibilityLiveRegion="polite">{shell.cartMessages[cartMessage]}</Text>}
      {detailKey ? detail.key!==detailKey||detail.loading ? <LoadingState /> : detail.error ? <ErrorState message={detail.error} onRetry={() => setDetailReload((current) => current + 1)} /> : selectedProduct ? <ProductDetail product={selectedProduct} buyAgain={buyAgain} language={language} onBack={() => setDetailKey(null)} onAdd={variantId => addToCart(selectedProduct,variantId)} onCategory={() => browseProductCategory(selectedProduct)} onFavourite={FAVOURITES?()=>{setFavouriteTarget({kind:'product',targetId:selectedProduct.id});setDetailKey(null);setAccountScreen('favourites');setTab('account');}:undefined} /> : <View style={styles.emptyBox}><Text style={styles.emptyTitle}>Product is no longer available</Text><Pressable onPress={() => setDetailKey(null)}><Text style={styles.inlineLink}>Back to browsing</Text></Pressable></View>
        : tab === 'home' ? renderHome() : tab === 'shop' ? renderShop() : tab === 'cart' ? renderCart() : tab === 'services' ? renderServices()
        : <NativeAccount screen={accountScreen} onNavigate={next => { setWebHandoff(null); setFavouriteTarget(null); setAccountScreen(next); }}
          native={nativeModeration} moderation={moderation} apiOrigin={API_BASE_URL} webOrigin={WEB_BASE_URL} testBuildRevision={TEST_BUILD_REVISION} legalPreview={LEGAL_PREVIEW} deletionIntake={DELETION_INTAKE} supportIntake={SUPPORT_INTAKE} community={COMMUNITY} animals={ANIMALS} animalReminders={ANIMAL_REMINDERS} reviews={REVIEWS} favourites={FAVOURITES} favouriteTarget={favouriteTarget} stockHealth={STOCK_HEALTH} onAddWholeOrder={addWholeOrder} onBuyAgain={target=>{setFavouriteTarget(null);setAccountScreen(null);setProviderDetail(null);setTab('shop');setBuyAgain(target);setRawDetailKey(target.listingId);setDetail({key:target.listingId,loading:true,data:null,error:null});}} onOpenFavourite={target=>{setFavouriteTarget(null);setAccountScreen(null);if(target.kind==='product'){setProviderDetail(null);setTab('shop');setDetailKey(target.targetId);}else{setDetailKey(null);setTab('services');setProviderDetail(target.targetId);}}} orderNotifications={ORDER_NOTIFICATIONS} paymentNotifications={PAYMENT_NOTIFICATIONS} returnHistory={RETURN_HISTORY}
          language={language} openWeb={path => void openWeb(path)} />}
    </ScrollView>
    <SafeAreaView edges={['bottom']} style={styles.tabBar}>{tabs.map((item) => <Pressable key={item.id} testID={`tab-${item.id}`} onPress={() => { setDetailKey(null); if(item.id==='account'){setAccountScreen(null);setFavouriteTarget(null);} setTab(item.id); }} style={styles.tabItem} accessibilityRole="button" accessibilityState={{ selected: tab === item.id }}>
      <Text style={[styles.tabLabel, tab === item.id && styles.tabLabelActive]}>{shell.tabs[item.id]}{item.id === 'cart' && cartCount > 0 ? ` (${cartCount})` : ''}</Text>
    </Pressable>)}</SafeAreaView>
  </SafeAreaView>
  </SafeAreaProvider>;
}

function LoadingState() {
  return <View style={styles.stateBox}><ActivityIndicator color={colors.violet} /><Text style={styles.muted}>Loading the Vetit marketplace…</Text></View>;
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <View style={styles.stateBox}><Text style={styles.emptyTitle}>Catalogue unavailable</Text><Text style={styles.muted}>{message} Check your connection and try again.</Text><Pressable onPress={onRetry} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>Retry</Text></Pressable></View>;
}

const colors = { violet: '#6339a8', violetDark: '#452779', violetPale: '#f2ecfa', orange: '#f27d32', orangePale: '#fff1e7', background: '#fffdfb', ink: '#292431', muted: '#716b78', border: '#e8e1ed', white: '#ffffff' };
const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: colors.background },
  topBar: { minHeight: 54, gap: 8, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  topLogoSlot: { flex: 1, minWidth: 0 }, topLogo: { width: '100%', maxWidth: 138, height: 40 }, headerAction: { minHeight: 48, minWidth: 48, flexShrink: 1, justifyContent: 'center', alignItems: 'center' }, cartBadge: { color: colors.violet, fontWeight: '700' },
  screenContent: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 30 },
  hero: { backgroundColor: colors.violetPale, borderRadius: 22, padding: 20, marginBottom: 22, borderBottomWidth: 4, borderBottomColor: colors.orange },
  heroTitle: { fontSize: 27, lineHeight: 33, fontWeight: '800', color: colors.violetDark },
  heroBody: { fontSize: 15, color: colors.muted, marginTop: 8, marginBottom: 16 },
  pageTitle: { fontSize: 27, fontWeight: '800', color: colors.ink, marginBottom: 6 }, sectionTitle: { fontSize: 19, fontWeight: '800', color: colors.ink, marginTop: 16, marginBottom: 11 },
  eyebrow: { color: colors.orange, fontWeight: '800', textTransform: 'uppercase', marginTop: 18 },
  horizontalChips: { gap: 8, paddingBottom: 7 }, chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: colors.white }, chipSelected: { backgroundColor: colors.violet, borderColor: colors.violet }, chipText: { color: colors.ink, fontSize: 13, fontWeight: '600' }, chipTextSelected: { color: colors.white },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, categoryCard: { width: '47%', minHeight: 118, padding: 13, borderRadius: 16, justifyContent: 'space-between' }, categoryViolet: { backgroundColor: colors.violetPale }, categoryOrange: { backgroundColor: colors.orangePale }, categoryMark: { color: colors.violet, fontSize: 21, fontWeight: '900' }, categoryTitle: { color: colors.ink, fontSize: 15, fontWeight: '800' }, categoryLink: { color: colors.violet, fontSize: 12, fontWeight: '700' },
  input: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 12, minHeight: 46, paddingHorizontal: 13, color: colors.ink, marginTop: 12 }, filterLabel: { color: colors.ink, fontWeight: '700', marginTop: 13, marginBottom: 8 }, filterRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }, priceInput: { flex: 1, minWidth: 90 }, sortGroup: { flexDirection: 'row', gap: 5 },
  productList: { gap: 13, marginTop: 12 }, serviceList: { gap: 12, marginTop: 12 }, serviceCard: { backgroundColor: colors.white, borderRadius: 16, padding: 15, borderWidth: 1, borderColor: colors.border }, productCard: { backgroundColor: colors.white, borderRadius: 17, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, paddingBottom: 12 }, productImage: { width: '100%', height: 190, backgroundColor: colors.violetPale }, imageFallback: { backgroundColor: colors.violetPale, alignItems: 'center', justifyContent: 'center', padding: 16 }, detailImage: { width: '100%', height: 270, borderRadius: 18, backgroundColor: colors.violetPale, marginTop: 14 }, fallbackCategory: { color: colors.violet, fontSize: 20, fontWeight: '800' }, fallbackCaption: { color: colors.muted, fontSize: 12, marginTop: 5 }, productInfo: { paddingHorizontal: 14, paddingTop: 12 }, sellerName: { color: colors.muted, fontSize: 12 }, productTitle: { color: colors.ink, fontSize: 16, fontWeight: '700', marginTop: 5 }, productPrice: { color: colors.violetDark, fontWeight: '800', fontSize: 17, marginTop: 7 }, addButton: { alignSelf: 'flex-start', marginHorizontal: 14, marginTop: 12, backgroundColor: colors.orange, paddingHorizontal: 15, paddingVertical: 10, borderRadius: 10 }, addButtonText: { color: colors.white, fontWeight: '800', fontSize: 13 },
  primaryButton: { backgroundColor: colors.violet, paddingHorizontal: 18, paddingVertical: 13, borderRadius: 12, alignSelf: 'flex-start', marginTop: 10 }, primaryButtonText: { color: colors.white, fontWeight: '800' }, secondaryButton: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 11, borderWidth: 1, borderColor: colors.violet, borderRadius: 11, marginTop: 13 }, secondaryButtonText: { color: colors.violet, fontWeight: '800' }, buttonDisabled: { opacity: 0.45 },
  stateBox: { alignItems: 'center', padding: 28, gap: 10, backgroundColor: colors.violetPale, borderRadius: 16, marginTop: 16 }, emptyBox: { alignItems: 'flex-start', padding: 20, gap: 8, backgroundColor: colors.violetPale, borderRadius: 16, marginTop: 16 }, emptyTitle: { color: colors.ink, fontSize: 17, fontWeight: '800' }, muted: { color: colors.muted, fontSize: 13, lineHeight: 19 }, inlineLink: { color: colors.violet, fontWeight: '800', paddingVertical: 5 }, disabledLink: { color: '#aaa4af', fontWeight: '700' },
  pagination: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18, paddingVertical: 8 }, detailTitle: { color: colors.ink, fontSize: 27, fontWeight: '800', marginTop: 7 }, description: { color: colors.muted, fontSize: 15, lineHeight: 23, marginTop: 12 }, backLink: { color: colors.violet, fontWeight: '800', paddingVertical: 8 }, note: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 10 },
  cartStep: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.violetPale, borderRadius: 12 },
  cartRemove: { minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 6 },
  cartLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: colors.border, paddingVertical: 14, gap: 10 }, cartLineText: { flex: 1 }, infoCard: { backgroundColor: colors.violetPale, borderRadius: 18, padding: 18, marginTop: 25 }, tabBar: { flexDirection: 'row', justifyContent: 'space-around', backgroundColor: colors.white, borderTopWidth: 1, borderColor: colors.border, }, tabItem: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, paddingVertical: 6 }, tabLabel: { textAlign: 'center', color: colors.ink, fontWeight: '600', fontSize: 12 }, tabLabelActive: { color: colors.violetDark, fontWeight: '900' },
});
