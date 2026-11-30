import { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { useAppState } from './AppStateContext';
import { base44 } from '@/api/base44Client';
import { matrixFromRows } from '../../base44/shared/planModules.ts';
import { limitsFromRows } from '../../base44/shared/planLimits.ts';

const DemoContext = createContext(null);

// Las cuentas de prueba ya no viven en el código: se administran en la lista
// TestAccount de la base de datos y aquí cada usuario solo lee su propio registro.

// Límites exactos definidos para cada plan
export const PLAN_LIMITS = {
  demo: {
    CHAT_MESSAGES: 15,
    FLEET: 3,
    BROKERS: 3,
    LOADS: 3,
    DRIVERS: 3,
    PROFILES: 3,
    DOCUMENTS_PER_MONTH: 3,
    EMAIL_MODULE: false,
    name: 'Demo',
  },
  plan_29: {
    CHAT_MESSAGES: 1000,
    FLEET: 5,
    BROKERS: 5,
    LOADS: 5,
    DRIVERS: 5,
    PROFILES: 4, // PO: de 1 a 4 perfiles
    DOCUMENTS_PER_MONTH: 50,
    EMAIL_MODULE: true, // PO 13-nov-2026: el plan de $29 también incluye correo y automatización
    name: 'Plan Carrier',
  },
  plan_99: {
    CHAT_MESSAGES: 2000,
    FLEET: 15,
    BROKERS: 15,
    LOADS: 15,
    DRIVERS: 15,
    PROFILES: 10,
    DOCUMENTS_PER_MONTH: Infinity,
    EMAIL_MODULE: true,
    name: 'Plan Pro (Flota / Dispatcher)',
  },
  admin: {
    CHAT_MESSAGES: Infinity,
    FLEET: Infinity,
    BROKERS: Infinity,
    LOADS: Infinity,
    DRIVERS: Infinity,
    PROFILES: 5, // cuentas exentas (prueba/admin): tope de 5 perfiles; el resto sigue ilimitado
    DOCUMENTS_PER_MONTH: Infinity,
    EMAIL_MODULE: true,
    name: 'Admin',
  },
};

export const DEMO_LIMITS = PLAN_LIMITS.demo;

// Ticket 101: qué módulos ve cada plan sale de la tabla PlanModule (misma regla
// que usa el servidor en shared/planModules.ts). Los cupos siguen arriba.
// Los cupos (camiones, cargas, documentos, mensajes…) salen de la tabla PlanLimit,
// la misma que hace cumplir el servidor (shared/planLimits.ts). null = ilimitado.
export function withPlanModules(matrix, limitRows = []) {
  const db = limitsFromRows(limitRows);
  const out = {};
  for (const [plan, limits] of Object.entries(PLAN_LIMITS)) {
    const cupos = {};
    for (const [k, v] of Object.entries(db[plan] || {})) cupos[k] = v === null ? Infinity : v;
    const m = matrix?.[plan];
    out[plan] = { ...limits, ...cupos, ...(m ? { EMAIL_MODULE: m.email_module === true } : {}) };
  }
  return out;
}

export function DemoProvider({ children }) {
  const { user } = useAuth();
  const { currentUser, organization: appOrg } = useAppState();
  const [trialData, setTrialData] = useState(null);
  const [loadingTrial, setLoadingTrial] = useState(true);
  const [userOrg, setUserOrg] = useState(null);

  // Obtener email priorizando auth user y fallback a currentUser
  const userEmail = (user?.email || currentUser?.email || '').toLowerCase().trim();

  // ¿Esta cuenta está en la lista de cuentas de prueba? Se pregunta al servidor:
  // la lista no está en el código y solo devuelve el registro propio.
  const [isWhitelisted, setIsWhitelisted] = useState(false);
  const [loadingTestAccount, setLoadingTestAccount] = useState(true);

  useEffect(() => {
    let active = true;
    if (!userEmail) {
      setIsWhitelisted(false);
      setLoadingTestAccount(false);
      return;
    }
    setLoadingTestAccount(true);
    base44.entities.TestAccount.filter({ user_email: userEmail })
      .then((rows) => {
        if (!active) return;
        setIsWhitelisted(Array.isArray(rows) && rows.some((r) => r.active !== false));
      })
      .catch(() => {
        if (active) setIsWhitelisted(false);
      })
      .finally(() => {
        if (active) setLoadingTestAccount(false);
      });
    return () => { active = false; };
  }, [userEmail]);

  // Carga complementaria de Organización si appOrg no está disponible aún
  useEffect(() => {
    let isMounted = true;
    if (!userEmail) return;

    base44.entities.OrganizationMember.filter({ user_email: userEmail, active: true })
      .then(async (members) => {
        if (!isMounted || !members?.length) return;
        const orgIds = members.map(m => m.organization_id).filter(Boolean);
        const results = await Promise.all(orgIds.map(id => base44.entities.Organization.filter({ id })));
        const allOrgs = results.map(r => r?.[0]).filter(Boolean);
        const subscribedOrg = allOrgs.find(o => o.subscription_status === 'active' || o.subscription_status === 'trialing');
        if (isMounted && (subscribedOrg || allOrgs[0])) {
          setUserOrg(subscribedOrg || allOrgs[0]);
        }
      })
      .catch(() => {});

    return () => { isMounted = false; };
  }, [userEmail]);

  const activeOrg = appOrg || userOrg;

  // Matriz de módulos por plan (tabla PlanModule). Sin datos: la de por defecto.
  const [planModuleRows, setPlanModuleRows] = useState([]);
  const [planLimitRows, setPlanLimitRows] = useState([]);
  useEffect(() => {
    let active = true;
    if (!userEmail) return;
    base44.entities.PlanModule.list()
      .then((rows) => { if (active) setPlanModuleRows(Array.isArray(rows) ? rows : []); })
      .catch(() => {});
    // Cupos por plan (tabla PlanLimit). Sin filas o si falla: los valores por defecto.
    base44.entities.PlanLimit.list()
      .then((rows) => { if (active) setPlanLimitRows(Array.isArray(rows) ? rows : []); })
      .catch(() => {});
    return () => { active = false; };
  }, [userEmail]);
  const planLimits = useMemo(() => withPlanModules(matrixFromRows(planModuleRows), planLimitRows), [planModuleRows, planLimitRows]);

  // Resolución de Plan Activo
  const planType = useMemo(() => {
    if (isWhitelisted) return 'admin';
    const status = activeOrg?.subscription_status;
    const isSubscribed = status === 'active' || status === 'trialing';

    if (isSubscribed) {
      // El plan sale SOLO de lo que se pagó (plan_type, escrito por el webhook
      // de Stripe). Antes cualquier dispatcher activo recibía plan_99 aunque
      // hubiera pagado el de $29.
      if (activeOrg?.plan_type === 'plan_99') return 'plan_99';
      return 'plan_29';
    }

    return 'demo';
  }, [isWhitelisted, activeOrg?.subscription_status, activeOrg?.plan_type]);

  const isDemoUser = planType === 'demo';
  const isPlan29 = planType === 'plan_29';
  const isPlan99 = planType === 'plan_99';
  const isSubscribed = isPlan29 || isPlan99 || isWhitelisted;
  const currentLimits = planLimits[planType] || planLimits.demo;

  useEffect(() => {
    let isMounted = true;
    if (!userEmail) {
      setLoadingTrial(false);
      return;
    }

    // Esperar a saber si es cuenta de prueba antes de decidir el trial.
    if (loadingTestAccount) return;

    if (isWhitelisted || isSubscribed) {
      setTrialData({ isWhitelisted: true, isExpired: false });
      setLoadingTrial(false);
      return;
    }

    // Consultar el estado del trial en la entidad DemoTrial. Sus reglas de
    // acceso solo devuelven el registro del propio usuario. (Antes se llamaba
    // primero a una función 'checkDemoTrialStatus' que no existe: fallaba en
    // cada carga y siempre caía aquí.)
    const checkTrial = async () => {
      try {
        setLoadingTrial(true);

        let trials = [];
        const cleanEmail = userEmail.toLowerCase().trim();
        try {
          trials = await base44.entities.DemoTrial.filter({ user_email: cleanEmail });
          if (!trials || trials.length === 0) {
            const allTrials = await base44.entities.DemoTrial.list();
            trials = (allTrials || []).filter(item => 
              (item.user_email || '').toLowerCase().trim() === cleanEmail
            );
          }
        } catch (_) {}

        if (!isMounted) return;

        if (trials && trials.length > 0) {
          const t = trials[0];
          const endsAtMs = Date.parse(t.trial_ends_at);
          const isExpired = !isNaN(endsAtMs) && endsAtMs <= Date.now();
          setTrialData({
            hasTrial: true,
            isExpired,
            trialStartedAt: t.trial_started_at,
            trialEndsAt: t.trial_ends_at,
          });
        } else {
          setTrialData({
            hasTrial: false,
            isExpired: true,
          });
        }
      } catch (_) {
        if (!isMounted) return;
        setTrialData({ hasTrial: false, isExpired: true });
      } finally {
        if (isMounted) setLoadingTrial(false);
      }
    };

    checkTrial();
    return () => { isMounted = false; };
  }, [userEmail, isWhitelisted, isSubscribed, loadingTestAccount]);

  const isTrialExpired = isDemoUser && (trialData?.isExpired || !trialData?.hasTrial);

  const value = useMemo(() => ({
    planType,
    isDemoUser,
    isPlan29,
    isPlan99,
    isWhitelisted,
    isSubscribed,
    trialData,
    // Sin esto App.jsx recibía undefined y nunca bloqueaba demos vencidas o sin demo.
    isTrialExpired,
    loadingTrial: loadingTrial || loadingTestAccount,
    limits: currentLimits,
    planLimits,
  }), [
    planType,
    isDemoUser,
    isPlan29,
    isPlan99,
    isWhitelisted,
    isSubscribed,
    trialData,
    isTrialExpired,
    loadingTrial,
    loadingTestAccount,
    currentLimits,
    planLimits,
  ]);

  return (
    <DemoContext.Provider value={value}>
      {children}
    </DemoContext.Provider>
  );
}

export function useDemo() {
  const ctx = useContext(DemoContext);
  if (!ctx) {
    return {
      planType: 'demo',
      isDemoUser: true,
      isPlan29: false,
      isPlan99: false,
      isWhitelisted: false,
      isSubscribed: false,
      trialData: null,
      loadingTrial: false,
      limits: PLAN_LIMITS.demo,
      planLimits: PLAN_LIMITS,
    };
  }
  return ctx;
}

export const usePlan = useDemo;