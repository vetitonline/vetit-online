import React, {useEffect, useState} from 'react';
import {ActivityIndicator, AppState, Pressable, StyleSheet, Text, View} from 'react-native';
import {NativeSignIn} from './NativeSignIn';
import {NativeLegalPreview} from './NativeLegalPreview';
import {NativeAnimalReminders} from './NativeAnimalReminders';
import {NativeAnimalProfiles} from './NativeAnimalProfiles';
import {NativeVerifiedReviews} from './NativeVerifiedReviews';
import type {ReviewEvidence} from '../../src/lib/buyer/verified-reviews.js';
import {NativeFavourites} from './NativeFavourites';
import type {CheckoutQuoteResponse} from '../../src/lib/commerce/checkout-quote.js';
import type {RepeatTarget} from '../../src/lib/buyer/order-repeat.js';
import type {FavouriteTarget} from '../../src/lib/buyer/favourites.js';
import {NativeCommunity} from './NativeCommunity';
import {NativeSupport} from './NativeSupport';
import {NativeAccountDeletion} from './NativeAccountDeletion';
import {NativeModeration, type NativeModerationProps} from './NativeModeration';
import {ModerationWorkspace, type ModerationWorkspaceProps} from './ModerationWorkspace';
import {NativePaymentNotifications} from './NativePaymentNotifications';
import {NativeReturnHistory} from './NativeReturnHistory';
import {NativeOrderNotifications} from './NativeOrderNotifications';
import type {ParcelSupportTarget} from '../../src/lib/support/parcel-context.js';
import {NativeBuyerOrders} from './NativeBuyerOrders';
import {NativeAddressBook} from './NativeAddressBook';
import {NativeAppointments} from './NativeAppointments';
import {NativeCustomerAppointments} from './NativeCustomerAppointments';
import {NativeAppointmentNotifications} from './NativeAppointmentNotifications';
import {NativeSellerCatalogue} from './NativeSellerCatalogue';
import {NativeSellerOnboarding} from './NativeSellerOnboarding';
import {NativeProviderSetup} from './NativeProviderSetup';
import {nativeProviderSetupCorrectionsEnabled} from './provider-setup-corrections.js';
import {nativeDirectoryClaimsEnabled} from './directory-claim.js';
import {NativeProviderActivation} from './NativeProviderActivation';
import {NativeProviderServices} from './NativeProviderServices';
import {NativeStockHealth} from './NativeStockHealth';
import {NativeSellerOperations} from './NativeSellerOperations';
import type {NativeIdentity} from './moderation-session.js';

const sections = [
  {id: 'profile', icon: '👤', en: 'Profile and sign-in', hi: 'प्रोफ़ाइल और साइन इन'},
  {id: 'addresses', icon: '⌂', en: 'Delivery addresses', hi: 'डिलीवरी पते'},
  {id: 'orders', icon: '📦', en: 'Orders', hi: 'ऑर्डर'},
  {id:'return-history',icon:'↶',en:'Return requests',hi:'वापसी अनुरोध'},
  {id:'order-notifications',icon:'🔔',en:'Order notifications',hi:'ऑर्डर सूचनाएँ'},
  {id:'payment-notifications',icon:'₹',en:'Payment and refund notifications',hi:'भुगतान और रिफंड सूचनाएँ'},
  {id: 'appointments', icon: '📅', en: 'Appointments', hi: 'अपॉइंटमेंट'},
  {id: 'notifications', icon: '🔔', en: 'Notifications', hi: 'सूचनाएँ'},
  {id: 'seller', icon: '🏪', en: 'Seller workspace', hi: 'विक्रेता कार्यक्षेत्र'},
  {id: 'provider', icon: '🗓️', en: 'Provider schedule', hi: 'सेवा प्रदाता का समय'},
  {id: 'review', icon: '📋', en: 'Listing review', hi: 'लिस्टिंग समीक्षा'},
  {id:'animal-reminders',icon:'♧',en:'Care reminders',hi:'देखभाल अनुस्मारक'},
  {id:'animals',icon:'♡',en:'My pets and livestock',hi:'मेरे पालतू जानवर और पशुधन'},
  {id:'my-reviews',icon:'★',en:'My reviews',hi:'मेरी समीक्षाएँ'},
  {id:'favourites',icon:'♡',en:'Favourites',hi:'पसंदीदा'},
  {id:'community',icon:'♧',en:'Vetit Community',hi:'वेटिट समुदाय'},
  {id:'support',icon:'?',en:'Support requests',hi:'सहायता अनुरोध'},
  {id: 'delete-account',icon:'§',en:'Request account deletion',hi:'खाता हटाने का अनुरोध'},
  {id: 'legal', icon: '§', en: 'Legal and privacy review — draft', hi: 'कानूनी और गोपनीयता समीक्षा — प्रारूप'},
] as const;

