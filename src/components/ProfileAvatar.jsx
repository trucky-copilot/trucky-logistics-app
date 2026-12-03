// C6 (plan 3-dic): círculo del perfil con la foto subida o, si no hay, la inicial.
import React, { useEffect, useState } from 'react';
import { useAppState } from '@/lib/AppStateContext';
import { FOTO_EVENT } from '@/lib/profilePhoto';

export default function ProfileAvatar({ inicial, className = 'w-10 h-10', textClass = 'text-sm' }) {
  const { userProfile } = useAppState();
  const [url, setUrl] = useState(userProfile?.foto_url || null);
  const [fallo, setFallo] = useState(false);

  useEffect(() => { setUrl(userProfile?.foto_url || null); setFallo(false); }, [userProfile?.foto_url]);
  useEffect(() => {
    const on = (e) => { setUrl(e.detail?.url || null); setFallo(false); };
    window.addEventListener(FOTO_EVENT, on);
    return () => window.removeEventListener(FOTO_EVENT, on);
  }, []);

  return (
    <div className={`${className} rounded-full bg-t-action-primary flex items-center justify-center flex-shrink-0 overflow-hidden`}>
      {url && !fallo
        ? <img src={url} alt="" className="w-full h-full object-cover" onError={() => setFallo(true)} />
        : <span className={`${textClass} font-bold text-white`}>{inicial}</span>}
    </div>
  );
}
