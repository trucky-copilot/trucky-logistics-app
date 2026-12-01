import {createContext,useContext,useEffect,useRef,useState} from 'react';
import {base44} from '@/api/base44Client';
import {useAuth} from './AuthContext';
import {useAppState} from './AppStateContext';
import {createLivePlanRefresh} from './livePlanRefresh.mjs';
import {useDemo} from './DemoContext';
import {livePlanView} from './livePlanView.mjs';
import ActivatingAccountScreen from '@/components/ActivatingAccountScreen';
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
 // Sin pantalla "Verificando cuenta…": la app abre de una vez. Si luego la cuenta
 // resulta bloqueada se muestra el aviso; el servidor igual valida cada operación.
 if(live.loading)return <>{children}</>;
 // A transient error is a notice, not a fake subscription denial. Server gates
 // remain authoritative and reject unverified protected operations.
 if(live.managed&&live.blocked&&live.checkoutPending)return <ActivatingAccountScreen />;
 if(live.managed&&live.blocked)return <main className="min-h-screen flex items-center justify-center p-6"><section className="max-w-md space-y-4 border rounded-xl p-6"><h1 className="text-xl font-semibold">{live.code==='LIVE_PAYMENT_DISPUTED'?'Acceso suspendido':live.code==='LIVE_PAYMENT_REQUIRED'?'Tu suscripción no está activa':'Verifica tu suscripción'}</h1><p>{live.code==='LIVE_PAYMENT_DISPUTED'?'Hay un reclamo (contracargo) abierto sobre el pago de esta cuenta. El acceso vuelve cuando se resuelva; escríbenos desde trucky-ai.com.':live.code==='LIVE_PAYMENT_REQUIRED'?'La suscripción de esta cuenta fue cancelada o tiene un pago pendiente. Para volver a usar Trucky, escríbenos desde trucky-ai.com. No crees otra suscripción.':'No pudimos confirmar una suscripción vigente para esta cuenta y empresa. No crees otra si ya pagaste.'}</p><p role="status">{live.code}</p><a className="block underline" href="https://www.trucky-ai.com">Volver a Trucky web</a></section></main>;
 return <>{live.unavailable&&<div role="status">No pudimos actualizar el estado de tu plan. Reintentaremos sin cerrar tu sesión.</div>}{children}</>;
}
