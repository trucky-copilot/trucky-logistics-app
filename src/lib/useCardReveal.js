// C3 (ajuste 3-dic): animación de las tarjetas. Cada tarjeta (bloque con fondo de
// tarjeta y esquinas redondeadas) aparece deslizándose cuando entra en pantalla:
// al abrir una pantalla, al cargar datos y al hacer scroll. Las de una misma fila
// salen una tras otra. Con "Reducir movimiento" se muestran sin animación (CSS).
import { useEffect } from 'react';

// Tarjetas: fondo de tarjeta (bg-card, bg-t-bg-surface) o los paneles t-surface del
// Dashboard (Estado de la Flota, Alertas, Top Brokers…).
export const SELECTOR_TARJETA = ':is(div, section, article, li):is(.bg-card, .bg-t-bg-surface, .t-surface, .t-surface-card):is(.rounded-xl, .rounded-2xl, .rounded-3xl)';
// Filas dentro de esos paneles (camiones, alertas, brokers): entran una tras otra, sin levantarse.
export const SELECTOR_FILA = ':is(.t-surface, .t-surface-card) :is(div, li).rounded-xl.border';

export function useCardReveal(contenedorRef) {
  useEffect(() => {
    const raiz = contenedorRef.current;
    if (!raiz || typeof IntersectionObserver === 'undefined') return undefined;

    const visor = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (!e.isIntersecting) continue;
        const el = e.target;
        el.classList.add('tarjeta-visible');
        visor.unobserve(el);
        // Después de aparecer, el levantarse con el mouse no debe esperar el retraso.
        setTimeout(() => el.style.setProperty('--retraso', '0ms'), 900);
      }
    }, { root: null, threshold: 0.08 });

    const marcar = (el, fila = false) => {
      if (el.dataset.revelada) return;
      el.dataset.revelada = '1';
      if (fila) el.classList.add('tarjeta-fila');
      // Retraso según su posición entre hermanos (máximo 6 escalones).
      const hermanos = el.parentElement ? Array.from(el.parentElement.children) : [el];
      const i = Math.min(Math.max(hermanos.indexOf(el), 0), 6);
      el.style.setProperty('--retraso', `${i * 80}ms`);
      el.classList.add('tarjeta-revelar');
      visor.observe(el);
    };
    const revisar = (nodo) => {
      if (!(nodo instanceof Element)) return;
      if (nodo.matches(SELECTOR_TARJETA)) marcar(nodo);
      else if (nodo.matches(SELECTOR_FILA)) marcar(nodo, true);
      nodo.querySelectorAll(SELECTOR_TARJETA).forEach((el) => marcar(el));
      nodo.querySelectorAll(SELECTOR_FILA).forEach((el) => marcar(el, true));
    };

    revisar(raiz);
    const mutaciones = new MutationObserver((lista) => {
      for (const m of lista) {
        if (m.type === 'childList') m.addedNodes.forEach(revisar);
        // Un bloque que se vuelve tarjeta al cambiar de clase (ej. al terminar de cargar).
        else if (m.target instanceof Element && m.target.matches(SELECTOR_TARJETA)) marcar(m.target);
      }
    });
    mutaciones.observe(raiz, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    return () => { mutaciones.disconnect(); visor.disconnect(); };
  }, [contenedorRef]);
}
