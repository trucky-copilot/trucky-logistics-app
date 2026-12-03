// PM-01: dictado por voz en el chat con el reconocimiento del navegador
// (Edge, Chrome, Safari). El texto aparece en la caja mientras se habla; el usuario
// lo revisa y lo envía como un mensaje escrito. En Firefox no hay soporte: el botón no sale.
import { useEffect, useRef, useState } from 'react';
import { voiceLang, joinDictation } from './voiceText.js';

export { voiceLang, joinDictation };

export function useVoiceInput({ locale, onText }) {
  const Rec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const recRef = useRef(null);
  // Se apaga al enviar: lo que el navegador entregue después ya no vuelve a la caja.
  const activoRef = useRef(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => { activoRef.current = false; recRef.current?.abort(); }, []);

  // Cada dictado empieza con la caja vacía (no se suma al texto anterior).
  const start = () => {
    if (!Rec || recRef.current) return;
    const rec = new Rec();
    rec.lang = voiceLang(locale);
    rec.interimResults = true;
    rec.continuous = true;
    let final = '';
    rec.onresult = (e) => {
      if (!activoRef.current) return;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += `${t} `; else interim += t;
      }
      onText(joinDictation('', final, interim));
    };
    rec.onerror = (e) => setError(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'mic' : (e.error === 'no-speech' ? '' : 'otro'));
    rec.onend = () => { if (recRef.current === rec) recRef.current = null; setListening(false); };
    recRef.current = rec;
    activoRef.current = true;
    onText('');
    setError('');
    setListening(true);
    try { rec.start(); } catch { recRef.current = null; setListening(false); setError('otro'); }
  };

  // Tocar el micrófono para terminar: se guarda lo último que se dijo.
  const stop = () => recRef.current?.stop();
  // Al enviar el mensaje: corta en seco e ignora lo que llegue tarde.
  const cancel = () => {
    activoRef.current = false;
    const rec = recRef.current;
    recRef.current = null;
    setListening(false);
    try { rec?.abort(); } catch { /* ya estaba detenido */ }
  };

  return { supported: !!Rec, listening, error, start, stop, cancel };
}
