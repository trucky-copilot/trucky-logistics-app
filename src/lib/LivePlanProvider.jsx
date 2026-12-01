import {createContext,useContext,useEffect,useRef,useState} from 'react';
import {base44} from '@/api/base44Client';
import {useAuth} from './AuthContext';
import {useAppState} from './AppStateContext';
import {createLivePlanRefresh} from './livePlanRefresh.mjs';
import {useDemo} from './DemoContext';
import {livePlanView} from './livePlanView.mjs';
import ActivatingAccountScreen from '@/components/ActivatingAccountScreen';
import SubscriptionBlockedScreen from '@/components/SubscriptionBlockedScreen';
import {useLanguage} from './LanguageContext';
const Context=createContext({managed:false});
export const useLivePlan=()=>useContext(Context);
export function LivePlanProvider({children}){
 const {user}=useAuth();const {organization}=useAppState();
 const [state,setState]=useState({result:null,loading:true,unavailable:false});
 // Pago en curso: se consulta cada 10 s (si no, cada 60 s) hasta que se active.
 const pendingRef=useRef(false);pendingRef.current=state.result?.checkoutPending===true;
 useEffect(()=>{
  setState({result:null,loading:!!user?.id,unavailable:false});
  if(!user?.id)return;
  const refresh=createLivePlanRefresh(async()=>(await base44.functions.invoke('getMyPlan',{})).data,update=>{if(update.unavailable===false){try{sessionStorage.removeItem('trucky-plan-retry');}catch{}}setState(previous=>({...previous,...update}));});
  void refresh.refresh();
  const focus=()=>void refresh.refresh();window.addEventListener('focus',focus);
  let ticks=0;
  const timer=setInterval(()=>{ticks++;if(document.visibilityState==='visible'&&(pendingRef.current||ticks%6===0))void refresh.refresh();},10000);
  return()=>{refresh.dispose();clearInterval(timer);window.removeEventListener('focus',focus);};
 },[user?.id]);
 const view=livePlanView(state.result,organization?.id);
 return <Context.Provider value={{...view,allowed:state.result?.allowed===true&&!view.blocked,loading:state.loading,unavailable:state.unavailable,code:state.result?.code,checkoutPending:state.result?.checkoutPending===true&&state.result?.allowed!==true}}>{children}</Context.Provider>;
}
// Compose paid display with existing demo defaults; DemoContext itself is untouched.
export function useEffectivePlan(){
 const demo=useDemo(),live=useLivePlan();
 if(!live.managed)return demo;
 const plan=live.allowed?live.plan:'demo';
 return {...demo,planType:plan,isDemoUser:plan==='demo',isPlan29:plan==='plan_29',isPlan99:plan==='plan_99',isWhitelisted:false,isSubscribed:live.allowed,limits:demo.planLimits?.[plan]||demo.limits};
}
export function LivePlanBoundary({children}){
 const live=useLivePlan();
 const {user,logout}=useAuth();const {locale}=useLanguage();
 // Cerrar sesión desde el bloqueo (igual que la pantalla de demo vencida).
 const salir=()=>{try{['base44_access_token','token','base44_token','base44_user_id','base44_app_id'].forEach(k=>localStorage.removeItem(k));sessionStorage.clear();}catch{/* nada */}logout(false);window.location.replace('/');};
 // Sin pantalla "Verificando cuenta…": la app abre de una vez. Si luego la cuenta
 // resulta bloqueada se muestra el aviso; el servidor igual valida cada operación.
 if(live.loading)return <>{children}</>;
 // A transient error is a notice, not a fake subscription denial. Server gates
 // remain authoritative and reject unverified protected operations.
 if(live.managed&&live.blocked&&live.checkoutPending)return <ActivatingAccountScreen />;
 if(live.managed&&live.blocked)return <SubscriptionBlockedScreen code={live.code} locale={locale} email={user?.email||''} onLogout={salir}/>;
 return <>{live.unavailable&&<div role="status" className="fixed top-3 left-1/2 -translate-x-1/2 z-50 max-w-md w-[calc(100%-2rem)] rounded-xl border border-border bg-t-bg-surface px-4 py-2.5 text-xs text-muted-foreground shadow-popover text-center">{locale==='en'?'We could not refresh your plan status. We will retry without signing you out.':'No pudimos actualizar el estado de tu plan. Reintentaremos sin cerrar tu sesión.'}</div>}{children}</>;
}
