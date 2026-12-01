// PM-01: reglas del dictado por voz (sin React, para poder probarlas).
export const voiceLang = (locale) => (locale === 'en' ? 'en-US' : 'es-US');

// Une el texto que ya estaba en la caja con lo dictado.
export const joinDictation = (baseText, final, interim = '') =>
  `${String(baseText || '').trim()} ${final}${interim}`.replace(/\s+/g, ' ').trim();
