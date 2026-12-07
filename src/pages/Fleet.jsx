import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { limpiarAvisosDe } from '@/lib/notificationCleanup';
import { base44 } from '@/api/base44Client';
import { Truck, Plus, X, Pencil, Trash2, Loader2, UserCheck, ChevronDown } from 'lucide-react';
import StatusBadge from '@/components/StatusBadge';
import DeleteConfirmModal from '@/components/DeleteConfirmModal';
import { useOrganizationId, useAppState } from '@/lib/AppStateContext';
import { useLanguage } from '@/lib/LanguageContext';
import { useProfile } from '@/lib/ProfileContext';
import { listByOrg } from '@/lib/orgScope';
import { useEffectivePlan as useDemo } from '@/lib/LivePlanProvider';
import DemoLimitModal from '@/components/DemoLimitModal';
import { crearRegistro, esLimiteDelPlan } from '@/lib/createRecord';
import { useToast } from '@/components/ui/use-toast';
import AssignLoadModal from '@/components/AssignLoadModal';
import { assignmentFields, storeDispatchDraft } from '@/lib/driverAssignment';
import { soloNombre } from '@/lib/fieldRules';
import {
  AUTOMATION_PENDING_DISPATCH_LOAD_KEY,
  AUTOMATION_FLEET_TO_EMAIL_DRAFT_KEY,
} from '@/lib/dispatchAutomation';

const ESTADOS = ['disponible', 'en_ruta', 'en_yarda', 'mantenimiento'];
const EQUIPMENT_TYPES = [
  { value: 'dry_van', label: 'Dry Van' },
  { value: 'reefer', label: 'Reefer' },
  { value: 'flatbed', label: 'Flatbed' },
  { value: 'step_deck', label: 'Step Deck' },
  { value: 'power_only', label: 'Power Only' },
  { value: 'drayage', label: 'Drayage' },
];

// M4 (QA): año del camión entre 1990 y el año actual + 1
const MIN_TRUCK_YEAR = 1990;
const MAX_TRUCK_YEAR = new Date().getFullYear() + 1;

