import { useState, useEffect, useRef, useMemo } from 'react';
import { Send, Bot, Plus, Loader2, Zap, History, X, AlertTriangle, Copy, Check, Mail, CheckCircle2, Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAppState, useOrganizationId } from '@/lib/AppStateContext';
import { useLanguage } from '@/lib/LanguageContext';
import { useToast } from '@/components/ui/use-toast';
import PageHeader from '@/components/PageHeader';
import ReactMarkdown from 'react-markdown';
import MarketAdvisorCard from '@/components/MarketAdvisorCard';
import { useProfile } from '@/lib/ProfileContext';
import { useEffectivePlan as useDemo } from '@/lib/LivePlanProvider';
import { useVoiceInput } from '@/lib/useVoiceInput';
import { leer, callar, puedeLeer } from '@/lib/speakText';
import { usePrefs } from '@/pages/settings/sections/PreferenceControls';
import { sendEmailWithAutoAuth, connectGmail, getStoredGoogleAuth, gmailVencido, GMAIL_NOT_CONNECTED } from '@/lib/googleAuthHelper';

const SESSION_KEY = 'trucky_chat_session';


// UI_STRINGS — objeto local ES/EN para las strings de interfaz de este
// componente. Decisión de Preview (engram #9376): NO se extiende
// messageCatalog.ts (backend, base44/functions/marketChat/) al frontend;
// este objeto vive junto al componente que lo consume. Los labels de
// equipo/accesoriales (Reefer, Flatbed, TONU, etc.) NO entran acá — son
// vocabulario de industria fijo en los dos idiomas (ver Design).
const UI_STRINGS = {
  es: {
    quickPrompts: [
      "¿Cuánto cobro Miami a Tampa?",
      "Port Everglades a Naples, ¿cuánto pido?",
      "¿Vale la tarifa de $2.20?",
      "Miami a WPB, ¿cuánto mínimo?",
      "¿Qué es detention y cuánto cobro?",
    ],
    defaultTitle: 'Consulta',
    messagesLabel: (count) => `${count} mensaje${count === 1 ? '' : 's'}`,
    headerTitle: 'Chat de Mercado',
    headerSubtitle: 'Tarifas, rutas y estrategia — respuestas directas',
    historyButton: 'Historial',
    newQueryButton: 'Nueva consulta',
    historyPanelTitle: 'Historial de Consultas',
    noHistory: 'No hay conversaciones guardadas',
    costBannerCustom: (costPerMile, targetRate) => `Personalizado: $${costPerMile}/mi costo · $${targetRate}/mi objetivo`,
    emptyStateTitle: 'TruckyAI — Asesor de Mercado',
    emptyStateSubtitle: 'Respuestas directas. Sin relleno. Solo lo que necesitas saber para decidir.',
    loadingLabel: 'Calculando...',
    errorRetryHint: 'Puedes intentar enviar tu mensaje de nuevo.',
    inputPlaceholder: 'Ej: Tampa a $800 solo ida, ¿conviene?',
    errorNoResponse: 'No se recibió respuesta del asesor. Intenta de nuevo.',
    errorSessionExpired: 'Tu sesión expiró. Vuelve a iniciar sesión para seguir consultando.',
    errorStatus: (status) => `El asesor no pudo responder (error ${status}). Intenta de nuevo en unos segundos.`,
    errorNetwork: 'No se pudo enviar el mensaje. Revisa tu conexión e intenta de nuevo.',
  },
  en: {
    quickPrompts: [
      "How much should I charge Miami to Tampa?",
      "Port Everglades to Naples, what should I ask for?",
      "Is the $2.20 rate worth it?",
      "Miami to WPB, what's the minimum?",
      "What is detention and how much do I charge?",
    ],
    defaultTitle: 'Query',
    messagesLabel: (count) => `${count} message${count === 1 ? '' : 's'}`,
    headerTitle: 'Market Chat',
    headerSubtitle: 'Rates, lanes and strategy — straight answers',
    historyButton: 'History',
    newQueryButton: 'New query',
    historyPanelTitle: 'Query History',
    noHistory: 'No saved conversations',
    costBannerCustom: (costPerMile, targetRate) => `Custom: $${costPerMile}/mi cost · $${targetRate}/mi target`,
    emptyStateTitle: 'TruckyAI — Market Advisor',
    emptyStateSubtitle: 'Straight answers. No filler. Just what you need to decide.',
    loadingLabel: 'Calculating...',
    errorRetryHint: 'You can try sending your message again.',
    inputPlaceholder: 'E.g.: Tampa at $800 one way, worth it?',
    errorNoResponse: 'No response received from the advisor. Try again.',
    errorSessionExpired: 'Your session expired. Log in again to keep asking.',
    errorStatus: (status) => `The advisor couldn't respond (error ${status}). Try again in a few seconds.`,
    errorNetwork: 'Could not send the message. Check your connection and try again.',
  },
};

