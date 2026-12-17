import {autoLinkPublicRuntime} from '../../shared/autoLinkPublicRuntime.ts';
import {createClientFromRequest} from 'npm:@base44/sdk@0.8.54';
import {livePlanForUser,liveBillingRedis} from '../../shared/livePlanRuntime.ts';
import {isCheckoutPending} from '../../shared/checkoutPending.ts';
import {alertAdmins,paidCompanyForEmail} from '../../shared/paidLinkAlert.ts';

// Plan B, capa 3: si la cuenta tiene una empresa PAGADA pero no se pudo unir sola,
// se muestra "Estamos activando tu cuenta" (nunca "no tienes una demo activa") y se
// avisa a los administradores. No da acceso: solo informa.
async function pagoSinVincular(client:any,user:any,code:string){
 try{
  const db=client.asServiceRole.entities;
  const email=String(user?.email||'').toLowerCase().trim();if(!email)return null;
  if(!await paidCompanyForEmail(email,{members:q=>db.OrganizationMember.filter(q),orgs:q=>db.Organization.filter(q)}))return null;
  try{await alertAdmins(liveBillingRedis,db,email,code);}catch{/* el aviso no bloquea */}
  console.warn('[getMyPlan]',JSON.stringify({code:'PAID_ACCOUNT_LINK_PENDING',reason:code}));
  return {managed:true,allowed:false,code:'PAID_ACCOUNT_LINK_PENDING',checkoutPending:true};
 }catch{return null;}
}

// Pago en curso (ver shared/checkoutPending.ts): solo agrega checkoutPending=true
// para que la app muestre "Estamos activando tu cuenta…". Nunca cambia allowed ni plan.
async function withCheckoutPending(client:any,user:any,result:any){
 if(result?.allowed===true)return result;
 try{
  const email=String(user?.email||'').toLowerCase();if(!email)return result;
  const rows=await client.asServiceRole.entities.OrganizationMember.filter({user_email:email,active:true});
  const ids=(Array.isArray(rows)?rows:[]).map((m:any)=>m.organization_id);
  return await isCheckoutPending(liveBillingRedis,ids)?{...result,checkoutPending:true}:result;
 }catch{return result;}
}
export default async function getMyPlan(req:Request,_ctx:unknown){
 const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(req.method!=='POST')return reply({code:'METHOD_NOT_ALLOWED'},405);
 if(Deno.env.get('BILLING_LIVE_ENFORCEMENT_ENABLED')!=='true'){
  try{const client=createClientFromRequest(req),user=await client.auth.me();if(user?.id)return reply(await withCheckoutPending(client,user,{managed:false}));}catch{/* sin aviso */}
  return reply({managed:false});
 }
 try{const client=createClientFromRequest(req),user=await client.auth.me();if(!user?.id)return reply({code:'NATIVE_SESSION_REQUIRED'},401);
  let auto:any;
  try{auto=await autoLinkPublicRuntime(client,user);}
  catch(error){auto={linked:false,code:error instanceof Error?error.message.slice(0,80):'LINK_FAILED'};}
  // Diagnóstico: por qué se vinculó o no la cuenta con su empresa pagada (solo códigos, sin datos personales).
  if(auto.linked!==true)console.warn('[getMyPlan]',JSON.stringify({link:auto.code}));
  const plan=await livePlanForUser(client,user,{fresh:auto.linked===true});
  if(plan?.managed===true&&plan?.allowed!==true)console.warn('[getMyPlan]',JSON.stringify({plan:plan.code}));
  // Sin vínculo (la app lo trataría como demo) pero con una empresa pagada → "activando" + aviso.
  if(plan?.managed!==true&&auto.linked!==true&&auto.code!=='LINK_NOT_ENABLED'){
   const pendiente=await pagoSinVincular(client,user,String(auto.code||'UNKNOWN'));
   if(pendiente)return reply(pendiente);
  }
  return reply(await withCheckoutPending(client,user,plan));
 }catch(error){
  console.warn('[getMyPlan]',JSON.stringify({code:'ENTITLEMENT_UNAVAILABLE',reason:error instanceof Error?error.message.slice(0,80):'unknown'}));
  return reply({managed:true,allowed:false,code:'ENTITLEMENT_UNAVAILABLE'},503);
 }
}
