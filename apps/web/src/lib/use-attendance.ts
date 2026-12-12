'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest, jsonBody } from './management-api';

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' | null;
export type AttendanceRecord = {
  id: string;
  studentId: string;
  student: { id: string; firstName: string; lastName: string };
  enrollmentId: string | null;
  regularMakeUpBookingId?:string|null;
  participantType?: 'REGULAR_ENROLLMENT' | 'MAKE_UP_BOOKING';
  participantKey?: string;
  bookingId?: string;
  status: AttendanceStatus;
  arrivalAt: string | null;
  makeUpCredit?:{code?:string;message?:string;creditId?:string;status?:string|null;canReconcile?:boolean}|null;
};
export type AttendanceSnapshot = {
  initialized: boolean;
  session: {
    id: string;
    classGroupId: string;
    classGroup: { id: string; name: string };
    instructorId: string;
    instructor: { id: string; firstName: string; lastName: string };
    sessionDate: string;
    startTime: string;
    endTime: string;
    timeZone: string;
    startsAt: string;
    endsAt: string;
    status: 'SCHEDULED' | 'CANCELLED' | 'COMPLETED';
    attendanceSectionId?:string;attendanceSectionName?:string;
    origin: 'GENERATED' | 'MANUAL_ONE_TIME' | 'RESCHEDULE_REPLACEMENT' | 'LEGACY_UNCLASSIFIED';
    recurringScheduleId: string | null;
  };
  sheet: null | {
    id: string;
    status: 'DRAFT' | 'SUBMITTED';
    rosterSnapshottedAt: string;
    revision: number;
    submittedAt: string | null;
    submittedByActorId: string | null;
  };
  rosterVersion?: string;
  rosterChanged?: boolean;
  rosterConflicts?: { reasonCode: string; studentId: string; message: string }[];
  participationCounts?: { regular: number; makeUp: number;regularSeatMakeUp?:number };
  records: AttendanceRecord[];
  summary: { total: number; marked: number; unmarked: number };
};

type Edit = { status: AttendanceStatus };
type Phase = 'loading' | 'idle' | 'initializing' | 'saving' | 'submitting' | 'refreshing';
type Failure = { action: 'load' | 'initialize' | 'save' | 'submit'; message: string; details: string[] };
type Model = {
  snapshot: AttendanceSnapshot | null;
  edits: Record<string, Edit>;
  phase: Phase;
  failure: Failure | null;
  notice: string;
  needsRefresh: boolean;
};
const initialModel = (): Model => ({ snapshot: null, edits: {}, phase: 'loading', failure: null, notice: '', needsRefresh: false });
const failureFor = (action: Failure['action'], error: unknown): Failure => ({
  action,
  message: error instanceof Error ? error.message : 'The attendance request failed. Please try again.',
  details: error instanceof ApiError ? Object.values(error.fields ?? {}) : []
});
const editable = (model: Model) => model.snapshot?.sheet?.status === 'DRAFT' && model.snapshot.session.status !== 'CANCELLED' && !model.snapshot.rosterChanged && !model.snapshot.rosterConflicts?.length;
const pending = (model: Model) => Object.keys(model.edits).length > 0;
function canSubmit(model: Model) {
  return editable(model) && model.phase === 'idle' && !pending(model) && !model.failure && !model.needsRefresh && model.snapshot!.records.every((record) => record.status !== null);
}