const CodeBlock = ({ node, orgId, activeProfileId, locale, toast, ...props }) => {
  const { currentUser } = useAppState();
  const [copied, setCopied] = useState(false);
  const [sendModalOpen, setSendModalOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentSuccess, setSentSuccess] = useState(false);
  
  const getText = (children) => {
    if (typeof children === 'string') return children;
    if (Array.isArray(children)) return children.map(getText).join('');
    if (children && children.props && children.props.children) return getText(children.props.children);
    return '';
  };
  
  const textToCopy = getText(props.children);

  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  // Cuenta de Gmail desde la que sale el correo (vacío = sin conectar en esta sesión).
  const [sender, setSender] = useState('');
  // G2: cuenta elegida en la plantilla (línea "From:" del borrador).
  const [cuentaPlantilla, setCuentaPlantilla] = useState('');
  // QA 2-dic: la conexión venció → el botón dice "Reconectar Gmail" en vez de mostrar la cuenta.
  const [vencida, setVencida] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [sendError, setSendError] = useState('');
  const vencidaMsg = locale === 'en'
    ? 'Your Gmail connection expired. Click "Reconnect Gmail" to keep sending from this account.'
    : 'La conexión con Gmail venció. Haz clic en "Reconectar Gmail" para seguir enviando desde esta cuenta.';
  const notConnectedMsg = locale === 'en'
    ? 'Gmail is not connected. Click "Connect Gmail" and choose the account you want to send from.'
    : 'No tienes Gmail conectado. Haz clic en "Conectar Gmail" y elige la cuenta desde la que quieres enviar.';

  const handleConnect = async () => {
    setConnecting(true); setSendError('');
    try {
      const hint = getStoredGoogleAuth(activeProfileId).email || currentUser?.email || '';
      setSender(await connectGmail(activeProfileId, hint));
      setVencida(false);
    } catch {
      setSendError(locale === 'en' ? 'Gmail could not be connected (the Google window was closed or blocked). Try again.' : 'No se pudo conectar Gmail (la ventana de Google se cerró o fue bloqueada). Intenta de nuevo.');
    } finally { setConnecting(false); }
  };

  const handleOpenSend = () => {
    // El asunto viene en la primera línea ("Subject:" o "Asunto:", según el idioma).
    const subjectMatch = textToCopy.match(/^(?:Subject|Asunto):\s*(.*)$/im);
    // Destinatario: la línea "To:" que pone el chat con el correo del broker
    // identificado; si no hay, un correo del texto que NO sea el del propio usuario.
    const toLine = textToCopy.match(/^To:\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\s*$/im);
    const own = String(currentUser?.email || '').toLowerCase();
    const emails = textToCopy.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    const destino = toLine?.[1] || emails.find((e) => e.toLowerCase() !== own);
    const emailMatch = destino ? [destino, destino] : null;
    
    const fromLine = textToCopy.match(/^From:\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\s*$/im);
    let cleanContent = textToCopy.replace(/^From:\s*\S+\s*\n*/im, '').replace(/^To:\s*\S+\s*\n*/im, '');
    if (subjectMatch) {
      cleanContent = cleanContent.replace(/^(?:Subject|Asunto):\s*.*\n*/im, '').trim();
    }
    const stored = getStoredGoogleAuth(activeProfileId);
    // Misma regla que la Bandeja de Correos: la cuenta guardada cuenta como conectada
    // aunque el permiso de Google haya vencido (se renueva solo al enviar).
    setCuentaPlantilla(fromLine ? fromLine[1].toLowerCase() : '');
    setSender(fromLine ? fromLine[1].toLowerCase() : (stored.email || (stored.token ? 'Gmail' : '')));
    setSendError('');
    setVencida(false);
    if (!fromLine) {
      gmailVencido(activeProfileId).then((v) => {
        if (!v) return;
        setVencida(true);
        setSender('');
        setSendError(vencidaMsg);
      });
    }

    // Los correos siempre van en inglés (decisión 13-nov), también el asunto por defecto.
    setSubject(subjectMatch ? subjectMatch[1].trim() : 'Rate Quote - Trucky');
    setTo(emailMatch ? emailMatch[1].trim() : '');
    setContent(cleanContent);
    setSendModalOpen(true);
  };

  const handleConfirmSend = async (e) => {
    e.preventDefault();
    if (!to || !subject || !content) return;
    if (!sender) { setSendError(notConnectedMsg); return; }
    setSending(true); setSendError('');
    try {
      const res = await sendEmailWithAutoAuth({
        to,
        subject,
        content,
        organization_id: orgId,
        profile_id: activeProfileId,
        remitente_nombre: currentUser?.full_name || 'Trucky User',
        categoria: 'brokers',
        // Si el permiso venció, Google lo renueva con la misma cuenta (QA 23-nov).
        autoConnect: true,
        ...(cuentaPlantilla ? { cuenta: cuentaPlantilla } : {}),
      });

      if (res?.data?.error) {
        toast?.({
          title: locale === 'en' ? 'Send error' : 'Error al enviar',
          description: res.data.error,
          variant: 'destructive',
        });
      } else {
        setSentSuccess(true);
        setSendModalOpen(false);
        toast?.({
          title: locale === 'en' ? 'Email sent successfully' : 'Correo enviado con éxito',
          description: locale === 'en' ? `Delivered to ${to}. Visible in your Emails inbox.` : `Despachado a ${to}. Ya puedes verlo en tu sección de Emails.`,
        });
      }
    } catch (err) {
      if (err?.message === GMAIL_NOT_CONNECTED) { setSender(''); setVencida(true); setSendError(vencidaMsg); }
      else toast?.({
        title: locale === 'en' ? 'Failed to send' : 'Fallo en el despacho',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setSending(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-4 rounded-xl bg-t-bg-deep border border-border overflow-hidden shadow-sm">
      <div className="flex items-center justify-between px-4 py-2 bg-t-bg-surface-raised border-b border-border flex-wrap gap-2">
        <span className="text-xs font-semibold text-muted-foreground">Trucky Email Draft</span>
        <div className="flex items-center gap-2">
          {sentSuccess ? (
            <span className="text-xs text-t-success font-bold flex items-center gap-1 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {locale === 'en' ? 'Sent via Gmail' : 'Enviado por Gmail'}
            </span>
          ) : (
            <button
              type="button"
              onClick={handleOpenSend}
              className="h-9 px-4 rounded-full bg-t-action-primary hover:bg-t-action-primary-hover text-white text-sm font-medium flex items-center gap-2 transition-colors"
            >
              <Mail className="w-4 h-4" />
              <span>{locale === 'en' ? 'Send via Gmail' : 'Enviar por Gmail'}</span>
            </button>
          )}

          <button 
            type="button"
            onClick={handleCopy}
            className="h-9 px-4 rounded-full bg-t-action-secondary hover:bg-t-action-secondary-hover text-t-text-primary text-sm font-medium flex items-center gap-2 transition-colors"
          >
            {copied ? <Check className="w-4 h-4 text-t-success" /> : <Copy className="w-4 h-4" />}
            {copied ? (locale === 'en' ? 'Copied!' : 'Copiado!') : (locale === 'en' ? 'Copy' : 'Copiar')}
          </button>
        </div>
      </div>
      <div className="p-4 overflow-x-auto">
        <pre className="text-[13px] text-t-text-secondary font-mono leading-relaxed m-0 whitespace-pre-wrap break-words" {...props} />
      </div>

      {sendModalOpen && (
        <div className="fixed inset-0 bg-[var(--t-overlay)] z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/30">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-t-text-accent" />
                <h3 className="text-sm font-bold text-foreground">
                  {locale === 'en' ? 'Confirm Email Dispatch (Gmail)' : 'Confirmar Envío de Correo (Gmail)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSendModalOpen(false)}
                className="p-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmSend} className="p-5 space-y-3.5 flex-1 overflow-y-auto">
              {/* Desde qué cuenta sale el correo (opción 3, QA 13-nov) */}
              <div className={`rounded-xl border px-3 py-2 text-xs ${sender ? 'border-border bg-muted/30 text-foreground' : 'border-amber-500/40 bg-amber-500/10 text-t-warning'}`}>
                {sender ? (
                  <>
                    <span className="text-muted-foreground">{locale === 'en' ? 'Sending from: ' : 'Se enviará desde: '}</span><b>{sender}</b>
                    {currentUser?.email && sender.includes('@') && sender.toLowerCase() !== String(currentUser.email).toLowerCase() && (
                      <span className="block text-t-warning mt-1">{locale === 'en' ? 'This is not the account you use for Trucky.' : 'No es la cuenta con la que entraste a Trucky.'}</span>
                    )}
                  </>
                ) : notConnectedMsg}
              </div>
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                  {locale === 'en' ? 'Recipient (Broker / Customer)' : 'Destinatario (Broker / Cliente)'}
                </label>
                <input
                  type="email"
                  required
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  placeholder={locale === 'en' ? 'Broker email (required)' : 'Correo del broker (obligatorio)'}
                  className="w-full mt-1 bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                  {locale === 'en' ? 'Subject' : 'Asunto'}
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full mt-1 bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                  {locale === 'en' ? 'Message content' : 'Contenido del mensaje'}
                </label>
                <textarea
                  required
                  rows={8}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full mt-1 bg-background border border-border rounded-xl p-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono leading-relaxed resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setSendModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-muted/80 text-foreground transition-colors"
                >
                  {locale === 'en' ? 'Cancel' : 'Cancelar'}
                </button>
                {!sender && (
                  <button
                    type="button"
                    onClick={handleConnect}
                    disabled={connecting}
                    className="flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold bg-primary hover:bg-t-action-primary-hover text-primary-foreground transition-all disabled:opacity-50"
                  >
                    {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                    <span>{vencida ? (locale === 'en' ? 'Reconnect Gmail' : 'Reconectar Gmail') : (locale === 'en' ? 'Connect Gmail' : 'Conectar Gmail')}</span>
                  </button>
                )}
                {sender && <button
                  type="submit"
                  disabled={sending}
                  className="flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold bg-primary hover:bg-t-action-primary-hover text-primary-foreground transition-all disabled:opacity-50"
                >
                  {sending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{locale === 'en' ? 'Sending...' : 'Enviando...'}</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>{locale === 'en' ? 'Send via Gmail' : 'Enviar por Gmail'}</span>
                    </>
                  )}
                </button>}
              </div>
              {sendError && <p className="text-xs text-t-danger">{sendError}</p>}
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// E6: el semáforo se dibuja siempre que haya un cálculo, también con un solo lugar
// (antes exigía origen Y destino y, sin destino, salía el texto plano).
const lugarValido = (v) => typeof v === 'string' && v.trim() !== '' && !v.toLowerCase().includes('unknown');
function muestraSemaforo(msg) {
  const sd = msg?.structuredData;
  if (!sd || sd.intent !== 'rate_check' || !sd.calculo) return false;
  if (String(msg.content || '').startsWith('```')) return false;
  return lugarValido(sd.origen) || lugarValido(sd.destino) || lugarValido(sd.calculo?.ciudad);
}

export default function MarketChat() {
  const { userProfile, currentUser } = useAppState();
  const orgId = useOrganizationId();
  const { toast } = useToast();
  const { locale, setLocale } = useLanguage();
  const { activeProfileId } = useProfile();
  const { isDemoUser, limits } = useDemo();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const voz = useVoiceInput({ locale, onText: setInput });
  // PM-02: modo conducción (misma preferencia que Configuración → Accesibilidad).
  const [prefs, updatePrefs] = usePrefs();
  const conduccion = Boolean(prefs.accesibilidad?.modo_conduccion);
  const conduccionRef = useRef(conduccion);
  conduccionRef.current = conduccion;
  useEffect(() => { if (!conduccion) callar(); }, [conduccion]);
  useEffect(() => () => callar(), []);
  const toggleConduccion = () => {
    const activar = !conduccion;
    updatePrefs('accesibilidad', { modo_conduccion: activar });
    // Ajuste 3-dic: al activarlo se oye una confirmación (y el navegador habilita la voz con este clic).
    if (activar) leer(locale === 'en' ? 'Driving mode on. I will read the answers out loud.' : 'Modo conducción activado. Te leeré las respuestas en voz alta.', locale);
  };
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [costConfig, setCostConfig] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [sessionDbId, setSessionDbId] = useState(null); // DB record id for upsert
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState([]);
  const [translatingHistory, setTranslatingHistory] = useState(false);
  const prevLocaleRef = useRef(locale);
  // Al abrir una conversación (Historial o al entrar) se traduce al idioma activo.
  // Antes solo se traducía al cambiar el idioma: otra conversación del Historial
  // se abría en el idioma en que se guardó.
  const pendingTranslateRef = useRef(false);
  const sessionDbIdRef = useRef(sessionDbId);
  const sessionIdRef = useRef(sessionId);
  const isSavingRef = useRef(false);
  const pendingSaveRef = useRef(null);
  const translationSeqRef = useRef(0);

  useEffect(() => {
    sessionDbIdRef.current = sessionDbId;
  }, [sessionDbId]);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  // locale del toggle ES/EN. Fuente inicial: UserProfile.idioma_chat (carga
  // ya hecha por AppStateContext, sin fetch adicional). Default 'es' si el
  // perfil no trae el campo (usuarios previos a este cambio).
  const t = UI_STRINGS[locale];
  const bottomRef = useRef(null);
  const inputRef = useRef(null);

  // Soporte para consultas transferidas directamente desde el módulo de Emails
  useEffect(() => {
    const prefill = localStorage.getItem('prefill_chat_prompt');
    if (prefill) {
      setInput(prefill);
      localStorage.removeItem('prefill_chat_prompt');
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, []);

  // Escritura optimista: el toggle cambia de inmediato en UI (setLocale ya
  // corrió sincrónicamente en el handler); esta función solo persiste la
  // preferencia en UserProfile en paralelo, sin bloquear. Sigue el mismo
  // patrón filter→update/create de Onboarding.jsx L82-88. Una falla acá no
  // revierte el toggle — solo no persiste para la próxima sesión.

  useEffect(() => {
    const init = async () => {
      const user = await base44.auth.me();
      if (!user?.email) return;

      // Sincronizar identificadores de sesión sin vaciar mensajes prematuramente
      setSessionId(null);
      setSessionDbId(null);

      // Load cost config del perfil activo
      const configs = await base44.entities.CostConfig.filter({ usuario: user.email });
      const profileConfig = configs.find(c => (c.profile_id || '1') === activeProfileId);
      if (profileConfig) {
        setCostConfig(profileConfig);
      } else {
        setCostConfig(null);
      }

      // localStorage guarda qué sessionDbId pertenece a cada perfil
      const lsKey = `chat_session_profile_${user.email}_${activeProfileId}`;
      const savedDbId = localStorage.getItem(lsKey);

      // Cargar primero de caché local para evitar parpadeos al navegar entre módulos
      const localCacheKey = `${lsKey}_messages`;
      const cachedMsgs = localStorage.getItem(localCacheKey);
      let loadedFromCache = false;
      if (cachedMsgs) {
        try {
          const parsed = JSON.parse(cachedMsgs);
          if (Array.isArray(parsed) && parsed.length > 0) {
            pendingTranslateRef.current = true;
            setMessages(parsed);
            loadedFromCache = true;
          }
        } catch (e) { /* ignora */ }
      }

      // Buscar en Base44 Cloud la sesión del perfil actual
      try {
        let session = null;
        if (savedDbId) {
          try {
            session = await base44.entities.ChatHistory.get(savedDbId);
          } catch (_) {
            session = null;
          }
        }

        if (!session) {
          const allSessions = await base44.entities.ChatHistory.filter({ usuario: user.email }, '-updated_date', 30);
          session = allSessions.find(s => s.profile_id === activeProfileId);
        }

        if (session) {
          localStorage.setItem(lsKey, session.id);
          setSessionId(session.session_id);
          setSessionDbId(session.id);
          sessionDbIdRef.current = session.id;
          sessionIdRef.current = session.session_id;

          let msgs = session.messages || [];
          if (cachedMsgs) {
            try {
              const parsedCached = JSON.parse(cachedMsgs);
              if (Array.isArray(parsedCached) && parsedCached.length >= msgs.length) {
                msgs = parsedCached;
              }
            } catch (_) {}
          }
          pendingTranslateRef.current = true;
          setMessages(msgs);
          return;
        } else if (!loadedFromCache) {
          // Perfil nuevo sin historial: iniciar sesión limpia sin pisar otros perfiles
          setMessages([]);
          setSessionDbId(null);
          sessionDbIdRef.current = null;
        }
      } catch (err) {
        console.error('[MarketChat] Error sincronizando sesión con backend:', err);
      }

      const newId = `session_${user.email}_${activeProfileId}_${Date.now()}`;
      setSessionId(newId);
      sessionIdRef.current = newId;
    };
    if (activeProfileId) init();
    // QA 26-nov: antes este efecto también dependía de "showHistory". Al elegir una
    // consulta del historial, el panel se cerraba, se volvía a cargar la sesión
    // anterior del perfil y la consulta elegida se reemplazaba ("Traduciendo
    // historial…" y luego volvía la conversación de antes).
  }, [activeProfileId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Si el panel de historial está abierto y cambia el perfil, refrescar sus consultas.
  useEffect(() => {
    if (activeProfileId && showHistory) openHistory();
  }, [activeProfileId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const queueSaveSession = (updatedMessages, targetSessionId) => {
    const activeSid = targetSessionId || sessionIdRef.current;
    if (!activeSid) return;

    // 1. Fase 2: Sanitizar structuredData conservando estrictamente los datos clave
    // (intent, origen, destino, calculo) y eliminando tablas masivas como stateMarketData
    const cleanMessages = updatedMessages.map(m => {
      if (m.structuredData) {
        const { intent, origen, destino, calculo } = m.structuredData;
        return {
          ...m,
          structuredData: {
            ...(intent && { intent }),
            ...(origen && { origen }),
            ...(destino && { destino }),
            ...(calculo && { calculo }),
          }
        };
      }
      return m;
    });

    // 2. Persistencia síncrona inmediata en caché local (0ms, no bloquea ni falla por red)
    try {
      const email = currentUser?.email || userProfile?.usuario || userProfile?.email;
      if (email && activeProfileId) {
        const lsKey = `chat_session_profile_${email}_${activeProfileId}`;
        localStorage.setItem(`${lsKey}_messages`, JSON.stringify(cleanMessages));
      }
    } catch (_e) { /* ignora */ }

    // 3. Fase 2: Limitar a máximo 60 mensajes en BD para evitar crecimiento desmedido del documento
    const cappedForDb = cleanMessages.length > 60 ? cleanMessages.slice(-60) : cleanMessages;

    // 4. Encolar guardado para MongoDB en background (una sola escritura en vuelo a la vez)
    pendingSaveRef.current = {
      messages: cappedForDb,
      sessionId: activeSid,
    };

    if (isSavingRef.current) return;

    const processQueue = async () => {
      isSavingRef.current = true;
      try {
        while (pendingSaveRef.current) {
          const item = pendingSaveRef.current;
          pendingSaveRef.current = null;

          const user = await base44.auth.me();
          if (!user?.email) break;

          const firstUserMsg = item.messages.find(m => m.role === 'user');
          const titulo = firstUserMsg
            ? (firstUserMsg.content.length > 50 ? firstUserMsg.content.slice(0, 50) + '...' : firstUserMsg.content)
            : t.defaultTitle;

          const lsKey = `chat_session_profile_${user.email}_${activeProfileId}`;

          console.time('[PERF ChatHistory save]');
          if (sessionDbIdRef.current) {
            await base44.entities.ChatHistory.update(sessionDbIdRef.current, {
              messages: item.messages,
              titulo,
              profile_id: activeProfileId,
            });
          } else {
            const created = await base44.entities.ChatHistory.create({
              session_id: item.sessionId,
              usuario: user.email,
              profile_id: activeProfileId,
              messages: item.messages,
              titulo,
            });
            sessionDbIdRef.current = created.id;
            setSessionDbId(created.id);
            localStorage.setItem(lsKey, created.id);
          }
          console.timeEnd('[PERF ChatHistory save]');
        }
      } catch (dbErr) {
        // La falla en MongoDB ya no bloquea la interfaz ni contamina errores de traducción
        console.warn('[ChatPersistence] No se pudo sincronizar en MongoDB (guardado en caché local):', dbErr?.message || dbErr);
      } finally {
        isSavingRef.current = false;
        if (pendingSaveRef.current) {
          processQueue();
        }
      }
    };

    processQueue();
  };

  // Los borradores de correo vienen en un bloque ``` que se dibuja como tarjeta
  // (botones "Enviar por Gmail" / "Copiar"). Decisión de producto: los correos a
  // brokers van SIEMPRE en inglés, así que el bloque NO se traduce ni se toca;
  // solo se traduce el texto que lo rodea. Antes Google Translate borraba los ```
  // y el borrador quedaba como texto plano y traducido.
  const FENCE_RE = /```[\s\S]*?```/g;
  const hasFence = (t) => typeof t === 'string' && /```[\s\S]*?```/.test(t);
  const splitFenced = (text) => {
    const parts = [];
    let last = 0;
    for (const m of String(text || '').matchAll(FENCE_RE)) {
      if (m.index > last) parts.push({ code: false, value: text.slice(last, m.index) });
      parts.push({ code: true, value: m[0] });
      last = m.index + m[0].length;
    }
    if (last < String(text || '').length) parts.push({ code: false, value: text.slice(last) });
    return parts;
  };
  // Fuente para traducir: la versión que conserva el bloque del correo (si alguna lo tiene).
  const sourceFor = (m) => {
    const versions = [m.content, ...Object.values(m.translations || {})];
    return versions.find(hasFence) || m.content;
  };
  // Idioma aproximado de un mensaje (sin contar el bloque del correo), para no
  // mandar a traducir lo que ya está en el idioma activo.
  const detectLang = (text) => {
    const t = ` ${String(text || '').replace(FENCE_RE, ' ').toLowerCase()} `;
    const es = (t.match(/[áéíóúñ¿¡]| (el|la|los|las|de|que|para|con|una|por|tarifa|millas|carga) /g) || []).length;
    const en = (t.match(/ (the|and|is|are|to|of|for|with|rate|miles|load|you|your) /g) || []).length;
    if (es >= 2 && es > en * 1.5) return 'es';
    if (en >= 2 && en > es * 1.5) return 'en';
    return null;
  };

  // Una traducción en caché sirve solo si no perdió el bloque del correo.
  const cachedOk = (m, lang) => {
    const cached = m.translations && m.translations[lang];
    if (!cached) return false;
    return !hasFence(sourceFor(m)) || hasFence(cached);
  };

  const translateHistory = async (targetLang) => {
    if (translatingHistory || messages.length === 0) return;
    const currentSeq = ++translationSeqRef.current;

    // Fase 4: Limitar a los últimos 20 mensajes (ventana visible) y omitir mensajes ya cacheados
    const WINDOW_SIZE = 20;
    const startIndex = Math.max(0, messages.length - WINDOW_SIZE);
    const windowMessages = messages.slice(startIndex);

    // Por mensaje: sus partes (texto / bloque de correo) y qué partes se traducen
    const jobs = [];          // { realIdx, source, parts }
    const textsToSend = [];   // segmentos de texto a traducir
    const segmentMap = [];    // { jobIdx, partIdx }

    windowMessages.forEach((m, idx) => {
      const realIdx = startIndex + idx;
      if (cachedOk(m, targetLang)) return;
      const source = sourceFor(m);
      if (!source || !source.trim()) return;
      // Ya está en el idioma activo: no se traduce
      if (detectLang(source) === targetLang && m.content === source) return;
      const parts = splitFenced(source);
      const jobIdx = jobs.length;
      jobs.push({ realIdx, source, parts });
      parts.forEach((part, partIdx) => {
        if (!part.code && part.value.trim()) {
          segmentMap.push({ jobIdx, partIdx });
          textsToSend.push({ role: m.role, content: part.value });
        }
      });
    });

    const applyCached = (list) => list.map(m => (
      cachedOk(m, targetLang) ? { ...m, content: m.translations[targetLang] } : m
    ));

    // Caso A: todo en caché (o solo hay bloques de correo, que no se traducen)
    if (jobs.length === 0 || textsToSend.length === 0) {
      setMessages(prev => {
        const updated = [...prev];
        jobs.forEach(job => {
          const msg = updated[job.realIdx];
          if (!msg) return;
          const tr = { ...(msg.translations || {}) };
          if (!tr[prevLocaleRef.current || 'es']) tr[prevLocaleRef.current || 'es'] = job.source;
          tr[targetLang] = job.source; // solo correo: queda igual (en inglés)
          updated[job.realIdx] = { ...msg, content: job.source, translations: tr };
        });
        return applyCached(updated);
      });
      return;
    }

    // Caso B: solo se envían a traducir los segmentos de texto (nunca el correo)
    setTranslatingHistory(true);

    try {
      console.time('[PERF translateChat invoke]');
      const res = await base44.functions.invoke('translateChat', {
        messages: textsToSend,
        targetLang: targetLang
      });
      console.timeEnd('[PERF translateChat invoke]');

      // Si inició otra traducción posterior mientras esta corría, descartar resultado obsoleto
      if (translationSeqRef.current !== currentSeq) {
        return;
      }

      if (res.data?.messages) {
        const returnedTranslated = res.data.messages;
        // Rearmar cada mensaje: texto traducido + bloque de correo intacto
        const rebuilt = jobs.map(job => job.parts.map(p => p.value));
        segmentMap.forEach(({ jobIdx, partIdx }, i) => {
          const tr = returnedTranslated[i]?.content;
          if (typeof tr === 'string') {
            // conservar los saltos de línea de los extremos para no pegar el texto al bloque
            const original = jobs[jobIdx].parts[partIdx].value;
            const lead = original.match(/^\s*/)[0];
            const trail = original.match(/\s*$/)[0];
            rebuilt[jobIdx][partIdx] = lead + tr.trim() + trail;
          }
        });

        setMessages(prev => {
          const updated = [...prev];
          jobs.forEach((job, jobIdx) => {
            const msg = updated[job.realIdx];
            if (!msg) return;
            const transText = rebuilt[jobIdx].join('');
            const prevTranslations = { ...(msg.translations || {}) };
            if (!prevTranslations[prevLocaleRef.current || 'es']) {
              prevTranslations[prevLocaleRef.current || 'es'] = job.source;
            }
            prevTranslations[targetLang] = transText;
            updated[job.realIdx] = { ...msg, content: transText, translations: prevTranslations };
          });

          // Aplicar la versión traducida también en los que ya estaban en caché
          const fullyUpdated = applyCached(updated);

          // Persistir en caché local
          try {
            const email = currentUser?.email || userProfile?.usuario || userProfile?.email;
            if (email && activeProfileId) {
              const lsKey = `chat_session_profile_${email}_${activeProfileId}_messages_${targetLang}`;
              localStorage.setItem(lsKey, JSON.stringify(fullyUpdated));
            }
          } catch (_e) { /* ignora */ }

          return fullyUpdated;
        });
      } else if (res.data?.error) {
        setError(`Error de traducción: ${res.data.error}`);
      }
    } catch (err) {
      console.error('Error translating history:', err?.response?.data || err.message);
      const backendError = err?.response?.data?.error;
      setError(`Fallo al contactar traducción: ${backendError || err.message || 'Error desconocido'}`);
    } finally {
      if (translationSeqRef.current === currentSeq) {
        setTranslatingHistory(false);
      }
    }
  };

  useEffect(() => {
    if (locale !== prevLocaleRef.current) {
      prevLocaleRef.current = locale;
      if (messages.length > 0) {
        translateHistory(locale);
      }
    }
  }, [locale]);

  // Conversación recién abierta → llevarla al idioma activo (usa la caché de
  // traducciones, así que solo se traduce lo que falte; los correos no se tocan).
  useEffect(() => {
    if (pendingTranslateRef.current && messages.length > 0 && !translatingHistory) {
      pendingTranslateRef.current = false;
      translateHistory(locale);
    }
  }, [messages, translatingHistory]);

  // Límite de mensajes por perfil según el plan activo
  const userMessagesCount = useMemo(() => {
    const email = currentUser?.email || userProfile?.usuario || userProfile?.email;
    const profileKey = email && activeProfileId ? `chat_msgs_count_${email}_${activeProfileId}` : null;
    const stored = profileKey ? parseInt(localStorage.getItem(profileKey) || '0', 10) : 0;
    const sessionCount = messages.filter(m => m.role === 'user').length;
    return Math.max(stored, sessionCount);
  }, [messages, currentUser?.email, userProfile, activeProfileId]);

  const maxMessages = limits?.CHAT_MESSAGES ?? 15;
  const isChatLimitReached = maxMessages !== Infinity && userMessagesCount >= maxMessages;

  const sendMessage = async (text) => {
    voz.cancel(); // PM-01: corta el dictado; lo que llegue tarde no vuelve a la caja
    callar();
    if (isChatLimitReached) {
      toast?.({
        title: locale === 'en' ? 'Message Limit Reached' : 'Límite de mensajes alcanzado',
        description: locale === 'en'
          ? `You have reached the maximum of ${maxMessages} messages for this profile on your plan.`
          : `Has alcanzado el límite de ${maxMessages} mensajes para este perfil en tu plan actual.`,
        variant: 'destructive',
      });
      return;
    }

    const userMessage = text || input.trim();
    if (!userMessage || loading || translatingHistory) return;

    // Incrementar y persistir contador del perfil
    const email = currentUser?.email || userProfile?.usuario || userProfile?.email;
    if (email && activeProfileId) {
      const profileKey = `chat_msgs_count_${email}_${activeProfileId}`;
      localStorage.setItem(profileKey, String(userMessagesCount + 1));
    }

    const newMessages = [
      ...messages,
      { 
        role: 'user', 
        content: userMessage, 
        timestamp: new Date().toISOString(),
        translations: { [locale]: userMessage }
      }
    ];
    setMessages(newMessages);
    setInput('');
    setLoading(true);
    setError(null);

    // Persistir de inmediato el mensaje del usuario en background
    queueSaveSession(newMessages);

    const isEmailDraftRequest = (text) => {
      const t = (text || '').toLowerCase();
      return (
        t.includes('correo') ||
        t.includes('email') ||
        t.includes('plantilla') ||
        t.includes('formato') ||
        t.includes('draft')
      ) && (
        t.includes('hazme') ||
        t.includes('haz') ||
        t.includes('redacta') ||
        t.includes('escribe') ||
        t.includes('dame') ||
        t.includes('generar') ||
        t.includes('crea') ||
        t.includes('pedir') ||
        t.includes('informacion') ||
        t.includes('información') ||
        t.includes('cotizar') ||
        t.includes('negociar') ||
        t.includes('rechazar') ||
        t.includes('aceptar') ||
        t.includes('plantilla') ||
        t.includes('formato')
      );
    };

    const isCarrier = userProfile?.rol === 'carrier';

    if (isCarrier && isEmailDraftRequest(userMessage)) {
      const noCarrierReply = 'No puedo entregar plantillas de correo para carriers.';

      const assistantMsg = {
        role: 'assistant',
        content: noCarrierReply,
        timestamp: new Date().toISOString(),
        translations: { [locale]: noCarrierReply }
      };
      const updatedMessages = [...newMessages, assistantMsg];
      setMessages(updatedMessages);
      setLoading(false);
      queueSaveSession(updatedMessages);
      return;
    }

    try {
      const apiMessages = newMessages.map(m => {
        let cleanStructured = undefined;
        if (m.structuredData) {
          cleanStructured = { ...m.structuredData };
          delete cleanStructured.stateMarketData;
        }
        return { role: m.role, content: m.content, ...(cleanStructured && { structuredData: cleanStructured }) };
      });

      console.time('[PERF marketChat invoke]');
      const res = await base44.functions.invoke('marketChat', {
        request_id: crypto.randomUUID(),
        messages: apiMessages,
        costConfig,
        locale,
        activeProfileId,
      });
      console.timeEnd('[PERF marketChat invoke]');

      if (res.data?._perf) {
        console.log('[PERF marketChat backend breakdown]', res.data._perf);
      }

      if (res.data?.error) {
        console.log('[DEBUG marketChat] error en respuesta:', res.data.error);
        setError(res.data.error);
      } else if (res.data?.content) {
        // Ajuste 3-dic: si el mensaje pedía varias cosas, cada respuesta sale como un
        // mensaje aparte (cada una con su semáforo si lo tiene).
        const partes = Array.isArray(res.data.partes) && res.data.partes.length > 1
          ? res.data.partes
          : [{ content: res.data.content, structuredData: res.data.structuredData }];
        const assistantMsgs = partes.filter((p) => p && p.content).map((p) => {
          let cleanContent = p.content;
          // Solo para carriers: si llega un borrador de correo tipo plantilla, interceptar con la regla de negocio
          if (isCarrier && (cleanContent.includes('```text') || cleanContent.toLowerCase().includes('thank you for reaching out') || cleanContent.toLowerCase().includes('before we send our rate'))) {
            cleanContent = 'No puedo entregar plantillas de correo para carriers.';
          }
          return {
            role: 'assistant',
            content: cleanContent,
            timestamp: new Date().toISOString(),
            translations: { [locale]: cleanContent },
            ...(p.structuredData && { structuredData: p.structuredData }),
          };
        });
        if (conduccionRef.current) leer(assistantMsgs.map((m) => m.content).join('\n\n'), locale);
        const updatedMessages = [...newMessages, ...assistantMsgs];
        setMessages(updatedMessages);

        // ¡CRUCIAL (Fase 1.1)!: Liberar spinner de UI de inmediato
        setLoading(false);

        // Guardar sesión en background (cola única que no traba la interfaz)
        queueSaveSession(updatedMessages);
        return;
      } else {
        console.log('[DEBUG marketChat] sin content ni error. res.data:', res?.data);
        setError(t.errorNoResponse);
      }
    } catch (err) {
      console.error('MarketChat: error al enviar mensaje', err);
      const status = err?.response?.status ?? err?.status;
      const serverMsg = err?.response?.data?.message || err?.response?.data?.error || (typeof err?.response?.data === 'string' ? err.response.data : '') || err?.message || '';
      console.error('MarketChat: error al enviar mensaje:', err, serverMsg);
      if (status === 401) {
        setError(t.errorSessionExpired);
      } else if ((status === 403 || err?.response?.data?.code === 'DEMO_CHAT_LIMIT') && serverMsg) {
        // Plan o demo: se muestra el motivo real (ej. "Tu periodo de prueba terminó" o el tope de mensajes de la demo).
        setError(serverMsg);
      } else if (status) {
        setError(serverMsg ? `${t.errorStatus(status)} — ${serverMsg}` : t.errorStatus(status));
      } else {
        setError(t.errorNetwork);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const startNew = async () => {
    callar();
    pendingSaveRef.current = null;
    const user = await base44.auth.me();
    const lsKey = `chat_session_profile_${user.email}_${activeProfileId}`;
    localStorage.removeItem(lsKey);
    localStorage.removeItem(`${lsKey}_messages`);
    const newId = `session_${user.email}_${Date.now()}`;
    setSessionId(newId);
    sessionIdRef.current = newId;
    setSessionDbId(null);
    sessionDbIdRef.current = null;
    setMessages([]);
    setInput('');
    setShowHistory(false);
    inputRef.current?.focus();
  };

  const loadHistoryItem = (item) => {
    pendingSaveRef.current = null;
    setSessionId(item.session_id);
    sessionIdRef.current = item.session_id;
    setSessionDbId(item.id);
    sessionDbIdRef.current = item.id;
    pendingTranslateRef.current = true;
    setMessages(item.messages || []);
    setShowHistory(false);
    // La consulta elegida pasa a ser la actual del perfil (también al volver al chat).
    try {
      const email = currentUser?.email || userProfile?.usuario || userProfile?.email;
      if (email && activeProfileId) {
        const lsKey = `chat_session_profile_${email}_${activeProfileId}`;
        localStorage.setItem(lsKey, item.id);
        localStorage.setItem(`${lsKey}_messages`, JSON.stringify(item.messages || []));
      }
    } catch (_e) { /* sin almacenamiento */ }
  };

  const openHistory = async () => {
    const user = await base44.auth.me();
    // Fase 2: Limitar a 20 registros más recientes en vez de 50
    const allSessions = await base44.entities.ChatHistory.filter({ usuario: user.email }, '-updated_date', 20);
    // Filtrar estrictamente por el perfil activo (resuelve C4 del reporte QA)
    const profileSessions = allSessions.filter(s => s.profile_id === activeProfileId);
    setHistory(profileSessions.slice(0, 15));
    setShowHistory(true);
  };

  return (
    <div className="flex flex-col h-full relative">
      {/* History Panel */}
      {showHistory && (
        <div className="absolute inset-0 z-20 bg-background flex flex-col">
          <div className="flex items-center justify-between px-4 py-4 border-b border-border">
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <History className="w-4 h-4 text-t-text-accent" />
              {t.historyPanelTitle}
            </h2>
            <button onClick={() => setShowHistory(false)} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            {history.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">{t.noHistory}</p>
            ) : (
              history.map(item => (
                <button
                  key={item.id}
                  onClick={() => loadHistoryItem(item)}
                  className="w-full text-left p-3 rounded-xl border border-border hover:border-primary/40 hover:bg-primary/5 transition-all"
                >
                  <div className="text-sm font-medium text-foreground truncate">{item.titulo || t.defaultTitle}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {t.messagesLabel(item.messages?.length || 0)} · {new Date(item.updated_date).toLocaleDateString(locale === 'en' ? 'en-US' : 'es-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Header */}
      <div className="px-4 lg:px-8 pt-5 lg:pt-6 pb-4 flex-shrink-0">
      <PageHeader icon={Zap} title={t.headerTitle} subtitle={t.headerSubtitle}>
          {puedeLeer() && (
            <button
              type="button"
              onClick={toggleConduccion}
              aria-pressed={conduccion}
              title={conduccion ? (locale === 'en' ? 'Driving mode on: answers are read aloud' : 'Modo conducción activo: las respuestas se leen en voz alta') : (locale === 'en' ? 'Driving mode: read answers aloud' : 'Modo conducción: leer las respuestas en voz alta')}
              className={`flex items-center gap-2 h-10 lg:h-11 px-4 rounded-full text-sm font-medium transition-colors ${conduccion ? 'bg-t-action-primary text-t-text-on-accent' : 'bg-t-action-secondary hover:bg-t-action-secondary-hover text-t-text-primary'}`}
            >
              {conduccion ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span className="hidden md:inline">{locale === 'en' ? 'Driving' : 'Conducción'}</span>
            </button>
          )}
          <button
            onClick={openHistory}
            className="flex items-center gap-2 h-10 lg:h-11 px-4 lg:px-6 rounded-full bg-t-action-secondary hover:bg-t-action-secondary-hover text-sm font-medium text-t-text-primary transition-colors"
          >
            <History className="w-4 h-4" />
            <span className="hidden sm:inline">{t.historyButton}</span>
          </button>
          <button
            onClick={startNew}
            className="flex items-center gap-2 h-10 lg:h-11 px-4 lg:px-6 rounded-full bg-t-action-primary hover:bg-t-action-primary-hover text-sm font-medium text-t-text-on-accent transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">{t.newQueryButton}</span>
          </button>
      </PageHeader>
      </div>

      {/* Cost config banner — oculto salvo que costo_por_milla sea un número
          válido y presente. Nunca debe renderizar "$undefined/mi": un
          registro sin configurar (null) o con valores no finitos no cuenta
          como "personalizado". */}
      {costConfig && Number.isFinite(costConfig.costo_por_milla) && (
        <div className="mx-4 lg:mx-8 mb-3 flex-shrink-0 self-start inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-t-bg-surface-raised text-xs text-t-text-accent">
          <Zap className="w-3.5 h-3.5 flex-shrink-0" />
          {t.costBannerCustom(costConfig.costo_por_milla.toFixed(2), costConfig.tarifa_objetivo)}
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto mx-4 lg:mx-8 rounded-3xl bg-t-bg-surface border border-border p-4 md:p-6 space-y-5">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center py-8">
            <div className="w-16 h-16 rounded-2xl bg-t-bg-input border border-t-border-focus flex items-center justify-center mb-4">
              <Bot className="w-8 h-8 text-t-text-accent" />
            </div>
            <h2 className="text-xl font-semibold text-t-text-primary mb-1">{t.emptyStateTitle}</h2>
            <p className="text-sm text-t-text-secondary mb-6 max-w-md">{t.emptyStateSubtitle}</p>
            <div className="grid gap-2.5 w-full max-w-[520px]">
              {t.quickPrompts.map((prompt, i) => (
                <button
                  key={i}
                  disabled={loading || translatingHistory}
                  onClick={() => sendMessage(prompt)}
                  className="text-left min-h-12 px-6 py-3 rounded-full border border-transparent bg-t-bg-input hover:bg-t-bg-surface-raised hover:border-t-border-focus text-sm text-t-text-secondary hover:text-t-text-primary transition-colors disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : ''}`}>
            {/* Figma · Chat Bubble: usuario = burbuja a la derecha; TruckyAI = ícono del bot + superficie */}
            {msg.role !== 'user' && (
              <div className="w-9 h-9 rounded-[10px] flex-shrink-0 flex items-center justify-center bg-t-bg-input border border-t-border-focus">
                <Bot className="w-5 h-5 text-t-text-accent" />
              </div>
            )}
            <div className={`min-w-0 px-5 py-3 text-sm ${msg.role === 'user'
                ? 'max-w-[85%] md:max-w-[70%] bg-t-action-primary text-white rounded-[20px] rounded-br-[6px]'
                : 'max-w-[90%] bg-t-bg-surface-raised text-t-text-primary rounded-[20px] rounded-tl-[6px]'
              }`}>
              {msg.role === 'assistant' ? (
                <>
                  <div className="text-xs font-medium text-t-text-accent mb-1">TruckyAI</div>
                  {muestraSemaforo(msg) && (
                    <MarketAdvisorCard data={msg.structuredData} costConfig={costConfig} />
                  )}
                  {(!muestraSemaforo(msg) || msg.contenidoAdicional) && (
                    <div className="prose t-prose prose-sm max-w-none [&>p]:mb-2 [&>p:last-child]:mb-0 [&>ul]:mb-2 [&>ol]:mb-2 [&>h1]:text-sm [&>h2]:text-sm [&>h3]:text-sm [&>strong]:text-foreground [&>pre]:whitespace-pre-wrap [&>pre]:break-words">
                      <ReactMarkdown
                        components={{
                          pre: (preProps) => (
                            <CodeBlock
                              {...preProps}
                              orgId={orgId}
                              activeProfileId={activeProfileId}
                              locale={locale}
                              toast={toast}
                            />
                          ),
                          code: ({ node, inline, ...props }) =>
                            inline
                              ? <code className="bg-t-bg-input text-t-text-accent px-1.5 py-0.5 rounded text-xs" {...props} />
                              : <code {...props} />
                        }}
                      >
                        {muestraSemaforo(msg) ? msg.contenidoAdicional : msg.content}
                      </ReactMarkdown>
                    </div>
                  )}
                </>
              ) : (
                <p>{msg.content}</p>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex gap-3">
            <div className="w-9 h-9 rounded-[10px] bg-t-bg-input border border-t-border-focus flex items-center justify-center">
              <Bot className="w-5 h-5 text-t-text-accent" />
            </div>
            <div className="bg-t-bg-surface-raised rounded-[20px] rounded-tl-[6px] px-5 py-3 flex items-center gap-2">
              <Loader2 className="w-4 h-4 text-t-text-accent animate-spin" />
              <span className="text-sm text-muted-foreground">{t.loadingLabel}</span>
            </div>
          </div>
        )}

        {translatingHistory && (
          <div className="flex gap-3 justify-center my-4">
            <div className="bg-card border border-border rounded-xl px-4 py-2 flex items-center gap-2 shadow-sm">
              <Loader2 className="w-4 h-4 text-t-text-accent animate-spin" />
              <span className="text-sm text-muted-foreground">{locale === 'es' ? 'Traduciendo historial...' : 'Translating history...'}</span>
            </div>
          </div>
        )}

        {error && (
          <div className="flex gap-3">
            <div className="w-7 h-7 rounded-lg bg-red-400/10 flex items-center justify-center flex-shrink-0">
              <AlertTriangle className="w-4 h-4 text-t-danger" />
            </div>
            <div className="bg-red-400/5 border border-red-400/30 rounded-xl px-4 py-3 text-sm text-t-danger max-w-[85%]">
              {error}
              <div className="text-xs text-muted-foreground mt-1">{t.errorRetryHint}</div>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input / Demo Limit Banner */}
      <div className="flex-shrink-0 px-4 lg:px-8 pt-4 pb-4 lg:pb-6">
        {isChatLimitReached ? (
          <div className="p-4 rounded-xl bg-t-info-soft border border-t-border-focus/40 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
            <div>
              <p className="text-sm font-semibold text-foreground">
                {locale === 'en'
                  ? `Message Limit Reached (${userMessagesCount} / ${maxMessages} messages)`
                  : `Límite alcanzado (${userMessagesCount} / ${maxMessages} mensajes)`}
              </p>
              <p className="text-xs text-t-text-secondary">
                {locale === 'en'
                  ? 'Upgrade your plan to get more AI market queries for this profile.'
                  : 'Has alcanzado el límite de mensajes para este perfil. Actualiza tu plan en trucky-ai.com para continuar.'}
              </p>
            </div>
            <a
              href="https://www.trucky-ai.com"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-xl bg-t-action-primary hover:bg-t-action-primary-hover text-white font-semibold text-xs whitespace-nowrap shadow-md transition-all flex items-center gap-1.5"
            >
              <span>{locale === 'en' ? 'Upgrade Plan →' : 'Actualizar Plan →'}</span>
            </a>
          </div>
        ) : (
          <div>
            {maxMessages !== Infinity && (
              <div className="flex items-center justify-between mb-2 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-t-bg-surface-raised text-t-text-accent font-medium">
                  {limits?.name || 'Plan'} · {userMessagesCount} de {maxMessages} mensajes en este perfil
                </span>
                <a
                  href="https://www.trucky-ai.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-t-text-accent underline transition-colors"
                >
                  {locale === 'en' ? 'Unlimited access' : 'Acceso ilimitado'}
                </a>
              </div>
            )}
            <div className="flex gap-3 items-end">
              <div className="flex-1 relative">
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={translatingHistory ? (locale === 'en' ? 'Translating history...' : 'Traduciendo historial...') : t.inputPlaceholder}
                  disabled={loading || translatingHistory || isChatLimitReached}
                  rows={1}
                  className="block w-full resize-none bg-t-bg-input border border-t-border-strong rounded-[27px] px-6 py-[14px] text-sm text-t-text-primary placeholder:text-t-text-muted focus:outline-none focus:border-t-border-focus focus:shadow-focus transition-colors disabled:opacity-60"
                  style={{ minHeight: '54px', maxHeight: '140px' }}
                />
              </div>
              {voz.supported && (
                <button
                  type="button"
                  onClick={() => (voz.listening ? voz.stop() : voz.start())}
                  disabled={loading || translatingHistory || isChatLimitReached}
                  title={voz.listening ? (locale === 'en' ? 'Stop' : 'Detener') : (locale === 'en' ? 'Speak' : 'Hablar')}
                  aria-label={voz.listening ? (locale === 'en' ? 'Stop dictation' : 'Detener dictado') : (locale === 'en' ? 'Voice message' : 'Mensaje de voz')}
                  className={`w-11 h-11 mb-[5px] rounded-full flex items-center justify-center flex-shrink-0 transition-colors disabled:opacity-50 ${voz.listening ? 'bg-red-500 text-white animate-pulse' : 'bg-t-bg-surface-raised text-t-text-accent hover:bg-t-bg-input'}`}
                >
                  {voz.listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </button>
              )}
              <button
                onClick={() => sendMessage()}
                disabled={!input.trim() || loading || translatingHistory || isChatLimitReached}
                className="w-11 h-11 mb-[5px] rounded-full bg-primary disabled:bg-t-action-disabled text-t-text-on-accent disabled:text-t-text-disabled flex items-center justify-center flex-shrink-0 transition-colors"
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
            {voz.listening && (
              <p className="mt-1.5 text-[11px] text-red-400">{locale === 'en' ? 'Listening… tap the mic to stop, then review and send.' : 'Escuchando… toca el micrófono para terminar, revisa el texto y envía.'}</p>
            )}
            {voz.error && (
              <p className="mt-1.5 text-[11px] text-red-400">
                {voz.error === 'mic'
                  ? (locale === 'en' ? 'Allow microphone access in your browser to dictate.' : 'Permite el micrófono en el navegador para dictar.')
                  : (locale === 'en' ? 'Could not transcribe. Try again or type your message.' : 'No se pudo transcribir. Intenta de nuevo o escribe tu mensaje.')}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}