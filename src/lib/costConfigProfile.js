// Configuración de costos del perfil activo. Es la misma regla que usa la
// Calculadora (un registro de CostConfig por perfil; sin profile_id = perfil "1"),
// para que el Dashboard muestre la misma tarifa objetivo que se ve y guarda allí.
export function costConfigForProfile(configs, activeProfileId) {
  const id = String(activeProfileId || '1');
  return (configs || []).find(c => String(c?.profile_id || '1') === id) || null;
}
