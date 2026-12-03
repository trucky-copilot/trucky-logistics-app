// C3 (ajuste 3-dic): animación de las tarjetas. Cada tarjeta (bloque con fondo de
// tarjeta y esquinas redondeadas) aparece deslizándose cuando entra en pantalla:
// al abrir una pantalla, al cargar datos y al hacer scroll. Las de una misma fila
// salen una tras otra. Con "Reducir movimiento" se muestran sin animación (CSS).
import { useEffect } from 'react';

export const SELECTOR_TARJETA = ':is(div, section, article, li):is(.bg-card, .bg-t-bg-surface):is(.rounded-xl, .rounded-2xl)';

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

    const marcar = (el) => {
      if (el.dataset.revelada) return;
      el.dataset.revelada = '1';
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
      nodo.querySelectorAll(SELECTOR_TARJETA).forEach(marcar);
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