function TruckForm({ truck, onSave, onClose }) {
  const { t, locale } = useLanguage();
  const [yearError, setYearError] = useState(false);
  const { setUnsavedChanges } = useProfile();
  const initialState = {
    placa: '', modelo: '', año: '', estado: 'disponible',
    equipment_type: 'dry_van',
    conductor_nombre: '', chasis_disponible: true, chasis_numero: '', notas: '',
    ...truck
  };
  const [form, setForm] = useState(initialState);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const isUnsaved = JSON.stringify(form) !== JSON.stringify(initialState);
    setUnsavedChanges('FleetForm', isUnsaved);
    return () => setUnsavedChanges('FleetForm', false);
  }, [form, truck, setUnsavedChanges]);

  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    const year = form.año === '' || form.año === null || form.año === undefined ? null : Number(form.año);
    if (year !== null && (!Number.isInteger(year) || year < MIN_TRUCK_YEAR || year > MAX_TRUCK_YEAR)) {
      setYearError(true);
      return;
    }
    setIsSaving(true);
    try {
      await onSave(form);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-[var(--t-overlay)] z-50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="text-base font-semibold">{truck ? t.fleet.edit : t.fleet.new}</h2>
          <button onClick={onClose} disabled={isSaving} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">{t.fleet.plate} *</label>
              <input required value={form.placa} onChange={e => set('placa', e.target.value)}
                className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50" placeholder="ABC-1234" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">{t.fleet.model}</label>
              <input value={form.modelo} onChange={e => set('modelo', e.target.value)}
                className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50" placeholder="Freightliner" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">{t.fleet.year}</label>
              <input type="number" min={MIN_TRUCK_YEAR} max={MAX_TRUCK_YEAR} step="1" value={form.año}
                onChange={e => { set('año', e.target.value === '' ? '' : Number(e.target.value)); setYearError(false); }}
                className={`w-full bg-muted border rounded-lg px-3 py-2 text-sm text-foreground font-mono focus:outline-none focus:ring-1 ${yearError ? 'border-red-500 focus:ring-red-500/50' : 'border-border focus:ring-primary/50'}`} />
              {yearError && (
                <span className="text-[10px] text-t-danger block mt-0.5">
                  {locale === 'en' ? `Enter a year between ${MIN_TRUCK_YEAR} and ${MAX_TRUCK_YEAR}` : `Ingresa un año entre ${MIN_TRUCK_YEAR} y ${MAX_TRUCK_YEAR}`}
                </span>
              )}
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">{t.fleet.status}</label>
              <select value={form.estado} onChange={e => set('estado', e.target.value)}
                className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50">
                {ESTADOS.map(s => <option key={s} value={s}>{t.statuses?.[s] || s.replace('_', ' ')}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">
              {t.fleet.equipmentType || 'Tipo de equipo'}
            </label>
            <select
              value={form.equipment_type}
              onChange={e => set('equipment_type', e.target.value)}
              className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
            >
              {EQUIPMENT_TYPES.map(type => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">{t.fleet.assignedDriver}</label>
            <input value={form.conductor_nombre} onChange={e => set('conductor_nombre', soloNombre(e.target.value))}
              className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">{t.fleet.chassis}</label>
              <input value={form.chasis_numero} onChange={e => set('chasis_numero', e.target.value)}
                className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary/50" />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={form.chasis_disponible} onChange={e => set('chasis_disponible', e.target.checked)} className="rounded" />
                <span className="text-xs text-muted-foreground">{t.fleet.chassisAvailable}</span>
              </label>
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">{t.fleet.notes}</label>
            <textarea value={form.notas} onChange={e => set('notas', e.target.value)} rows={2}
              className="w-full bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 resize-none" />
          </div>
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} disabled={isSaving} className="flex-1 py-2 rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground disabled:opacity-40">{t.fleet.cancel}</button>
            <button type="submit" disabled={isSaving} className="flex-1 py-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50 flex items-center justify-center gap-2">
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t.fleet.save}...</span>
                </>
              ) : (
                t.fleet.save
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function Fleet() {
  const { t, locale } = useLanguage();
  const orgId = useOrganizationId();
  const { currentUser } = useAppState();
  const { activeProfileId, profiles } = useProfile();
  const { limits, isDemoUser } = useDemo();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [trucks, setTrucks] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [profileLoads, setProfileLoads] = useState([]);
  const [driverMenuOpen, setDriverMenuOpen] = useState(false);
  const [assigningDriver, setAssigningDriver] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [showLimitModal, setShowLimitModal] = useState(false);
  const [editTruck, setEditTruck] = useState(null);
  const [deleteTruck, setDeleteTruck] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const isEs = locale !== 'en';

  const getProfileIds = (entity) => {
    const key = `profile_${entity}_${orgId}_${activeProfileId}`;
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : null;
  };

  // Filtrado estricto por profile_id en Base44
  const filterByActiveProfile = (items, entity) => {
    const profileIds = getProfileIds(entity);
    return (items || []).filter(item => {
      if (item.profile_id) {
        return String(item.profile_id) === String(activeProfileId);
      }
      return Boolean(profileIds && profileIds.includes(item.id));
    });
  };

  const addTruckToProfile = (truckId) => {
    const key = `profile_trucks_${orgId}_${activeProfileId}`;
    const current = getProfileIds('trucks') || [];
    if (!current.includes(truckId)) {
      localStorage.setItem(key, JSON.stringify([...current, truckId]));
    }
  };

  const handleDeleteTruck = async () => {
    if (!deleteTruck) return;
    try {
      setDeleteLoading(true);
      await base44.entities.Truck.delete(deleteTruck.id);
      await limpiarAvisosDe('Truck', deleteTruck.id);
      const key = `profile_trucks_${orgId}_${activeProfileId}`;
      const current = getProfileIds('trucks') || [];
      localStorage.setItem(key, JSON.stringify(current.filter(id => id !== deleteTruck.id)));
      setDeleteTruck(null);
      window.dispatchEvent(new CustomEvent('notifications-updated'));
      loadData();
    } catch (err) {
      console.error('Error eliminando camión:', err);
      alert('Error al eliminar: ' + (err?.message || 'intente de nuevo'));
    } finally {
      setDeleteLoading(false);
    }
  };

  const loadData = async () => {
    setLoading(true);
    const [rawTrucks, rawDrivers, rawLoads] = await Promise.all([
      listByOrg(base44.entities.Truck, orgId),
      listByOrg(base44.entities.Driver, orgId),
      listByOrg(base44.entities.Load, orgId, '-created_date', 100),
    ]);

    setTrucks(filterByActiveProfile(rawTrucks, 'trucks'));
    setDrivers(filterByActiveProfile(rawDrivers, 'drivers'));
    setProfileLoads(filterByActiveProfile(rawLoads, 'loads'));
    setLoading(false);
  };

  useEffect(() => {
    setDriverMenuOpen(false);
    loadData();
  }, [orgId, activeProfileId]);

  // Asignar: la carga y el conductor los elige el dispatcher en AssignLoadModal.
  // Relación por ID; solo conductores del perfil activo; el correo queda en borrador.
  const handleAssign = async (load, option) => {
    setAssigningDriver(true);
    try {
      await base44.entities.Load.update(load.id, assignmentFields(option));
      // Antes la carga se copiaba a los 5 perfiles y se marcaba shared_with_carrier,
      // lo que la mostraba en otros carriers. Ahora se queda en su perfil.
      storeDispatchDraft({
        load: { ...load, ...assignmentFields(option) },
        option,
        carrierEmail: load.carrier_email || currentUser?.email || '',
        isEs,
      });
      sessionStorage.removeItem(AUTOMATION_PENDING_DISPATCH_LOAD_KEY);
      window.dispatchEvent(new CustomEvent('notifications-updated'));
      setDriverMenuOpen(false);
      navigate('/emails?dispatch_draft=1');
    } catch (err) {
      console.error('Error al asignar conductor:', err);
      toast({
        title: isEs ? 'Error al asignar conductor' : 'Failed to assign driver',
        description: err?.message || (isEs ? 'Intenta nuevamente.' : 'Try again.'),
        variant: 'destructive',
      });
    } finally {
      setAssigningDriver(false);
    }
  };

  const handleSave = async (data) => {
    try {
      const cleanData = { ...data, profile_id: String(activeProfileId || '1') };
      if (editTruck) {
        await base44.entities.Truck.update(editTruck.id, cleanData);
      } else {
        const created = await crearRegistro('Truck', cleanData, { orgId, profileId: activeProfileId });
        addTruckToProfile(created.id);
      }

      window.dispatchEvent(new CustomEvent('notifications-updated'));
      setShowForm(false);
      setEditTruck(null);
      loadData();
    } catch (err) {
      console.error('Error guardando camión:', err);
      if (esLimiteDelPlan(err)) { setShowForm(false); setShowLimitModal(true); return; }
      alert('Error al guardar: ' + (err?.message || 'intente de nuevo'));
    }
  };

  const statusCount = (s) => trucks.filter(t => t.estado === s).length;

  return (
    <div className="t-page space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="t-h1 flex items-center gap-2.5"><Truck className="w-7 h-7 lg:w-8 lg:h-8 text-t-text-accent" />{t.fleet.title}</h1>
          <p className="t-subtitle mt-1">{trucks.length} {t.fleet.trucks}</p>
        </div>

        <div className="flex items-center gap-2">
          {/* Abre la ventana: 1) elegir carga, 2) elegir conductor. No se muestra en el demo. */}
          {!isDemoUser && (<button
            type="button"
            onClick={() => setDriverMenuOpen(true)}
            // Demo: "Elegir conductor" es de los planes de pago.
            disabled={assigningDriver}
            className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-primary hover:bg-t-action-primary-hover text-xs font-semibold text-primary-foreground transition-all cursor-pointer disabled:opacity-50"
          >
            {assigningDriver ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-foreground" />
            ) : (
              <UserCheck className="w-3.5 h-3.5 text-primary-foreground" />
            )}
            <span>{isEs ? 'Elegir conductor' : 'Choose driver'}</span>
          </button>)}
          {driverMenuOpen && (
            <AssignLoadModal
              loads={profileLoads}
              drivers={drivers}
              trucks={trucks}
              isEs={isEs}
              busy={assigningDriver}
              onAssign={handleAssign}
              onClose={() => setDriverMenuOpen(false)}
            />
          )}

          <button
            onClick={() => {
              if (limits?.FLEET && trucks.length >= limits.FLEET) {
                setShowLimitModal(true);
                return;
              }
              setEditTruck(null);
              setShowForm(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-primary hover:bg-t-action-primary-hover text-xs font-semibold text-primary-foreground"
          >
            <Plus className="w-3.5 h-3.5" />{t.fleet.add}
          </button>
        </div>
      </div>

      <DemoLimitModal
        isOpen={showLimitModal}
        onClose={() => setShowLimitModal(false)}
        entityName="camiones"
        currentCount={trucks.length}
        maxLimit={limits?.FLEET || 5}
      />

      {/* Status summary */}
      <div className="grid grid-cols-4 gap-2">
        {[
          { key: 'disponible', label: t.fleet.available, color: 'text-t-success' },
          { key: 'en_ruta', label: t.fleet.enRoute, color: 'text-t-text-accent' },
          { key: 'en_yarda', label: t.fleet.yard, color: 'text-t-warning' },
          { key: 'mantenimiento', label: t.fleet.maintenance, color: 'text-t-danger' },
        ].map(s => (
          <div key={s.key} className="bg-card border border-border rounded-xl p-3 text-center">
            <p className={`text-2xl font-bold ${s.color}`}>{statusCount(s.key)}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>

      {showForm && <TruckForm truck={editTruck} onSave={handleSave} onClose={() => { setShowForm(false); setEditTruck(null); }} />}

      {loading ? (
        <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
      ) : trucks.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <Truck className="w-8 h-8 mx-auto mb-2 opacity-40" />
          <p className="text-sm">{t.fleet.noTrucks}</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {trucks.map(truck => (
            <div key={truck.id} className="bg-card border border-border rounded-xl p-4 hover:border-primary/30 transition-colors">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Truck className="w-4 h-4 text-t-text-accent" />
                    <span className="font-bold text-foreground font-mono">{truck.placa}</span>
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">{truck.modelo} {truck.año || ''}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge status={truck.estado} />
                  <button onClick={() => { setEditTruck(truck); setShowForm(true); }}
                    className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
                    title={locale === 'en' ? 'Edit' : 'Editar'}>
                    <Pencil className="w-3 h-3" />
                  </button>
                  <button onClick={() => setDeleteTruck(truck)}
                    className="p-1.5 rounded-lg hover:bg-red-500/10 text-muted-foreground hover:text-t-danger transition-colors"
                    title={locale === 'en' ? 'Delete' : 'Eliminar'}>
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="space-y-1.5 text-xs text-muted-foreground">
                <div className="flex justify-between">
                  <span>{t.fleet.assignedDriver}:</span>
                  <span className="text-foreground font-semibold">{truck.conductor_nombre || t.fleet.noAssigned}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t.fleet.chassis}:</span>
                  <span className={truck.chasis_disponible ? 'text-t-success' : 'text-t-danger'}>
                    {truck.chasis_disponible ? t.fleet.availableText : t.fleet.unavailable}
                    {truck.chasis_numero ? ` (${truck.chasis_numero})` : ''}
                  </span>
                </div>
                {truck.notas && <div className="text-muted-foreground/70 italic truncate">{truck.notas}</div>}
              </div>
            </div>
          ))}
        </div>
      )}

      <DeleteConfirmModal
        isOpen={!!deleteTruck}
        title={locale === 'en' ? 'Do you want to delete this Truck?' : '¿Desea eliminar el Camión?'}
        subtitle={deleteTruck ? `${deleteTruck.placa} ${deleteTruck.modelo || ''}` : ''}
        onConfirm={handleDeleteTruck}
        onClose={() => setDeleteTruck(null)}
        loading={deleteLoading}
        confirmText={locale === 'en' ? 'Delete' : 'Eliminar'}
        cancelText={locale === 'en' ? 'Cancel' : 'Cancelar'}
      />
    </div>
  );
}