export type AccountScreen = (typeof sections)[number]['id'];

function AccountRow({label, icon, onPress, id, disabled = false}: {
  label: string; icon?: string; onPress: () => void; id?: string; disabled?: boolean;
}) {
  return <Pressable testID={id} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
    style={({pressed}) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}>
    {icon && <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no" style={styles.icon}>{icon}</Text>}
    <Text style={styles.rowLabel}>{label}</Text>
    <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no" style={styles.chevron}>›</Text>
  </Pressable>;
}

export function NativeAccount({screen, onNavigate, native, moderation, apiOrigin, webOrigin, language, openWeb, testBuildRevision, legalPreview=false,deletionIntake=false,supportIntake=false,orderNotifications=false,paymentNotifications=false,returnHistory=false,community=false,animals=false,animalReminders=false,reviews=false,favourites=false,favouriteTarget,onOpenFavourite,onBuyAgain,onAddWholeOrder,stockHealth=false}: {
  screen: AccountScreen | null; onNavigate: (screen: AccountScreen | null) => void;
  native?: NativeModerationProps; moderation?: ModerationWorkspaceProps;
  apiOrigin: string; webOrigin: string; language: 'en' | 'hi'; openWeb: (path: string) => void; testBuildRevision?: string|null; legalPreview?: boolean; deletionIntake?:boolean; supportIntake?:boolean; orderNotifications?:boolean; paymentNotifications?:boolean; returnHistory?:boolean; community?:boolean; animals?:boolean; animalReminders?:boolean; reviews?:boolean; favourites?:boolean; favouriteTarget?:FavouriteTarget|null; onOpenFavourite?:(target:FavouriteTarget)=>void; onBuyAgain?:(target:RepeatTarget)=>void; onAddWholeOrder?:(quote:CheckoutQuoteResponse)=>boolean; stockHealth?:boolean;
}) {
  const [parcelSupport,setParcelSupport]=useState<{owner:string;target:ParcelSupportTarget}|null>(null);
  const [reminderProfile,setReminderProfile]=useState<string|null>(null);
  const [reviewEvidence,setReviewEvidence]=useState<ReviewEvidence|null>(null);
  const session = native?.session;
  const [verified, setVerified] = useState({session, identity: session?.snapshot() ?? null});
  const identity: NativeIdentity | null = verified.session === session ? verified.identity : null;
  useEffect(()=>{if(screen!=='support'||parcelSupport?.owner!==identity?.userId)setParcelSupport(null);},[screen,identity?.userId]);
  const [checking, setChecking] = useState(Boolean(session && !session.snapshot()));
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  // Keep a visited seller editor mounted when navigating within Account so a draft survives Back.
  const [sellerRefresh,setSellerRefresh]=useState(0);
  const [sellerOwner, setSellerOwner] = useState<NativeIdentity['userId'] | null>(null);
  const hi = language === 'hi';

  useEffect(() => {
    if (!session) return;
    let active = true;
    const update = (value: NativeIdentity | null) => {
      if (active) setVerified({session, identity: value});
    };
    update(session.snapshot());
    const unsubscribe = session.subscribe(update);
    const refresh = () => {
      setChecking(true);
      void session.refresh().catch(() => {}).finally(() => { if (active) setChecking(false); });
    };
    refresh();
    const lifecycle = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
      else session.clear();
    });
    return () => { active = false; unsubscribe(); lifecycle.remove(); session.clear(); };
  }, [session]);

  useEffect(() => {
    if (!identity) setSellerOwner(null);
    else if (screen === 'seller') setSellerOwner(identity.userId);
  }, [identity?.userId, screen]);

  const canReview = Boolean(identity?.reviewerHint || moderation);
  const visibleScreen = (screen === 'review' && !canReview) || (screen==='legal'&&!legalPreview) || (screen==='delete-account'&&!deletionIntake) || (screen==='community'&&!community) || (screen==='favourites'&&!favourites) || (screen==='my-reviews'&&!reviews) || (screen==='animals'&&!animals) || (screen==='animal-reminders'&&(!animalReminders||!animals)) || (screen==='support'&&!supportIntake) || (screen==='order-notifications'&&!orderNotifications) || (screen==='payment-notifications'&&!paymentNotifications) || (screen==='return-history'&&!returnHistory) ? null : screen;
  const activeSection = sections.find(section => section.id === visibleScreen);
  const openRow = (label: string, path: string) => <AccountRow label={label} onPress={() => openWeb(path)} />;
  const signInRow = () => <AccountRow label={hi ? 'साइन इन करें' : 'Sign in'} icon="🔑" onPress={() => onNavigate('profile')} />;
  const nativeProps = session && identity ? {session, apiBaseUrl: apiOrigin, testApiOrigin: apiOrigin, language} : null;

  const signOut = async () => {
    if (!native?.auth || signingOut) return;
    setSigningOut(true);
    setSignOutError(false);
    session?.clear();
    try { await native.auth.signOut(); }
    catch { setSignOutError(true); }
    finally { setSigningOut(false); }
  };

  return <View style={styles.screen}>
    {activeSection && <Pressable accessibilityRole="button" style={styles.back} onPress={() => onNavigate(null)}>
      <Text style={styles.link}>{hi ? '‹ खाते पर लौटें' : '‹ Back to account'}</Text>
    </Pressable>}
    <Text accessibilityRole="header" style={styles.title}>{activeSection?.[language] ?? (hi ? 'आपका Vetit खाता' : 'Your Vetit account')}</Text>
    {!activeSection && <>
      {!identity && signInRow()}
      <View style={styles.group}>
        {sections.filter(section => (section.id !== 'review' || canReview) && (section.id !== 'legal' || legalPreview) && (section.id!=='delete-account'||deletionIntake) && (section.id!=='community'||community) && (section.id!=='favourites'||favourites) && (section.id!=='my-reviews'||reviews) && (section.id!=='animals'||animals) && (section.id!=='animal-reminders'||animalReminders&&animals) && (section.id!=='support'||supportIntake) && (section.id!=='order-notifications'||orderNotifications) && (section.id!=='payment-notifications'||paymentNotifications) && (section.id!=='return-history'||returnHistory) && (section.id !== 'profile' || identity)).map(section =>
          <AccountRow key={section.id} id={`account-${section.id}`} label={section[language]} icon={section.icon} onPress={() => {setReviewEvidence(null);setReminderProfile(null);onNavigate(section.id);}} />)}
      </View>
      {testBuildRevision !== undefined && <Text testID="account-test-build" selectable style={styles.testBuild}>
        {typeof testBuildRevision==='string' && /^[a-f0-9]{40}$/.test(testBuildRevision)
          ? (hi ? 'टेस्ट बंडल: ' : 'Test bundle: ')+testBuildRevision.slice(0,12)
          : (hi ? 'टेस्ट बंडल का स्रोत सत्यापित नहीं है' : 'Test bundle source unverified')}
      </Text>}
    </>}
    {visibleScreen === 'profile' && <>
      {identity ? <Text style={styles.body}>{hi ? 'आप इस डिवाइस पर साइन इन हैं।' : 'You’re signed in on this device.'}</Text>
        : checking && session ? <ActivityIndicator accessibilityLabel={hi ? 'सत्र जाँच रहे हैं' : 'Checking sign-in'} />
        : native?.auth && session ? <NativeSignIn auth={native.auth} session={session} language={language} />
        : openRow(hi ? 'वेबसाइट पर साइन इन करें' : 'Continue to sign in online', '/login')}
      {native?.auth && (identity || signOutError || signingOut) && <AccountRow
        label={signingOut ? (hi ? 'साइन आउट हो रहा है' : 'Signing out…') : (hi ? 'इस डिवाइस से साइन आउट' : 'Sign out on this device')}
        disabled={signingOut} onPress={() => void signOut()} />}
      {signOutError && <Text accessibilityRole="alert" style={styles.body}>{hi ? 'साइन आउट की पुष्टि नहीं हुई। फिर कोशिश करें।' : 'Sign-out could not be confirmed. Try again.'}</Text>}
      {openRow(hi ? 'स्टाफ़ साइन इन ऑनलाइन' : 'Staff sign-in online', '/admin/login')}
    </>}
    {visibleScreen === 'addresses' && (nativeProps ? <NativeAddressBook key={identity?.userId} {...nativeProps} />
      : native ? signInRow() : openRow(hi ? 'पते ऑनलाइन देखें' : 'View addresses online', '/addresses'))}
    {visibleScreen === 'orders' && (nativeProps ? <NativeBuyerOrders key={identity?.userId} {...nativeProps} onBuyAgain={onBuyAgain} onAddWholeOrder={onAddWholeOrder} onParcelSupport={supportIntake&&identity?.userId?target=>{setParcelSupport({owner:identity.userId,target});onNavigate('support');}:undefined} onReview={reviews?id=>{setReviewEvidence({kind:'product',evidenceId:id});onNavigate('my-reviews');}:undefined} />
      : native ? signInRow() : openRow(hi ? 'ऑर्डर ऑनलाइन देखें' : 'View orders online', '/orders'))}
    {visibleScreen==='return-history'&&(nativeProps?<NativeReturnHistory key={identity?.userId} {...nativeProps}/>:native?signInRow():openRow(hi?'वापसी अनुरोध ऑनलाइन देखें':'View return requests online','/orders/returns'))}
    {visibleScreen==='order-notifications'&&(nativeProps?<NativeOrderNotifications key={identity?.userId} {...nativeProps}/>:native?signInRow():openRow(hi?'ऑर्डर सूचनाएँ ऑनलाइन':'View order notifications online','/orders/notifications'))}
    {visibleScreen==='payment-notifications'&&(nativeProps?<NativePaymentNotifications key={identity?.userId} {...nativeProps}/>:native?signInRow():openRow(hi?'भुगतान और रिफंड सूचनाएँ ऑनलाइन':'View payment and refund notifications online','/orders/payment-notifications'))}
    {visibleScreen === 'appointments' && <>
      {nativeProps ? <NativeCustomerAppointments key={identity?.userId} {...nativeProps} onReview={reviews?id=>{setReviewEvidence({kind:'provider',evidenceId:id});onNavigate('my-reviews');}:undefined} /> : native && signInRow()}
      {openRow(hi ? 'अपॉइंटमेंट ऑनलाइन प्रबंधित करें' : 'Manage appointments online', '/appointments')}
    </>}
    {visibleScreen === 'notifications' && (nativeProps ? <NativeAppointmentNotifications key={identity?.userId} {...nativeProps} />
      : native ? signInRow() : openRow(hi ? 'अपॉइंटमेंट सूचनाएँ ऑनलाइन देखें' : 'View appointment notifications online', '/appointments#appointment-notifications'))}
    {visibleScreen === 'seller' && <>
      {!nativeProps && native && signInRow()}
      {!nativeProps && openRow(hi ? 'विक्रेता डैशबोर्ड ऑनलाइन' : 'Open seller dashboard online', '/seller')}
      {nativeProps && <NativeSellerOnboarding key={'onboarding:'+identity?.userId} {...nativeProps} onConfirmed={()=>setSellerRefresh(v=>v+1)}
        onEditContact={webOrigin===apiOrigin?businessId=>openWeb('/seller#business-'+businessId):undefined}
        renderReview={native?.client&&native.requestId&&identity&&session?business=><ModerationWorkspace key={identity.userId+':seller:'+business.id} client={native.client} requestId={native.requestId} getSession={session.getSession} sessionUserId={identity.userId} kind="seller" subject={business.id} language={language} reviewer={false} readOnly={business.verificationStatus==='verified'}/>:undefined} />}
      {nativeProps && <AccountRow label={hi?'सेवा प्रदाता पंजीकरण':'Set up service provider'} onPress={()=>onNavigate('provider')} />}
      {nativeProps && <NativeSellerOperations key={identity?.userId} {...nativeProps} refreshToken={sellerRefresh} />}
      {stockHealth&&nativeProps&&<NativeStockHealth key={'stock-health:'+identity?.userId} {...nativeProps} refreshToken={sellerRefresh}/>}
    </>}
    {nativeProps && (visibleScreen === 'seller' || sellerOwner === identity?.userId) &&
      <View style={visibleScreen === 'seller' ? undefined : styles.hidden}>
        <NativeSellerCatalogue key={identity?.userId} {...nativeProps} webOrigin={webOrigin} nativeOnboarding refreshToken={sellerRefresh} />
      </View>}
    {visibleScreen === 'provider' && <>
      {nativeProps ? <><NativeProviderSetup key={'provider:'+identity?.userId} {...nativeProps} directoryClaims={nativeDirectoryClaimsEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_DIRECTORY_CLAIMS,testBuildRevision)} setupCorrections={nativeProviderSetupCorrectionsEnabled(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_PROVIDER_SETUP_CORRECTIONS,testBuildRevision)} onSeller={()=>onNavigate('seller')} /><NativeProviderActivation key={'activation:'+identity?.userId} {...nativeProps} /><NativeProviderServices key={'services:'+identity?.userId} {...nativeProps} onPhotos={listingId=>openWeb('/seller/service-photos?listing='+encodeURIComponent(listingId))} /><NativeAppointments {...nativeProps} audience="provider" /></> : native && signInRow()}
      {!nativeProps && openRow(hi?'सेवा प्रदाता पंजीकरण ऑनलाइन':'Set up service provider online','/seller/provider')}
      {openRow(hi ? 'सेवा प्रदाता का समय ऑनलाइन' : 'Open provider scheduling online', '/appointments#appointment-provider')}
    </>}
    {visibleScreen==='animal-reminders'&&animalReminders&&animals&&(nativeProps&&native?.requestId?<NativeAnimalReminders key={identity?.userId+':'+(reminderProfile??'all')} {...nativeProps} requestId={native.requestId} initialProfile={reminderProfile??undefined} onAnimals={()=>onNavigate('animals')}/>:native?signInRow():openRow('Care reminders','/animal-reminders'))}
    {visibleScreen==='animals'&&animals&&(nativeProps&&native?.requestId?<NativeAnimalProfiles key={identity?.userId} {...nativeProps} requestId={native.requestId} onReminders={animalReminders?id=>{setReminderProfile(id);onNavigate('animal-reminders');}:undefined}/>:native?signInRow():openRow('My pets and livestock','/animals'))}
    {visibleScreen==='my-reviews'&&reviews&&(nativeProps?<NativeVerifiedReviews key={identity?.userId+':'+(reviewEvidence?.evidenceId??'mine')} {...nativeProps} initialEvidence={reviewEvidence??undefined}/>:native?signInRow():openRow('My reviews','/my-reviews'))}
    {visibleScreen==='favourites'&&favourites&&(nativeProps?<NativeFavourites key={identity?.userId+':'+(favouriteTarget?.targetId??'list')} {...nativeProps} initialTarget={favouriteTarget??undefined} onOpenTarget={onOpenFavourite}/>:native?signInRow():openRow('Favourites','/favourites'))}
    {visibleScreen==='community'&&community&&(nativeProps&&native?.requestId?<NativeCommunity key={identity?.userId} {...nativeProps} requestId={native.requestId}/>:native?signInRow():openRow('Vetit Community','/community'))}
    {visibleScreen==='support'&&supportIntake&&(nativeProps&&native?.requestId?<NativeSupport key={identity?.userId} {...nativeProps} requestId={native.requestId} parcelTarget={parcelSupport?.owner===identity?.userId?parcelSupport?.target:undefined}/>:native?signInRow():openRow(hi?'ऑनलाइन सहायता अनुरोध':'Support requests online','/support'))}
    {visibleScreen==='delete-account'&&deletionIntake&&(nativeProps?<NativeAccountDeletion key={identity?.userId} {...nativeProps}/>:native?signInRow():openRow(hi?'खाता हटाने का अनुरोध ऑनलाइन':'Request account deletion online','/account-deletion'))}
    {visibleScreen === 'legal' && legalPreview && <NativeLegalPreview language={language}/>}
    {visibleScreen === 'review' && <>
      {nativeProps && identity?.reviewerHint && <NativeProviderActivation key={'activation-review:'+identity.userId} {...nativeProps} reviewer />}
      {native && identity?.reviewerHint && <NativeModeration {...native} language={language} section="review" />}
      {moderation && <ModerationWorkspace {...moderation} language={language} />}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  screen: {gap: 12, marginVertical: 4},
  title: {fontSize: 24, fontWeight: '800', color: '#452779'},
  body: {color: '#292431'},
  group: {gap: 6},
  row: {minHeight: 48, paddingVertical: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#e8e1ed', borderRadius: 12, backgroundColor: '#ffffff'},
  pressed: {backgroundColor: '#f2ecfa'},
  disabled: {opacity: 0.6},
  icon: {fontSize: 18, width: 26, textAlign: 'center'},
  rowLabel: {flex: 1, fontWeight: '600', color: '#292431'},
  chevron: {fontSize: 22, color: '#6339a8'},
  back: {minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start'},
  link: {color: '#6339a8', fontWeight: '700'},
  hidden: {display: 'none'},
  testBuild: {fontSize: 12, color: '#625a70', marginTop: 4},
});