/** One coordinator owns all requests for one sheet. Local choices survive older responses. */
function coordinator(sessionId: string, apiBase:string, notify: (model: Model) => void) {
  let model = initialModel();
  let active = true;
  let timer: number | undefined;
  const abort = new AbortController();
  const path = `${apiBase}/${sessionId}/attendance`;
  const emit = (change: Partial<Model>) => {
    if (!active) return;
    model = { ...model, ...change };
    notify(model);
  };
  const request = (url: string, init?: RequestInit) => apiRequest<AttendanceSnapshot>(url, { ...init, signal: abort.signal });
  const cancelTimer = () => { if (timer !== undefined) window.clearTimeout(timer); timer = undefined; };

  function accept(snapshot: AttendanceSnapshot) {
    if (snapshot.session.id !== sessionId) throw new Error('The response does not belong to this class session. Refresh attendance.');
    if (snapshot.sheet && model.snapshot?.sheet?.id === snapshot.sheet.id && snapshot.sheet.revision < model.snapshot.sheet.revision) {
      throw new Error('The server returned an older attendance revision. Refresh attendance before continuing.');
    }
    // Never replace a newer local selection with a full-sheet response to an older PATCH/GET.
    const edits = Object.fromEntries(Object.entries(model.edits).filter(([id, edit]) => {
      const record = snapshot.records.find((item) => item.id === id);
      return !record || record.status !== edit.status;
    }));
    emit({ snapshot, edits });
  }

  function schedule() {
    cancelTimer();
    if (!active || model.phase !== 'idle' || model.failure || model.needsRefresh || !editable(model) || !pending(model)) return;
    timer = window.setTimeout(() => { timer = undefined; void save(); }, 250);
  }

  async function load() {
    if (!active || !['loading', 'idle'].includes(model.phase)) return;
    // Only the initial/no-snapshot load resets local state. All refreshes use accept().
    if (model.snapshot) { await refresh(); return; }
    emit({ phase: 'loading', failure: null });
    try {
      const snapshot = await request(path);
      if (active) emit({ snapshot, edits: {}, phase: 'idle', needsRefresh: false });
    } catch (error) { emit({ phase: 'idle', failure: failureFor('load', error) }); }
  }

  async function refresh() {
    if (!active || model.phase !== 'idle') return;
    emit({ phase: 'refreshing' });
    try {
      const snapshot = await request(path);
      if (!active) return;
      accept(snapshot);
      emit({ phase: 'idle', needsRefresh: false, failure: null });
      if (snapshot.sheet?.status === 'SUBMITTED') {
        emit({ notice: pending(model) ? 'This roster was submitted elsewhere. Your unsaved choices are shown below and were not saved.' : 'Attendance is submitted. The latest saved roster is shown.' });
      } else { schedule(); }
    } catch (error) { emit({ phase: 'idle', needsRefresh: true, failure: failureFor(model.failure?.action ?? 'load', error) }); }
  }

  async function recover(action: 'save' | 'submit', error: unknown) {
    emit({ phase: 'refreshing', failure: failureFor(action, error), needsRefresh: true });
    try {
      const snapshot = await request(path);
      if (!active) return;
      accept(snapshot);
      emit({ phase: 'idle', needsRefresh: false });
      if (snapshot.sheet?.status === 'SUBMITTED') {
        emit({ failure: null, notice: pending(model) ? 'This roster was submitted elsewhere. Your unsaved choices are shown below and were not saved.' : 'Attendance is submitted. The latest saved roster is shown.' });
      }
    } catch (refreshError) {
      const failure = failureFor(action, error);
      failure.details.push(`The latest saved roster could not be confirmed: ${failureFor(action, refreshError).message}`);
      emit({ phase: 'idle', needsRefresh: true, failure });
    }
  }

  async function save() {
    if (!active || model.phase !== 'idle' || model.failure || !editable(model) || !pending(model) || model.needsRefresh) return;
    const records = model.snapshot!.records;
    const updates = Object.entries(model.edits).filter(([id]) => records.some((r) => r.id === id)).map(([recordId, edit]) => ({ recordId, status: edit.status }));
    if (updates.length !== Object.keys(model.edits).length) {
      emit({ failure: { action: 'save', message: 'The roster changed. Some unsaved choices no longer match this roster. Refresh attendance before continuing.', details: [] }, needsRefresh: true });
      return;
    }
    cancelTimer();
    emit({ phase: 'saving', notice: '' });
    try {
      const snapshot = await request(path, { method: 'PATCH', ...jsonBody({ updates, ...(model.snapshot?.rosterVersion ? { rosterVersion: model.snapshot.rosterVersion, expectedRevision: model.snapshot.sheet?.revision } : {}) }) });
      if (!active) return;
      accept(snapshot);
      emit({ phase: 'idle' });
      schedule();
    } catch (error) {
      if (!active) return;
      if (error instanceof ApiError && error.status === 409) await recover('save', error);
      else emit({ phase: 'idle', failure: failureFor('save', error) });
    }
  }

  async function reconcileCredit(recordId:string){
    if(!active||pending(model)||model.phase!=='idle')return;
    emit({phase:'saving',failure:null,notice:''});
    try{const snapshot=await request(path+'/reconcile-credits',{method:'POST',...jsonBody({updates:[{recordId,status:'ABSENT'}],expectedRevision:model.snapshot?.sheet?.revision,rosterVersion:model.snapshot?.rosterVersion})});if(active){accept(snapshot);emit({phase:'idle',notice:'Saved absence evaluated using its original recorded timestamp.'});}}
    catch(e){if(active)emit({phase:'idle',failure:failureFor('save',e)})}
  }
  function select(recordId: string, status: AttendanceStatus) {
    if (!active || !editable(model) || model.needsRefresh || !['idle', 'saving'].includes(model.phase)) return;
    const record = model.snapshot!.records.find((item) => item.id === recordId);
    if (!record) return;
    const selected = model.edits[recordId] ? model.edits[recordId].status : record.status;
    if (selected === status) return;
    const edits = { ...model.edits, [recordId]: { status } };
    // During a write, even a return to the old saved value must survive that write's response.
    if (model.phase === 'idle' && !model.failure && !model.needsRefresh && status === record.status) delete edits[recordId];
    emit({ edits, notice: '' });
    schedule();
  }

  async function initialize() {
    if (!active || model.phase !== 'idle' || !model.snapshot || (model.snapshot.initialized && !model.snapshot.rosterChanged) || model.snapshot.session.status === 'CANCELLED') return;
    emit({ phase: 'initializing', failure: null, notice: '' });
    try {
      const snapshot = await request(path + '/initialize', { method: 'POST', ...jsonBody({}) });
      if (!active) return;
      accept(snapshot);
      emit({ phase: 'idle', notice: 'Attendance roster synchronized. Saved enrollment identities are preserved.' });
    } catch (error) { emit({ phase: 'idle', failure: failureFor('initialize', error) }); }
  }

  async function submit() {
    // Recheck the coordinator synchronously, including on repeated confirmation clicks.
    if (!active || !canSubmit(model)) return;
    cancelTimer();
    emit({ phase: 'submitting', failure: null, notice: '' });
    try {
      const snapshot = await request(path + '/submit', { method: 'POST', ...jsonBody({ ...(model.snapshot?.rosterVersion ? { rosterVersion: model.snapshot.rosterVersion, expectedRevision: model.snapshot.sheet?.revision } : {}) }) });
      if (!active) return;
      accept(snapshot);
      emit({ phase: 'idle', notice: 'Attendance submitted. The roster is now read-only.' });
    } catch (error) { if (active) await recover('submit', error); }
  }

  async function retry() {
    if (!active || model.phase !== 'idle') return;
    if (!model.snapshot) { await load(); return; }
    if (model.failure?.action === 'initialize') { await initialize(); return; }
    // Confirm the latest state before retrying a failed/possibly committed write.
    await refresh();
  }

  function discardRemovedChoices() {
    if (!active || model.phase !== 'idle' || !model.snapshot) return;
    const edits = Object.fromEntries(Object.entries(model.edits).filter(([id]) => model.snapshot!.records.some(r => r.id === id)));
    emit({ edits, failure: null, needsRefresh: false, notice: 'Unsaved choices for removed participants discarded. Saved attendance history is unchanged.' });
    schedule();
  }
  return { load, select, initialize, submit, retry, discardRemovedChoices, reconcileCredit, dispose: () => { active = false; cancelTimer(); abort.abort(); } };
}

export function useAttendance(sessionId: string,apiBase='/class-sessions') {
  const [model, setModel] = useState<Model>(initialModel);
  const controller = useRef<ReturnType<typeof coordinator> | null>(null);
  useEffect(() => {
    const instance = coordinator(sessionId,apiBase,setModel);
    controller.current = instance;
    const start = window.setTimeout(() => { void instance.load(); }, 0);
    return () => { window.clearTimeout(start); instance.dispose(); controller.current = null; };
  }, [sessionId,apiBase]);
  const select = useCallback((id: string, status: AttendanceStatus) => controller.current?.select(id, status), []);
  const initialize = useCallback(() => controller.current?.initialize(), []);
  const retry = useCallback(() => controller.current?.retry(), []);
  const submit = useCallback(() => controller.current?.submit(), []);
  const reconcileCredit=useCallback((id:string)=>controller.current?.reconcileCredit(id),[]);
  const discardRemovedChoices = useCallback(() => controller.current?.discardRemovedChoices(), []);
  return { ...model, select, initialize, retry, submit, reconcileCredit, discardRemovedChoices, canSubmit: canSubmit(model), hasPending: pending(model) };
}
