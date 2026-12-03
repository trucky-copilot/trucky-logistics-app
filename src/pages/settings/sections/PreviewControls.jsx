// C8 (plan 3-dic): piezas de las secciones en vista previa (Mis dispositivos y
// Seguridad). Se ven como serán, pero los botones todavía no hacen nada.
import React from 'react';
import { Eye } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';

export const tx = (locale, es, en) => (locale === 'en' ? en : es);

export function PreviewBanner({ locale }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-t-border-strong bg-t-bg-surface-raised px-4 py-3 text-sm text-t-text-primary">
      <Eye className="w-4 h-4 text-t-text-accent flex-shrink-0" />
      {tx(locale, 'Vista previa: esta función estará disponible pronto.', 'Preview: this feature is coming soon.')}
    </div>
  );
}

// Los botones de la vista previa solo avisan que viene pronto.
export function useProximamente(locale) {
  const { toast } = useToast();
  return () => toast({
    title: tx(locale, 'Próximamente', 'Coming soon'),
    description: tx(locale, 'Esta opción se habilitará en una próxima actualización.', 'This option will be enabled in an upcoming update.'),
  });
}

export { describirEquipo } from '@/lib/deviceInfo';
