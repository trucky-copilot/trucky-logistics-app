// PM-01: dictado por voz en el chat con el reconocimiento del navegador
// (Edge, Chrome, Safari). El texto aparece en la caja mientras se habla; el usuario
// lo revisa y lo envía como un mensaje escrito. En Firefox no hay soporte: el botón no sale.
import { useEffect, useRef, useState } from 'react';
import { voiceLang, joinDictation } from './voiceText.js';

export { voiceLang, joinDictation };

export function useVoiceInput({ locale, onText }) {
  const Rec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const recRef = useRef(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => recRef.current?.abort(), []);

  const start = (baseText = '') => {
    if (!Rec || recRef.current) return;
    const rec = new Rec();
    rec.lang = voiceLang(locale);
    rec.interimResults = true;
    rec.continuous = true;
    let final = '';
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += `${t} `; else interim += t;
      }
      onText(joinDictation(baseText, final, interim));
    };
    rec.onerror = (e) => setError(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'mic' : (e.error === 'no-speech' ? '' : 'otro'));
    rec.onend = () => { recRef.current = null; setListening(false); };
    recRef.current = rec;
    setError('');
    setListening(true);
    try { rec.start(); } catch { recRef.current = null; setListening(false); setError('otro'); }
  };

  const stop = () => recRef.current?.stop();

  return { supported: !!Rec, listening, error, start, stop };
}
