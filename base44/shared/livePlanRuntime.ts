import {academyPlanCredit} from './academyPlanCredit.ts';
import {paidPlanCredit} from './paidPlanCredit.ts';
import {hasOpenDispute} from './disputeCheck.ts';
import {createLivePlanCache} from './livePlanCache.ts';
const cachedPlan=createLivePlanCache();
import {resolveLivePlan} from './livePlanPolicy.ts';
export async function livePlanForUser(base44:any,user:any,options:{fresh?:boolean}={}){
 // OFF preserves all current users and avoids Redis/Stripe reads.
 if(Deno.env.get('BILLING_LIVE_ENFORCEMENT_ENABLED')!=='true')return {managed:false as const};
 const db=base44.asServiceRole.entities;
 const redis=liveBillingRedis;
 // Scope cache to authenticated identity AND current server price configuration.
 const cacheKey=JSON.stringify([user?.id,user?.email,Deno.env.get('STRIPE_LIVE_PRICE_OWNER_OP'),Deno.env.get('STRIPE_LIVE_PRICE_FLEET')]);
 const load=()=>resolveLivePlan(user,{enabled:true,redis,members:q=>db.OrganizationMember.filter(q),orgs:id=>db.Organization.filter({id}),prices:{owner_op:Deno.env.get('STRIPE_LIVE_PRICE_OWNER_OP'),fleet:Deno.env.get('STRIPE_LIVE_PRICE_FLEET')},
  subscription:async id=>{
   const key=Deno.env.get('STRIPE_LIVE_SECRET_KEY');if(!key||!/^(sk|rk)_live_.+/.test(key))throw Error('LIVE_KEY_REQUIRED');
   if(typeof id!=='string'||!/^sub_[A-Za-z0-9]+$/.test(id))throw Error('LIVE_MAPPING_REQUIRED');
   const url=new URL(`https://api.stripe.com/v1/subscriptions/${id}`);url.searchParams.append('expand[]','latest_invoice');
   const r=await fetch(url,{redirect:'manual',headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(12000)}).catch(()=>{throw Error('LIVE_SUBSCRIPTION_UNAVAILABLE');});
   if(!r.ok||r.status>=300)throw Error('LIVE_SUBSCRIPTION_UNAVAILABLE');
   const sub=await r.json();
   // Cancelada, impaga o vencida: no se calcula el crédito pagado. La política responde
   // LIVE_PAYMENT_REQUIRED y la app muestra el bloqueo. Antes, una suscripción ACADEMY
   // cancelada (factura de $0) lanzaba un error y la app reintentaba sin fin.
   if(sub.status!=='active')return {...sub,verifiedPaidCredit:null,paymentDisputed:false};
   const invoicesUrl=new URL('https://api.stripe.com/v1/invoices');invoicesUrl.searchParams.set('subscription',id);invoicesUrl.searchParams.set('status','paid');invoicesUrl.searchParams.set('limit','100');
   // Expand only invoice discounts, so the free-month exception verifies the actual coupon.
   if(sub.metadata?.academy_offer==='ACADEMY')invoicesUrl.searchParams.append('expand[]','data.discounts');
   const invoicesResponse=await fetch(invoicesUrl,{redirect:'manual',headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(12000)}).catch(()=>{throw Error('LIVE_SUBSCRIPTION_UNAVAILABLE');});
   if(!invoicesResponse.ok||invoicesResponse.status>=300)throw Error('LIVE_SUBSCRIPTION_UNAVAILABLE');
   const invoices=await invoicesResponse.json();
   const prices={owner_op:Deno.env.get('STRIPE_LIVE_PRICE_OWNER_OP'),fleet:Deno.env.get('STRIPE_LIVE_PRICE_FLEET')};
   let credit;
   try{credit=paidPlanCredit(sub,invoices.data||[],prices);}
   catch(error){
    // Ambiguous/failed paid credits never become free access. Ordinary zero invoices stay denied.
    if(!(error instanceof Error)||error.message!=='PAID_PLAN_CREDIT_REQUIRED')throw error;
    credit=await academyPlanCredit(sub,invoices.data||[],prices,redis);
   }
   // F5: contracargo abierto o perdido = acceso suspendido. Si Stripe no responde a esta
   // consulta (p. ej. la llave no tiene permiso de leer cobros), no se bloquea a nadie.
   let paymentDisputed=false;
   try{
    const get=async(u:URL)=>{const r=await fetch(u,{redirect:'manual',headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(12000)});if(!r.ok||r.status>=300)throw Error('DISPUTE_CHECK_UNAVAILABLE');return r.json();};
    paymentDisputed=await hasOpenDispute(get,typeof sub.customer==='string'?sub.customer:sub.customer?.id);
   }catch{console.warn('[livePlan] DISPUTE_CHECK_UNAVAILABLE');}
   return {...sub,verifiedPaidCredit:credit,paymentDisputed};
  },
 });
 return options.fresh?load():cachedPlan(cacheKey,load);
}

export const liveBillingRedis=async(command:unknown[])=>{
  const url=Deno.env.get('CHECKOUT_REDIS_REST_URL'),token=Deno.env.get('CHECKOUT_REDIS_REST_TOKEN');
  if(!url||!token||new URL(url).protocol!=='https:')throw Error('REDIS_UNAVAILABLE');
  const r=await fetch(url,{method:'POST',redirect:'manual',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(8000)}).catch(()=>{throw Error('REDIS_UNAVAILABLE');});
  if(!r.ok||r.status>=300)throw Error('REDIS_UNAVAILABLE');const data=await r.json();if(data.error||!Object.hasOwn(data,'result'))throw Error('REDIS_UNAVAILABLE');return data.result;
 };
