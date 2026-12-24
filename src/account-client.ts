import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  initializeFirestore,
  limit,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);

const ADMIN_EMAIL = 'dacarafc@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
const PROGRAM_TRACKS = [
  'Pharmaceutical Organic Chemistry',
  'Pharmaceutical Organic Medicinal Chemistry',
  'Both Courses',
] as const;

type ProgramTrack = (typeof PROGRAM_TRACKS)[number];

const VALID_EXPERIMENTS = [
  'exp1_separation_tlc',
  'exp2_aspirin',
  'exp3_acetanilide',
  'exp4_ethanol',
  'exp5_benzoic_acid',
  'exp6_benzocaine',
  'exp7_paracetamol',
] as const;
export type ExperimentId = (typeof VALID_EXPERIMENTS)[number];

function normalizeExperimentId(raw: unknown): ExperimentId {
  if (raw === 'exp4_aspirin') return 'exp2_aspirin';
  if (raw === 'exp5_benzocaine') return 'exp6_benzocaine';
  if (raw === 'exp6_paracetamol') return 'exp7_paracetamol';
  if (typeof raw === 'string' && (VALID_EXPERIMENTS as readonly string[]).includes(raw)) {
    return raw as ExperimentId;
  }
  return 'exp1_separation_tlc';
}

const EXP_PAGES: Record<ExperimentId, string> = {
  exp1_separation_tlc: 'experiment_1_basic_separation_isolation_techniques_virtual_lab.html',
  exp2_aspirin: 'experiment2_aspirin_virtual_lab.html',
  exp3_acetanilide: 'experiment3_acetanilide_virtual_lab.html',
  exp4_ethanol: 'experiment4_ethanol_virtual_lab.html',
  exp5_benzoic_acid: 'experiment5_benzoic_acid_virtual_lab.html',
  exp6_benzocaine: 'experiment6_benzocaine_virtual_lab.html',
  exp7_paracetamol: 'experiment7_paracetamol_virtual_lab.html',
};

const EXP_SHORT_LABELS: Record<ExperimentId, string> = {
  exp1_separation_tlc: 'Exp. 1: Separation & TLC',
  exp2_aspirin: 'Exp. 2: Aspirin & FeCl₃',
  exp3_acetanilide: 'Exp. 3: Acetanilide',
  exp4_ethanol: 'Exp. 4: Ethanol Fermentation',
  exp5_benzoic_acid: 'Exp. 5: Benzoic Acid',
  exp6_benzocaine: 'Exp. 6: Benzocaine',
  exp7_paracetamol: 'Exp. 7: Paracetamol',
};

const EXP_PREFIXES: Record<ExperimentId, string> = {
  exp1_separation_tlc: 'EXP1',
  exp2_aspirin: 'ASP2',
  exp3_acetanilide: 'ACET',
  exp4_ethanol: 'ETOH',
  exp5_benzoic_acid: 'BENZ',
  exp6_benzocaine: 'BNZ6',
  exp7_paracetamol: 'PCM7',
};

const VALID_MODES = ['guided', 'graded'] as const;
export type LabMode = (typeof VALID_MODES)[number];

const VALID_STATUSES = ['in_progress', 'completed', 'locked'] as const;
export type AttemptStatus = (typeof VALID_STATUSES)[number];

const VALID_LOG_EVENTS = ['opened', 'progress_saved', 'graded_locked'] as const;
export type SimulatorEventType = (typeof VALID_LOG_EVENTS)[number];

const LIMITS = {
  uid: { min: 1, max: 128, pattern: /^[a-zA-Z0-9_\-]+$/ },
  email: { min: 3, max: 254 },
  fullName: { min: 2, max: 120 },
  studentNumber: { min: 3, max: 40, pattern: /^[a-zA-Z0-9\- ]+$/ },
  courseSection: { min: 2, max: 60 },
  campus: { min: 2, max: 80 },
  programTrack: { min: 4, max: 60 },
  attemptId: { min: 3, max: 64, pattern: /^[a-zA-Z0-9_\-]+$/ },
  datasetCode: { min: 4, max: 32, pattern: /^[A-Z0-9\-]+$/ },
  checksum: { max: 32, pattern: /^(|CHK-[A-Z0-9]{4}-[A-Z0-9]{4})$/ },
  lockedChecksum: /^CHK-[A-Z0-9]{4}-[A-Z0-9]{4}$/,
} as const;

export interface UserAccountProfile {
  uid: string;
  email: string;
  fullName: string;
  studentNumber: string;
  courseSection: string;
  campus: string;
  programTrack: ProgramTrack;
}

export interface InstructorRoleRecord {
  uid: string;
  email: string;
  fullName: string;
  assignedSections: string;
}

export interface LabConfigRecord {
  experimentId: ExperimentId;
  gradedEnabled: boolean;
  deadlineIso: string;
  maxGradedAttempts: number;
  timeLimitMinutes: number;
  updatedBy: string;
}

export interface LabAttemptRecord {
  attemptId: string;
  userId: string;
  experimentId: ExperimentId;
  experimentTitle: string;
  mode: LabMode;
  status: AttemptStatus;
  datasetCode: string;
  checksum: string;
  progressPercent: number;
  proceduralScore: number;
  safetyScore: number;
  overallScore: number;
  elapsedSeconds: number;
  sectionSummary: Record<string, string | number | boolean>;
  stateSnapshot?: Record<string, string | number | boolean>;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LabSyncInput {
  attemptId?: string;
  experimentId: ExperimentId;
  experimentTitle: string;
  mode: LabMode;
  status?: AttemptStatus;
  locked?: boolean;
  datasetCode: string;
  checksum?: string;
  progressPercent: number;
  proceduralScore: number;
  safetyScore: number;
  overallScore?: number;
  yieldPercent?: number;
  elapsedSeconds?: number;
  sectionSummary?: Record<string, string | number | boolean>;
  stateSnapshot?: Record<string, string | number | boolean>;
  deductions?: string[];
}

export interface SimulatorLogRecord {
  logId: string;
  userId: string;
  userEmail: string;
  studentName: string;
  studentNumber: string;
  courseSection: string;
  experimentId: ExperimentId;
  experimentTitle: string;
  eventType: SimulatorEventType;
  mode: LabMode;
  datasetCode: string;
  progressPercent: number;
  overallScore: number;
  checksum: string;
  elapsedSeconds: number;
  deductions: string[];
  createdAtMs: number;
}

export interface SimulatorLogInput {
  experimentId: ExperimentId;
  experimentTitle: string;
  eventType: string;
  mode: LabMode;
  datasetCode: string;
  progressPercent: number;
  overallScore?: number;
  proceduralScore?: number;
  safetyScore?: number;
  checksum?: string;
  elapsedSeconds?: number;
  deductions?: string[];
}

interface AccountFormInput {
  fullName: string;
  studentNumber: string;
  courseSection: string;
  campus: string;
  programTrack: string;
}

type AuthReadyListener = (state: {
  user: User | null;
  profile: UserAccountProfile | null;
  isAdmin: boolean;
  isInstructor: boolean;
}) => void;

let currentUser: User | null = null;
let currentProfile: UserAccountProfile | null = null;
let currentInstructor: InstructorRoleRecord | null = null;
let currentAttempts: LabAttemptRecord[] = [];
let adminLogsCache: SimulatorLogRecord[] = [];
let instructorsCache: InstructorRoleRecord[] = [];
let labConfigsCache: Record<string, LabConfigRecord> = {};
let authResolved = false;
const authReadyListeners = new Set<AuthReadyListener>();

let authMode: 'signup' | 'signin' = 'signup';
let pendingDeleteConfirm = false;
let isBusy = false;

function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function isAdminUser(user: User | null = currentUser): boolean {
  return Boolean(
    user &&
      user.email &&
      user.email.toLowerCase() === ADMIN_EMAIL &&
      user.emailVerified === true
  );
}

function isInstructorOrAdmin(): boolean {
  return isAdminUser() || Boolean(currentUser?.emailVerified && currentInstructor);
}

function clampInt(val: unknown, min: number, max: number): number {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .slice(0, 64);
  if (cleaned.length >= 3 && LIMITS.attemptId.pattern.test(cleaned)) {
    return cleaned;
  }
  const suffix = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `${fallbackPrefix}-${Date.now().toString(36).toUpperCase()}-${suffix}`.slice(0, 64);
}

function sanitizeDatasetCode(raw: string, fallbackPrefix: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\-]/g, '-')
    .slice(0, 32);
  if (cleaned.length >= 4 && LIMITS.datasetCode.pattern.test(cleaned)) {
    return cleaned;
  }
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${fallbackPrefix}-2026-${num}`;
}

function sanitizeFlatMap(
  raw: Record<string, unknown> | undefined,
  maxKeys: number
): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string | number | boolean> = {};
  const entries = Object.entries(raw).slice(0, maxKeys);
  for (const [k, v] of entries) {
    const key = String(k).trim().slice(0, 40);
    if (!key) continue;
    if (typeof v === 'string') out[key] = v.slice(0, 120);
    else if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    else if (typeof v === 'boolean') out[key] = v;
  }
  return out;
}

function sanitizeDeductions(raw?: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 10)
    .map((item) => String(item ?? '').trim().slice(0, 120))
    .filter((s) => s.length > 0);
}

function normalizeEventType(raw: string): SimulatorEventType {
  if (raw === 'opened' || raw === 'progress_saved' || raw === 'graded_locked') {
    return raw;
  }
  return 'progress_saved';
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function formatDateTime(ms: number): string {
  try {
    return new Date(ms).toLocaleString('en-PH', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ms).toISOString();
  }
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setBanner(kind: 'error' | 'success' | 'info' | 'none', message = ''): void {
  const box = byId('acct-feedback');
  if (!box) return;
  if (kind === 'none' || !message) {
    box.className = 'acct-feedback hidden';
    box.textContent = '';
    return;
  }
  box.className = `acct-feedback acct-feedback-${kind}`;
  box.textContent = message;
}

function setBusy(busy: boolean, buttonLabel?: string): void {
  isBusy = busy;
  const googleBtn = byId<HTMLButtonElement>('btn-acct-google');
  const saveBtn = byId<HTMLButtonElement>('btn-acct-save');
  const signOutBtn = byId<HTMLButtonElement>('btn-acct-signout-setup');
  const deleteBtn = byId<HTMLButtonElement>('btn-acct-delete');

  if (googleBtn) {
    googleBtn.disabled = busy;
    if (busy && buttonLabel) {
      const span = googleBtn.querySelector('[data-google-label]');
      if (span) span.textContent = buttonLabel;
    } else {
      updateAuthModeUI();
    }
  }
  if (saveBtn) {
    saveBtn.disabled = busy;
    saveBtn.textContent = busy
      ? 'Saving account...'
      : currentProfile
        ? 'Save Account Changes'
        : 'Create Account';
  }
  if (signOutBtn) signOutBtn.disabled = busy;
  if (deleteBtn) deleteBtn.disabled = busy;
}

function validateAndSanitizeInput(input: AccountFormInput):
  | { ok: true; data: Omit<UserAccountProfile, 'uid' | 'email'> }
  | { ok: false; error: string } {
  const fullName = input.fullName.trim().slice(0, LIMITS.fullName.max);
  const studentNumber = input.studentNumber.trim().slice(0, LIMITS.studentNumber.max);
  const courseSection = input.courseSection.trim().slice(0, LIMITS.courseSection.max);
  const campus = input.campus.trim().slice(0, LIMITS.campus.max);
  const programTrack = input.programTrack.trim();

  if (fullName.length < LIMITS.fullName.min || fullName.length > LIMITS.fullName.max) {
    return {
      ok: false,
      error: `Full name must be between ${LIMITS.fullName.min} and ${LIMITS.fullName.max} characters.`,
    };
  }
  if (
    studentNumber.length < LIMITS.studentNumber.min ||
    studentNumber.length > LIMITS.studentNumber.max ||
    !LIMITS.studentNumber.pattern.test(studentNumber)
  ) {
    return {
      ok: false,
      error: 'Student / ID number must be 3–40 characters using only letters, numbers, spaces, or hyphens.',
    };
  }
  if (
    courseSection.length < LIMITS.courseSection.min ||
    courseSection.length > LIMITS.courseSection.max
  ) {
    return {
      ok: false,
      error: `Course / Year / Section must be between ${LIMITS.courseSection.min} and ${LIMITS.courseSection.max} characters.`,
    };
  }
  if (campus.length < LIMITS.campus.min || campus.length > LIMITS.campus.max) {
    return { ok: false, error: 'Please select or enter your NU campus.' };
  }
  if (!PROGRAM_TRACKS.includes(programTrack as ProgramTrack)) {
    return { ok: false, error: 'Please select a valid pharmacy chemistry course track.' };
  }

  return {
    ok: true,
    data: {
      fullName,
      studentNumber,
      courseSection,
      campus,
      programTrack: programTrack as ProgramTrack,
    },
  };
}

async function fetchUserProfile(uid: string): Promise<UserAccountProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const raw = snap.data();
    return {
      uid: String(raw.uid ?? uid),
      email: String(raw.email ?? ''),
      fullName: String(raw.fullName ?? ''),
      studentNumber: String(raw.studentNumber ?? ''),
      courseSection: String(raw.courseSection ?? ''),
      campus: String(raw.campus ?? 'NU Manila'),
      programTrack: PROGRAM_TRACKS.includes(raw.programTrack)
        ? raw.programTrack
        : 'Both Courses',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function fetchInstructorRole(uid: string): Promise<InstructorRoleRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'instructors', uid));
    if (!snap.exists()) return null;
    const raw = snap.data();
    return {
      uid: String(raw.uid ?? uid),
      email: String(raw.email ?? ''),
      fullName: String(raw.fullName ?? 'Faculty Instructor'),
      assignedSections: String(raw.assignedSections ?? 'ALL'),
    };
  } catch {
    return null;
  }
}

async function createUserProfile(
  user: User,
  data: Omit<UserAccountProfile, 'uid' | 'email'>
): Promise<UserAccountProfile> {
  const path = `users/${user.uid}`;
  if (!LIMITS.uid.pattern.test(user.uid) || user.uid.length > LIMITS.uid.max) {
    throw new Error('Invalid user identifier.');
  }
  const email = (user.email || '').trim().slice(0, LIMITS.email.max);
  if (email.length < LIMITS.email.min) {
    throw new Error('Your Google account does not expose a verified email address.');
  }

  const payload = {
    uid: user.uid,
    email,
    fullName: data.fullName,
    studentNumber: data.studentNumber,
    courseSection: data.courseSection,
    campus: data.campus,
    programTrack: data.programTrack,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', user.uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return { uid: user.uid, email, ...data };
}

async function updateUserProfile(
  user: User,
  data: Omit<UserAccountProfile, 'uid' | 'email'>
): Promise<UserAccountProfile> {
  const path = `users/${user.uid}`;
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      fullName: data.fullName,
      studentNumber: data.studentNumber,
      courseSection: data.courseSection,
      campus: data.campus,
      programTrack: data.programTrack,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return {
    uid: user.uid,
    email: user.email || currentProfile?.email || '',
    ...data,
  };
}

async function deleteUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const attemptsQ = query(
      collection(db, 'users', user.uid, 'labAttempts'),
      where('userId', '==', user.uid)
    );
    const snap = await getDocs(attemptsQ);
    const deletes: Promise<void>[] = [];
    snap.forEach((docSnap) => {
      if (docSnap.data().status !== 'locked') {
        deletes.push(deleteDoc(docSnap.ref));
      }
    });
    if (deletes.length > 0) {
      await Promise.allSettled(deletes);
    }
    await deleteDoc(doc(db, 'users', user.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =========================================================================
// LAB ATTEMPTS & CROSS-DEVICE CLOUD RESUME (/users/{userId}/labAttempts)
// =========================================================================

export async function loadLabAttempts(): Promise<LabAttemptRecord[]> {
  if (!currentUser) return [];
  const path = `users/${currentUser.uid}/labAttempts`;
  try {
    const q = query(
      collection(db, 'users', currentUser.uid, 'labAttempts'),
      where('userId', '==', currentUser.uid)
    );
    const snap = await getDocs(q);
    const list: LabAttemptRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      list.push({
        attemptId: String(d.attemptId ?? docSnap.id),
        userId: String(d.userId ?? currentUser!.uid),
        experimentId: normalizeExperimentId(d.experimentId),
        experimentTitle: String(d.experimentTitle ?? 'Virtual Lab Experiment'),
        mode: (VALID_MODES.includes(d.mode) ? d.mode : 'guided') as LabMode,
        status: (VALID_STATUSES.includes(d.status) ? d.status : 'in_progress') as AttemptStatus,
        datasetCode: String(d.datasetCode ?? docSnap.id),
        checksum: String(d.checksum ?? ''),
        progressPercent: clampInt(d.progressPercent, 0, 100),
        proceduralScore: clampInt(d.proceduralScore, 0, 100),
        safetyScore: clampInt(d.safetyScore, 0, 100),
        overallScore: clampInt(d.overallScore, 0, 100),
        elapsedSeconds: clampInt(d.elapsedSeconds, 0, 86400),
        sectionSummary: sanitizeFlatMap(d.sectionSummary, 18),
        stateSnapshot: d.stateSnapshot ? sanitizeFlatMap(d.stateSnapshot, 40) : undefined,
        createdAtMs: tsToMs(d.createdAt),
        updatedAtMs: tsToMs(d.updatedAt),
      });
    });
    list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    currentAttempts = list;
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadLatestSnapshot(
  experimentId: ExperimentId
): Promise<LabAttemptRecord | null> {
  if (!currentUser) return null;
  const path = `users/${currentUser.uid}/labAttempts`;
  try {
    const q = query(
      collection(db, 'users', currentUser.uid, 'labAttempts'),
      where('userId', '==', currentUser.uid),
      where('experimentId', '==', experimentId),
      orderBy('updatedAt', 'desc'),
      limit(10)
    );
    const snap = await getDocs(q);
    const list: LabAttemptRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      list.push({
        attemptId: String(d.attemptId ?? docSnap.id),
        userId: String(d.userId ?? currentUser!.uid),
        experimentId: normalizeExperimentId(d.experimentId),
        experimentTitle: String(d.experimentTitle ?? 'Virtual Lab Experiment'),
        mode: (VALID_MODES.includes(d.mode) ? d.mode : 'guided') as LabMode,
        status: (VALID_STATUSES.includes(d.status) ? d.status : 'in_progress') as AttemptStatus,
        datasetCode: String(d.datasetCode ?? docSnap.id),
        checksum: String(d.checksum ?? ''),
        progressPercent: clampInt(d.progressPercent, 0, 100),
        proceduralScore: clampInt(d.proceduralScore, 0, 100),
        safetyScore: clampInt(d.safetyScore, 0, 100),
        overallScore: clampInt(d.overallScore, 0, 100),
        elapsedSeconds: clampInt(d.elapsedSeconds, 0, 86400),
        sectionSummary: sanitizeFlatMap(d.sectionSummary, 18),
        stateSnapshot: d.stateSnapshot ? sanitizeFlatMap(d.stateSnapshot, 40) : undefined,
        createdAtMs: tsToMs(d.createdAt),
        updatedAtMs: tsToMs(d.updatedAt),
      });
    });
    const match = list.find((a) => Boolean(a.stateSnapshot));
    return match || list[0] || null;
  } catch (err) {
    // Fallback if composite index has not yet been deployed in Firestore
    console.warn(`Indexed loadLatestSnapshot fallback for ${path}:`, err);
    const attempts = await loadLabAttempts();
    const match = attempts.find((a) => a.experimentId === experimentId && a.stateSnapshot);
    return match || attempts.find((a) => a.experimentId === experimentId) || null;
  }
}

export async function logSimulatorEvent(
  input: SimulatorLogInput
): Promise<{ ok: boolean; reason?: string }> {
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    return { ok: false, reason: 'not_signed_in' };
  }
  const experimentId: ExperimentId = VALID_EXPERIMENTS.includes(input.experimentId)
    ? input.experimentId
    : 'exp1_separation_tlc';
  const mode: LabMode = VALID_MODES.includes(input.mode) ? input.mode : 'guided';
  const eventType: SimulatorEventType = normalizeEventType(input.eventType);
  const prefix = EXP_PREFIXES[experimentId] || 'LAB';

  const logId = sanitizeId(
    `LOG-${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    'LOG'
  );
  const path = `simulatorLogs/${logId}`;

  const rawName = (
    currentProfile?.fullName ||
    currentUser.displayName ||
    currentUser.email.split('@')[0] ||
    'Student'
  )
    .trim()
    .slice(0, 120);
  const studentName = rawName.length >= 2 ? rawName : 'NU Student';

  const computedOverall =
    typeof input.overallScore === 'number'
      ? input.overallScore
      : Math.round(
          ((typeof input.proceduralScore === 'number' ? input.proceduralScore : 100) +
            (typeof input.safetyScore === 'number' ? input.safetyScore : 100)) /
            2
        );

  const rawChecksum = String(input.checksum || '').trim().toUpperCase();
  const validChecksum = LIMITS.checksum.pattern.test(rawChecksum) ? rawChecksum : '';

  const rawTitle = String(input.experimentTitle || 'Virtual Lab Experiment').trim().slice(0, 140);
  const safeTitle = rawTitle.length >= 4 ? rawTitle : 'Virtual Lab Experiment';

  const payload = {
    logId,
    userId: currentUser.uid,
    userEmail: currentUser.email.trim().slice(0, 254),
    studentName,
    studentNumber: (currentProfile?.studentNumber || '').trim().slice(0, 40),
    courseSection: (currentProfile?.courseSection || '').trim().slice(0, 60),
    experimentId,
    experimentTitle: safeTitle,
    eventType,
    mode,
    datasetCode: sanitizeDatasetCode(input.datasetCode, prefix),
    progressPercent: clampInt(input.progressPercent, 0, 100),
    overallScore: clampInt(computedOverall, 0, 100),
    checksum: validChecksum,
    elapsedSeconds: clampInt(input.elapsedSeconds ?? 0, 0, 86400),
    deductions: sanitizeDeductions(input.deductions),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'simulatorLogs', logId), payload);
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

const OFFLINE_QUEUE_KEY = 'nu_pharmlab_offline_sync_queue_v1';
const NON_RETRYABLE_FIRESTORE_CODES = new Set([
  'permission-denied',
  'invalid-argument',
  'failed-precondition',
  'unauthenticated',
  'not-found',
]);
type QueuedLabSyncInput = LabSyncInput & { _retries?: number };
let adminLogsCursor: QueryDocumentSnapshot<DocumentData> | null = null;
let adminLogsHasMore = false;
const saveInFlight = new Set<string>();

function isPermanentFirestoreError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  if (NON_RETRYABLE_FIRESTORE_CODES.has(code)) return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return msg.includes('permission-denied') || msg.includes('missing or insufficient permissions') || msg.includes('invalid-argument');
}

function queueOfflineSync(input: LabSyncInput): void {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    const list: QueuedLabSyncInput[] = raw ? JSON.parse(raw) : [];
    const key = `${input.experimentId}:${input.mode}:${input.datasetCode}`;
    const existing = list.find((it) => `${it.experimentId}:${it.mode}:${it.datasetCode}` === key);
    const retries = typeof existing?._retries === 'number' ? existing._retries : 0;
    const filtered = list.filter((it) => `${it.experimentId}:${it.mode}:${it.datasetCode}` !== key);
    filtered.push({ ...input, _retries: retries });
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(filtered.slice(-25)));
  } catch {
    // ignore storage quota errors
  }
}

export async function flushOfflineSyncQueue(): Promise<number> {
  if (!navigator.onLine || !currentUser?.emailVerified || !currentProfile) return 0;
  let flushed = 0;
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return 0;
    const list: QueuedLabSyncInput[] = JSON.parse(raw);
    if (!Array.isArray(list) || list.length === 0) return 0;
    const remaining: QueuedLabSyncInput[] = [];
    for (const item of list) {
      const retries = typeof item._retries === 'number' ? item._retries : 0;
      if (retries >= 5) continue;
      try {
        const res = await saveLabProgress(item);
        if (res.ok) flushed += 1;
        else if (res.reason === 'offline_queued') remaining.push({ ...item, _retries: retries + 1 });
      } catch (err) {
        if (!isPermanentFirestoreError(err) && retries + 1 < 5) {
          remaining.push({ ...item, _retries: retries + 1 });
        }
      }
    }
    if (remaining.length > 0) {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
    } else {
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
    }
  } catch {
    // ignore malformed queue
  }
  return flushed;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void flushOfflineSyncQueue();
  });
}

export async function saveLabProgress(
  input: LabSyncInput
): Promise<{ ok: boolean; reason?: string; message?: string; attemptId?: string }> {
  if (!currentUser) {
    return {
      ok: false,
      reason: 'not_signed_in',
      message: 'Sign in or create an account on the portal to sync your lab progress to Firebase.',
    };
  }
  if (!currentUser.emailVerified) {
    return {
      ok: false,
      reason: 'unverified_email',
      message: 'A verified Google account is required to save lab attempts.',
    };
  }
  if (!currentProfile) {
    return {
      ok: false,
      reason: 'no_profile',
      message: 'Complete your NU Pharmacy student profile on the portal before cloud-saving lab progress.',
    };
  }

  const experimentId: ExperimentId = VALID_EXPERIMENTS.includes(input.experimentId)
    ? input.experimentId
    : 'exp1_separation_tlc';
  const prefix = EXP_PREFIXES[experimentId] || 'LAB';
  const mode: LabMode = VALID_MODES.includes(input.mode) ? input.mode : 'guided';
  const status: AttemptStatus = input.locked
    ? 'locked'
    : VALID_STATUSES.includes(input.status as AttemptStatus)
      ? (input.status as AttemptStatus)
      : input.progressPercent >= 100
        ? 'completed'
        : 'in_progress';
  const datasetCode = sanitizeDatasetCode(input.datasetCode, prefix);
  // Scope graded attempts under a distinct attemptId even if caller passed an explicit attemptId (#28)
  const rawRequestedId = input.attemptId ? sanitizeId(input.attemptId, prefix) : '';
  const defaultAttemptId =
    mode === 'graded' ? `${prefix}-GRADED-${datasetCode}` : `${prefix}-${datasetCode}`;
  let attemptId = rawRequestedId
    ? (mode === 'graded' && !rawRequestedId.includes('-GRADED-')
        ? sanitizeId(`${rawRequestedId}-GRADED`, prefix)
        : rawRequestedId)
    : defaultAttemptId;
  const checksum = String(input.checksum || '').trim().toUpperCase();

  if (status === 'locked' && !LIMITS.lockedChecksum.test(checksum)) {
    return {
      ok: false,
      reason: 'invalid_checksum',
      message: 'A valid CHK-XXXX-XXXX verification checksum is required to lock a graded attempt.',
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    queueOfflineSync(input);
    return {
      ok: false,
      reason: 'offline_queued',
      attemptId,
      message: 'Saved offline — will auto-sync to your NU Firebase account when reconnected.',
    };
  }

  const lockKey = `${currentUser.uid}:${attemptId}`;
  if (saveInFlight.has(lockKey) && status !== 'locked') {
    return { ok: true, attemptId, message: 'Sync already in progress.' };
  }
  saveInFlight.add(lockKey);

  try {
    const validChecksum = LIMITS.checksum.pattern.test(checksum) ? checksum : '';
    const rawExpTitle = String(input.experimentTitle || 'Virtual Lab Experiment').trim().slice(0, 140);
    const experimentTitle = rawExpTitle.length >= 4 ? rawExpTitle : 'Virtual Lab Experiment';
    const progressPercent = clampInt(input.progressPercent, 0, 100);
    const proceduralScore = clampInt(input.proceduralScore, 0, 100);
    const safetyScore = clampInt(input.safetyScore, 0, 100);
    const overallScore = clampInt(
      typeof input.overallScore === 'number'
        ? input.overallScore
        : Math.round((proceduralScore + safetyScore) / 2),
      0,
      100
    );
    const elapsedSeconds = clampInt(input.elapsedSeconds ?? 0, 0, 86400);
    const sectionSummary = sanitizeFlatMap(
      input.sectionSummary || (typeof input.yieldPercent === 'number' ? { yieldPercent: input.yieldPercent } : {}),
      18
    );
    const hasSnapshotInput = input.stateSnapshot !== undefined && input.stateSnapshot !== null;
    const stateSnapshot = sanitizeFlatMap(input.stateSnapshot, 40);

    let attemptRef = doc(db, 'users', currentUser.uid, 'labAttempts', attemptId);
    let path = `users/${currentUser.uid}/labAttempts/${attemptId}`;

    let existingSnap;
    try {
      existingSnap = await getDoc(attemptRef);
    } catch (error) {
      if (!isPermanentFirestoreError(error)) queueOfflineSync(input);
      handleFirestoreError(error, OperationType.GET, path);
    }

    // If an existing document has a different immutable mode (guided vs graded), fork to a mode-scoped ID
    if (existingSnap.exists() && existingSnap.data().mode && existingSnap.data().mode !== mode) {
      attemptId = sanitizeId(`${attemptId}-${mode.toUpperCase()}`, prefix);
      attemptRef = doc(db, 'users', currentUser.uid, 'labAttempts', attemptId);
      path = `users/${currentUser.uid}/labAttempts/${attemptId}`;
      try {
        existingSnap = await getDoc(attemptRef);
      } catch (error) {
        if (!isPermanentFirestoreError(error)) queueOfflineSync(input);
        handleFirestoreError(error, OperationType.GET, path);
      }
    }

    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      if (existingData.status === 'locked') {
        return {
          ok: false,
          reason: 'already_locked',
          message: 'This graded attempt is already locked and immutable. Start a New Dataset for another submission.',
        };
      }

      const updatePayload: Record<string, unknown> = {
        status,
        checksum: validChecksum,
        progressPercent,
        proceduralScore,
        safetyScore,
        overallScore,
        elapsedSeconds,
        sectionSummary,
        updatedAt: serverTimestamp(),
      };
      if (hasSnapshotInput) {
        updatePayload.stateSnapshot = stateSnapshot;
      }

      try {
        await updateDoc(attemptRef, updatePayload);
      } catch (error) {
        if (!isPermanentFirestoreError(error)) queueOfflineSync(input);
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    } else {
      try {
        await setDoc(attemptRef, {
          attemptId,
          userId: currentUser.uid,
          experimentId,
          experimentTitle,
          mode,
          status,
          datasetCode,
          checksum: validChecksum,
          progressPercent,
          proceduralScore,
          safetyScore,
          overallScore,
          elapsedSeconds,
          sectionSummary,
          stateSnapshot,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        if (!isPermanentFirestoreError(error)) queueOfflineSync(input);
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    }

    // Record append-only usage entry for faculty & admin console
    try {
      await logSimulatorEvent({
        experimentId,
        experimentTitle,
        eventType: status === 'locked' ? 'graded_locked' : 'progress_saved',
        mode,
        datasetCode,
        progressPercent,
        overallScore,
        checksum: status === 'locked' ? validChecksum : '',
        elapsedSeconds,
        deductions: input.deductions,
      });
    } catch (logErr) {
      console.warn('Simulator usage log write skipped:', logErr);
    }

    return {
      ok: true,
      attemptId,
      message:
        status === 'locked'
          ? 'Graded attempt locked and saved to your NU Firebase account.'
          : 'Lab progress synced to your NU Firebase account.',
    };
  } finally {
    saveInFlight.delete(lockKey);
  }
}

// =========================================================================
// LAB CONFIG POLICIES (/labConfigs/{experimentId}) (#14)
// =========================================================================

export async function getLabConfig(experimentId: ExperimentId): Promise<LabConfigRecord | null> {
  if (!currentUser || !VALID_EXPERIMENTS.includes(experimentId)) return null;
  try {
    const snap = await getDoc(doc(db, 'labConfigs', experimentId));
    if (!snap.exists()) return null;
    const d = snap.data();
    const rec: LabConfigRecord = {
      experimentId,
      gradedEnabled: d.gradedEnabled !== false,
      deadlineIso: String(d.deadlineIso ?? ''),
      maxGradedAttempts: clampInt(d.maxGradedAttempts ?? 0, 0, 20),
      timeLimitMinutes: clampInt(d.timeLimitMinutes ?? 0, 0, 480),
      updatedBy: String(d.updatedBy ?? ''),
    };
    labConfigsCache[experimentId] = rec;
    return rec;
  } catch {
    return null;
  }
}

export async function saveLabConfig(
  experimentId: ExperimentId,
  cfg: Omit<LabConfigRecord, 'experimentId' | 'updatedBy'>
): Promise<{ ok: boolean; error?: string }> {
  if (!isInstructorOrAdmin() || !currentUser?.email) {
    return { ok: false, error: 'Instructor or Admin authorization required.' };
  }
  const path = `labConfigs/${experimentId}`;
  const payload = {
    experimentId,
    gradedEnabled: Boolean(cfg.gradedEnabled),
    deadlineIso: String(cfg.deadlineIso || '').trim().slice(0, 40),
    maxGradedAttempts: clampInt(cfg.maxGradedAttempts, 0, 20),
    timeLimitMinutes: clampInt(cfg.timeLimitMinutes, 0, 480),
    updatedBy: currentUser.email.trim().slice(0, 254),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'labConfigs', experimentId), payload);
    labConfigsCache[experimentId] = {
      experimentId,
      gradedEnabled: payload.gradedEnabled,
      deadlineIso: payload.deadlineIso,
      maxGradedAttempts: payload.maxGradedAttempts,
      timeLimitMinutes: payload.timeLimitMinutes,
      updatedBy: payload.updatedBy,
    };
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =========================================================================
// MULTI-INSTRUCTOR MANAGEMENT (/instructors/{uid}) (#13, #33)
// =========================================================================

export async function listInstructors(): Promise<InstructorRoleRecord[]> {
  if (!isAdminUser()) return [];
  const path = 'instructors';
  try {
    const snap = await getDocs(collection(db, 'instructors'));
    const out: InstructorRoleRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      out.push({
        uid: String(d.uid ?? docSnap.id),
        email: String(d.email ?? ''),
        fullName: String(d.fullName ?? 'Instructor'),
        assignedSections: String(d.assignedSections ?? 'ALL'),
      });
    });
    instructorsCache = out;
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addInstructor(
  uid: string,
  email: string,
  fullName: string,
  assignedSections: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isAdminUser()) return { ok: false, error: 'Admin access required.' };
  const cleanUid = uid.trim();
  const cleanEmail = email.trim().slice(0, 254);
  const cleanName = fullName.trim().slice(0, 120);
  const cleanSec = (assignedSections.trim() || 'ALL').slice(0, 180);
  if (!LIMITS.uid.pattern.test(cleanUid) || cleanUid.length > 128) {
    return { ok: false, error: 'Invalid Firebase Auth UID format.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanName.length < 2) {
    return { ok: false, error: 'Enter a valid faculty name and email address.' };
  }
  const path = `instructors/${cleanUid}`;
  const ref = doc(db, 'instructors', cleanUid);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        email: cleanEmail,
        fullName: cleanName,
        assignedSections: cleanSec,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: cleanUid,
        email: cleanEmail,
        fullName: cleanName,
        assignedSections: cleanSec,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeInstructor(uid: string): Promise<void> {
  if (!isAdminUser()) return;
  const path = `instructors/${uid}`;
  try {
    await deleteDoc(doc(db, 'instructors', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =========================================================================
// FACULTY & ADMIN CONSOLE: LOGS, CHECKSUM LOOKUP, ANALYTICS & CANVAS CSV
// =========================================================================

function matchesInstructorSection(courseSection: string): boolean {
  if (isAdminUser() || !currentInstructor) return true;
  if (currentInstructor.assignedSections.toUpperCase() === 'ALL') return true;
  const allowed = currentInstructor.assignedSections
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) return true;
  const target = courseSection.trim().toLowerCase();
  return allowed.some((sec) => target === sec);
}

export async function loadAdminSimulatorLogs(options?: {
  append?: boolean;
  pageSize?: number;
  experimentId?: string;
  eventType?: string;
}): Promise<SimulatorLogRecord[]> {
  if (!isInstructorOrAdmin()) return [];
  const path = 'simulatorLogs';
  const pageSize = options?.pageSize ?? 200;
  const constraints: QueryConstraint[] = [];
  if (options?.experimentId && options.experimentId !== 'all' && VALID_EXPERIMENTS.includes(options.experimentId as ExperimentId)) {
    constraints.push(where('experimentId', '==', options.experimentId));
  }
  if (options?.eventType && options.eventType !== 'all' && VALID_LOG_EVENTS.includes(options.eventType as SimulatorEventType)) {
    constraints.push(where('eventType', '==', options.eventType));
  }
  constraints.push(orderBy('createdAt', 'desc'));
  if (options?.append && adminLogsCursor) {
    constraints.push(startAfter(adminLogsCursor));
  }
  constraints.push(limit(pageSize));

  try {
    const q = query(collection(db, 'simulatorLogs'), ...constraints);
    const snap = await getDocs(q);
    adminLogsCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : adminLogsCursor;
    adminLogsHasMore = snap.docs.length >= pageSize;

    let rows: SimulatorLogRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      rows.push({
        logId: String(d.logId ?? docSnap.id),
        userId: String(d.userId ?? ''),
        userEmail: String(d.userEmail ?? ''),
        studentName: String(d.studentName ?? 'Student'),
        studentNumber: String(d.studentNumber ?? ''),
        courseSection: String(d.courseSection ?? ''),
        experimentId: normalizeExperimentId(d.experimentId),
        experimentTitle: String(d.experimentTitle ?? 'Virtual Lab'),
        eventType: (VALID_LOG_EVENTS.includes(d.eventType) ? d.eventType : 'opened') as SimulatorEventType,
        mode: (VALID_MODES.includes(d.mode) ? d.mode : 'guided') as LabMode,
        datasetCode: String(d.datasetCode ?? ''),
        progressPercent: clampInt(d.progressPercent, 0, 100),
        overallScore: clampInt(d.overallScore, 0, 100),
        checksum: String(d.checksum ?? ''),
        elapsedSeconds: clampInt(d.elapsedSeconds ?? 0, 0, 86400),
        deductions: sanitizeDeductions(d.deductions),
        createdAtMs: tsToMs(d.createdAt),
      });
    });

    rows = rows.filter((r) => matchesInstructorSection(r.courseSection));
    adminLogsCache = options?.append ? [...adminLogsCache, ...rows] : rows;
    return adminLogsCache;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function verifyChecksum(rawCode: string): Promise<SimulatorLogRecord | null> {
  if (!isInstructorOrAdmin()) return null;
  const code = rawCode.trim().toUpperCase();
  if (!LIMITS.lockedChecksum.test(code)) return null;

  const localHit = adminLogsCache.find(
    (r) => r.checksum.toUpperCase() === code && r.eventType === 'graded_locked' && matchesInstructorSection(r.courseSection)
  );
  if (localHit) return localHit;

  const q = query(
    collection(db, 'simulatorLogs'),
    where('checksum', '==', code),
    where('eventType', '==', 'graded_locked'),
    limit(5)
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const docSnap = snap.docs.find((ds) => matchesInstructorSection(String(ds.data().courseSection ?? '')));
  if (!docSnap) return null;
  const d = docSnap.data();
  return {
    logId: String(d.logId ?? docSnap.id),
    userId: String(d.userId ?? ''),
    userEmail: String(d.userEmail ?? ''),
    studentName: String(d.studentName ?? 'Student'),
    studentNumber: String(d.studentNumber ?? ''),
    courseSection: String(d.courseSection ?? ''),
    experimentId: normalizeExperimentId(d.experimentId),
    experimentTitle: String(d.experimentTitle ?? 'Virtual Lab'),
    eventType: (VALID_LOG_EVENTS.includes(d.eventType) ? d.eventType : 'graded_locked') as SimulatorEventType,
    mode: (VALID_MODES.includes(d.mode) ? d.mode : 'graded') as LabMode,
    datasetCode: String(d.datasetCode ?? ''),
    progressPercent: clampInt(d.progressPercent, 0, 100),
    overallScore: clampInt(d.overallScore, 0, 100),
    checksum: String(d.checksum ?? code),
    elapsedSeconds: clampInt(d.elapsedSeconds ?? 0, 0, 86400),
    deductions: sanitizeDeductions(d.deductions),
    createdAtMs: tsToMs(d.createdAt),
  };
}

async function deleteAdminLogEntry(logId: string): Promise<void> {
  if (!isAdminUser()) return;
  const path = `simulatorLogs/${logId}`;
  try {
    await deleteDoc(doc(db, 'simulatorLogs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function getFilteredAdminLogs(): SimulatorLogRecord[] {
  const searchQ = (byId<HTMLInputElement>('admin-logs-search')?.value || '').trim().toLowerCase();
  const expFilter = byId<HTMLSelectElement>('admin-logs-exp-filter')?.value || 'all';
  const eventFilter = byId<HTMLSelectElement>('admin-logs-event-filter')?.value || 'all';
  const secFilter = byId<HTMLSelectElement>('admin-logs-section-filter')?.value || 'all';

  return adminLogsCache.filter((row) => {
    if (expFilter !== 'all' && row.experimentId !== expFilter) return false;
    if (eventFilter !== 'all' && row.eventType !== eventFilter) return false;
    if (secFilter !== 'all' && row.courseSection !== secFilter) return false;
    if (searchQ) {
      const hay = `${row.studentName} ${row.userEmail} ${row.studentNumber} ${row.courseSection} ${row.datasetCode} ${row.checksum} ${row.experimentTitle}`.toLowerCase();
      if (!hay.includes(searchQ)) return false;
    }
    return true;
  });
}

function renderAdminLogsTable(): void {
  const tbody = byId('admin-logs-tbody');
  const countEl = byId('admin-logs-count');
  const uniqueEl = byId('admin-logs-unique');
  const lockedEl = byId('admin-logs-locked');
  if (!tbody) return;

  // Populate dynamic section filter options
  const secSel = byId<HTMLSelectElement>('admin-logs-section-filter');
  if (secSel) {
    const sections = Array.from(new Set(adminLogsCache.map((r) => r.courseSection).filter(Boolean))).sort();
    const prev = secSel.value || 'all';
    secSel.innerHTML =
      `<option value="all">All Sections</option>` +
      sections.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    secSel.value = sections.includes(prev) ? prev : 'all';
  }

  const filtered = getFilteredAdminLogs();
  const uniqueUsers = new Set(filtered.map((r) => r.userId)).size;
  const gradedLocked = filtered.filter((r) => r.eventType === 'graded_locked').length;

  if (countEl) countEl.textContent = String(filtered.length);
  if (uniqueEl) uniqueEl.textContent = String(uniqueUsers);
  if (lockedEl) lockedEl.textContent = String(gradedLocked);

  const statusEl = byId('admin-logs-status');
  if (statusEl && adminLogsHasMore) {
    statusEl.className = 'acct-feedback acct-feedback-info';
    statusEl.innerHTML = `Showing latest ${adminLogsCache.length} loaded rows. Older logs exist — <button type="button" id="btn-load-more-logs" class="btn btn-outline" style="min-height:26px;padding:2px 9px;font-size:11.5px;margin-left:6px;">Load More (Next 200)</button>`;
    const loadBtn = byId<HTMLButtonElement>('btn-load-more-logs');
    loadBtn?.addEventListener('click', async () => {
      if (loadBtn.disabled) return;
      loadBtn.disabled = true;
      loadBtn.textContent = 'Loading...';
      try {
        const expFilter = byId<HTMLSelectElement>('admin-logs-exp-filter')?.value || 'all';
        const eventFilter = byId<HTMLSelectElement>('admin-logs-event-filter')?.value || 'all';
        await loadAdminSimulatorLogs({ append: true, experimentId: expFilter, eventType: eventFilter });
        renderAdminLogsTable();
        renderCohortAnalytics();
      } catch (err) {
        console.error(err);
        statusEl.className = 'acct-feedback acct-feedback-error';
        statusEl.textContent = 'Could not load older logs. Please check your connection and try again.';
      }
    });
  } else if (statusEl && !adminLogsHasMore && statusEl.textContent?.includes('Older logs exist')) {
    statusEl.className = 'acct-feedback acct-feedback-info hidden';
    statusEl.textContent = '';
  }

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="padding:1.25rem;text-align:center;color:#64748B;font-size:12.5px;">
          No simulator usage entries match your current filter.
        </td>
      </tr>
    `;
    return;
  }

  const eventLabel = (ev: SimulatorEventType): string => {
    if (ev === 'graded_locked') return 'Graded Locked';
    if (ev === 'progress_saved') return 'Progress Saved';
    return 'Opened Lab';
  };

  const canDelete = isAdminUser();
  tbody.innerHTML = filtered
    .map(
      (r) => `
      <tr>
        <td class="mono" style="white-space:nowrap;font-size:11.5px;color:#334155;">${escapeHtml(formatDateTime(r.createdAtMs))}</td>
        <td>
          <div style="font-weight:700;color:#0F172A;font-size:12.5px;">${escapeHtml(r.studentName)}</div>
          <div class="mono" style="font-size:11px;color:#64748B;">${escapeHtml(r.studentNumber || 'No ID')} · ${escapeHtml(r.courseSection || 'No Section')}</div>
        </td>
        <td class="mono" style="font-size:11.5px;color:#334155;">${escapeHtml(r.userEmail)}</td>
        <td>
          <div style="font-weight:600;color:#0F172A;font-size:12px;">${escapeHtml(EXP_SHORT_LABELS[r.experimentId] || r.experimentId)}</div>
          <div class="mono" style="font-size:11px;color:#64748B;">${escapeHtml(r.datasetCode)}${r.checksum ? ` · ${escapeHtml(r.checksum)}` : ''}</div>
        </td>
        <td style="font-size:12px;color:#334155;">
          <strong>${escapeHtml(eventLabel(r.eventType))}</strong>
          <span style="color:#64748B;"> · ${r.mode === 'graded' ? 'Graded' : 'Guided'}</span>
        </td>
        <td class="mono" style="white-space:nowrap;font-size:12px;text-align:right;font-variant-numeric:tabular-nums;">
          ${r.progressPercent}% · <strong>${r.overallScore}%</strong>
          ${canDelete ? `<button type="button" data-del-log="${escapeHtml(r.logId)}" title="Delete log entry" style="margin-left:6px;border:1px solid #FECACA;background:#FEF2F2;color:#991B1B;border-radius:4px;padding:1px 5px;font-size:10px;cursor:pointer;">✕</button>` : ''}
        </td>
      </tr>
    `
    )
    .join('');

  if (canDelete) {
    tbody.querySelectorAll<HTMLButtonElement>('[data-del-log]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const logId = btn.dataset.delLog || '';
        if (!logId || btn.disabled || !window.confirm('Delete this audit log entry permanently?')) return;
        btn.disabled = true;
        try {
          await deleteAdminLogEntry(logId);
          adminLogsCache = adminLogsCache.filter((row) => row.logId !== logId);
          renderAdminLogsTable();
          renderCohortAnalytics();
        } catch (err) {
          console.error(err);
          btn.disabled = false;
          if (statusEl) {
            statusEl.className = 'acct-feedback acct-feedback-error';
            statusEl.textContent = 'Could not delete audit log entry. Please check your permissions and connection.';
            statusEl.classList.remove('hidden');
          }
        }
      });
    });
  }
}

function deduplicateLatestAttempts(rows: SimulatorLogRecord[]): SimulatorLogRecord[] {
  const best = new Map<string, SimulatorLogRecord>();
  for (const r of rows) {
    const key = `${r.userId}:${r.experimentId}`;
    const prev = best.get(key);
    if (!prev) {
      best.set(key, r);
    } else if (r.eventType === 'graded_locked' && prev.eventType !== 'graded_locked') {
      best.set(key, r);
    } else if (r.eventType === prev.eventType && r.createdAtMs > prev.createdAtMs) {
      best.set(key, r);
    }
  }
  return Array.from(best.values());
}

function renderCohortAnalytics(): void {
  const box = byId('admin-analytics-container');
  if (!box) return;

  const filtered = getFilteredAdminLogs();
  if (filtered.length === 0) {
    box.innerHTML = `<p style="font-size:12.5px;color:#64748B;">No simulator telemetry matches your current filter.</p>`;
    return;
  }

  const deduped = deduplicateLatestAttempts(filtered);

  // Per-Experiment Averages (deduplicated per student attempt #30)
  const expCards = VALID_EXPERIMENTS.map((expId) => {
    const rows = deduped.filter((r) => r.experimentId === expId);
    const locked = rows.filter((r) => r.eventType === 'graded_locked');
    const avgScore = rows.length
      ? Math.round(rows.reduce((acc, r) => acc + r.overallScore, 0) / rows.length)
      : 0;
    const avgProg = rows.length
      ? Math.round(rows.reduce((acc, r) => acc + r.progressPercent, 0) / rows.length)
      : 0;
    return `
      <div style="border:1px solid #E2E8F0;border-radius:10px;padding:0.65rem 0.75rem;background:#F8FAFC;">
        <div style="font-size:11px;font-weight:800;color:#1E3A8A;">${escapeHtml(EXP_SHORT_LABELS[expId])}</div>
        <div style="font-size:1.15rem;font-weight:800;color:#0F172A;margin-top:3px;">${rows.length ? `${avgScore}% avg` : 'No data'}</div>
        <div style="font-size:11px;color:#64748B;">${rows.length} students · ${locked.length} locked · ${avgProg}% progress</div>
      </div>
    `;
  }).join('');

  // Deduplicated Common-Mistake Deduction Heatmap (1 count per unique student attempt + deduction)
  const mistakeCounts = new Map<string, number>();
  for (const r of deduped) {
    const uniqueDeds = Array.from(new Set(r.deductions));
    for (const d of uniqueDeds) {
      mistakeCounts.set(d, (mistakeCounts.get(d) || 0) + 1);
    }
  }
  const ranked = Array.from(mistakeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const maxCount = ranked.length ? ranked[0][1] : 1;

  const heatmapHtml =
    ranked.length === 0
      ? `<div style="padding:0.7rem;border-radius:8px;background:#ECFDF5;color:#065F46;font-size:12px;font-weight:700;">Zero technique or safety deductions logged across cohort!</div>`
      : ranked
          .map(([label, cnt]) => {
            const pct = Math.max(8, Math.round((cnt / maxCount) * 100));
            return `
              <div style="margin-bottom:0.55rem;">
                <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:700;color:#0F172A;margin-bottom:2px;">
                  <span>${escapeHtml(label)}</span>
                  <span class="mono" style="color:#B91C1C;">${cnt} student${cnt === 1 ? '' : 's'}</span>
                </div>
                <div style="height:8px;border-radius:999px;background:#FEE2E2;overflow:hidden;">
                  <div style="width:${pct}%;height:100%;background:#DC2626;border-radius:999px;"></div>
                </div>
              </div>
            `;
          })
          .join('');

  box.innerHTML = `
    <div style="font-size:12px;font-weight:800;color:#0F172A;margin-bottom:0.5rem;">Cohort Performance by Experiment (Deduplicated per Student)</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0.55rem;margin-bottom:1rem;">${expCards}</div>
    <div style="font-size:12px;font-weight:800;color:#0F172A;margin-bottom:0.5rem;">Top Procedural &amp; Safety Deduction Heatmap</div>
    <div>${heatmapHtml}</div>
  `;
}

function renderPolicyAndInstructorsUI(): void {
  const cfgList = byId('admin-policy-list');
  if (cfgList) {
    cfgList.innerHTML = VALID_EXPERIMENTS.map((expId) => {
      const c = labConfigsCache[expId] || {
        experimentId: expId,
        gradedEnabled: true,
        deadlineIso: '',
        maxGradedAttempts: 2,
        timeLimitMinutes: 15,
        updatedBy: '',
      };
      let localDt = '';
      if (c.deadlineIso) {
        const dt = new Date(c.deadlineIso);
        if (!Number.isNaN(dt.getTime())) {
          const pad = (n: number) => String(n).padStart(2, '0');
          localDt = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
        } else {
          localDt = c.deadlineIso.slice(0, 16);
        }
      }
      return `
        <div style="border:1px solid #E2E8F0;border-radius:10px;padding:0.7rem;margin-bottom:0.6rem;background:#F8FAFC;">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.45rem;">
            <strong style="font-size:12.5px;color:#0F172A;">${escapeHtml(EXP_SHORT_LABELS[expId])}</strong>
            <label style="font-size:11.5px;font-weight:700;color:#334155;display:inline-flex;align-items:center;gap:5px;">
              <input type="checkbox" id="cfg-graded-${expId}" ${c.gradedEnabled ? 'checked' : ''} /> Graded Mode Enabled
            </label>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:0.5rem;align-items:end;">
            <div>
              <label style="display:block;font-size:10.5px;font-weight:700;color:#64748B;">Deadline (Local)</label>
              <input type="datetime-local" id="cfg-dl-${expId}" value="${escapeHtml(localDt)}" style="width:100%;padding:5px;border:1px solid #CBD5E1;border-radius:6px;font-size:12px;" />
            </div>
            <div>
              <label style="display:block;font-size:10.5px;font-weight:700;color:#64748B;">Max Attempts</label>
              <input type="number" min="0" max="20" id="cfg-max-${expId}" value="${c.maxGradedAttempts}" style="width:100%;padding:5px;border:1px solid #CBD5E1;border-radius:6px;font-size:12px;" />
            </div>
            <div>
              <label style="display:block;font-size:10.5px;font-weight:700;color:#64748B;">Time Limit (min)</label>
              <input type="number" min="0" max="480" id="cfg-time-${expId}" value="${c.timeLimitMinutes}" style="width:100%;padding:5px;border:1px solid #CBD5E1;border-radius:6px;font-size:12px;" />
            </div>
            <button type="button" data-save-cfg="${expId}" class="btn btn-teal" style="min-height:32px;font-size:11.5px;">Save Policy</button>
          </div>
        </div>
      `;
    }).join('');

    cfgList.querySelectorAll<HTMLButtonElement>('[data-save-cfg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const expId = btn.dataset.saveCfg as ExperimentId;
        const gradedEnabled = Boolean(byId<HTMLInputElement>(`cfg-graded-${expId}`)?.checked);
        const rawDl = (byId<HTMLInputElement>(`cfg-dl-${expId}`)?.value || '').trim();
        let deadlineIso = '';
        if (rawDl) {
          const parsed = new Date(rawDl);
          const yr = parsed.getUTCFullYear();
          if (Number.isNaN(parsed.getTime()) || yr < 2000 || yr > 2100) {
            btn.textContent = 'Invalid Date';
            setTimeout(() => { btn.textContent = 'Save Policy'; }, 1800);
            return;
          }
          deadlineIso = parsed.toISOString();
        }
        const maxGradedAttempts = Number(byId<HTMLInputElement>(`cfg-max-${expId}`)?.value || 0);
        const timeLimitMinutes = Number(byId<HTMLInputElement>(`cfg-time-${expId}`)?.value || 15);
        btn.disabled = true;
        btn.textContent = 'Saving...';
        try {
          const res = await saveLabConfig(expId, {
            gradedEnabled,
            deadlineIso,
            maxGradedAttempts,
            timeLimitMinutes,
          });
          btn.textContent = res && res.ok === false ? 'Save Failed' : 'Saved ✓';
        } catch (err) {
          console.error(err);
          btn.textContent = 'Save Failed';
        } finally {
          setTimeout(() => {
            btn.disabled = false;
            btn.textContent = 'Save Policy';
          }, 1600);
        }
      });
    });
  }

  const instWrap = byId('admin-instructors-section');
  const instList = byId('admin-instructors-list');
  if (instWrap) instWrap.classList.toggle('hidden', !isAdminUser());
  if (instList && isAdminUser()) {
    if (instructorsCache.length === 0) {
      instList.innerHTML = `<div style="font-size:12px;color:#64748B;">No additional faculty instructors assigned yet. Add a colleague's Firebase Auth UID below.</div>`;
    } else {
      instList.innerHTML = instructorsCache
        .map(
          (ins) => `
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.5rem;padding:0.5rem 0.65rem;border:1px solid #E2E8F0;border-radius:8px;margin-bottom:0.4rem;background:#fff;">
            <div>
              <strong style="font-size:12px;color:#0F172A;">${escapeHtml(ins.fullName)}</strong>
              <span class="mono" style="font-size:11px;color:#64748B;"> (${escapeHtml(ins.email)}) · Sections: ${escapeHtml(ins.assignedSections)}</span>
            </div>
            <button type="button" data-del-inst="${escapeHtml(ins.uid)}" data-del-name="${escapeHtml(ins.fullName)}" class="btn btn-outline" style="min-height:28px;padding:2px 8px;font-size:11px;color:#B91C1C;border-color:#FECACA;">Remove</button>
          </div>
        `
        )
        .join('');
      instList.querySelectorAll<HTMLButtonElement>('[data-del-inst]').forEach((b) => {
        b.addEventListener('click', async () => {
          const uid = b.dataset.delInst || '';
          const nm = b.dataset.delName || uid;
          if (!uid || !window.confirm(`Remove faculty instructor access for ${nm}?`)) return;
          try {
            await removeInstructor(uid);
            await listInstructors();
            renderPolicyAndInstructorsUI();
          } catch (err) {
            console.error(err);
            const fb = byId('inst-feedback');
            if (fb) fb.textContent = 'Could not remove instructor. Please retry.';
          }
        });
      });
    }
  }
}

// Formula-injection safe CSV escaper (#24)
function csvEscapeSafe(v: unknown): string {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function downloadCsvFile(filename: string, csvContent: string): void {
  // Prepend UTF-8 BOM for clean Excel rendering of subscripts/Ñ (#24)
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportAdminLogsCsv(): void {
  if (!isInstructorOrAdmin()) return;
  const rows = getFilteredAdminLogs();
  if (rows.length === 0) {
    const statusEl = byId('admin-logs-status');
    if (statusEl) {
      statusEl.className = 'acct-feedback acct-feedback-info';
      statusEl.textContent = 'No rows match the active filter to export.';
    }
    return;
  }
  const headers = [
    'Timestamp',
    'Student Name',
    'Student Number',
    'Course Section',
    'Email',
    'Experiment ID',
    'Experiment Title',
    'Event Type',
    'Mode',
    'Dataset Code',
    'Checksum',
    'Progress %',
    'Overall Score %',
    'Deductions',
  ];
  const lines = [
    headers.map(csvEscapeSafe).join(','),
    ...rows.map((r) =>
      [
        new Date(r.createdAtMs).toISOString(),
        r.studentName,
        r.studentNumber,
        r.courseSection,
        r.userEmail,
        r.experimentId,
        r.experimentTitle,
        r.eventType,
        r.mode,
        r.datasetCode,
        r.checksum,
        r.progressPercent,
        r.overallScore,
        r.deductions.join(' | '),
      ]
        .map(csvEscapeSafe)
        .join(',')
    ),
  ];
  downloadCsvFile(
    `nu-pharmacy-simulator-usage-log-${new Date().toISOString().slice(0, 10)}.csv`,
    lines.join('\n')
  );
}

// Canvas LMS Ready Gradebook CSV strictly from graded_locked submissions (#23)
function exportCanvasGradebookCsv(): void {
  if (!isInstructorOrAdmin()) return;
  const secFilter = byId<HTMLSelectElement>('admin-logs-section-filter')?.value || 'all';
  const rows = adminLogsCache.filter(
    (r) =>
      r.mode === 'graded' &&
      r.eventType === 'graded_locked' &&
      (secFilter === 'all' || r.courseSection === secFilter)
  );

  if (rows.length === 0) {
    const statusEl = byId('admin-logs-status');
    if (statusEl) {
      statusEl.className = 'acct-feedback acct-feedback-info';
      statusEl.textContent = 'No locked Graded submissions found for Canvas Gradebook export in the current section.';
    }
    return;
  }

  const byStudent = new Map<
    string,
    {
      name: string;
      studentNumber: string;
      email: string;
      section: string;
      scores: Partial<Record<ExperimentId, { score: number; createdAtMs: number }>>;
    }
  >();

  for (const r of rows) {
    const key = r.userId || r.userEmail;
    if (!byStudent.has(key)) {
      byStudent.set(key, {
        name: r.studentName,
        studentNumber: r.studentNumber,
        email: r.userEmail,
        section: r.courseSection || 'Unassigned',
        scores: {},
      });
    }
    const stu = byStudent.get(key)!;
    const prev = stu.scores[r.experimentId];
    // Keep highest locked graded score; break ties by newest submission timestamp
    if (!prev || r.overallScore > prev.score || (r.overallScore === prev.score && r.createdAtMs > prev.createdAtMs)) {
      stu.scores[r.experimentId] = { score: r.overallScore, createdAtMs: r.createdAtMs };
    }
  }

  const sortedStudents = Array.from(byStudent.values()).sort((a, b) =>
    `${a.section} ${a.name}`.localeCompare(`${b.section} ${b.name}`)
  );

  const headers = [
    'Student',
    'ID',
    'SIS User ID',
    'SIS Login ID',
    'Section',
    'Exp 1: Separation & TLC (100)',
    'Exp 2: Aspirin & FeCl3 (100)',
    'Exp 3: Acetanilide (100)',
    'Exp 4: Ethanol Fermentation (100)',
    'Exp 5: Benzoic Acid (100)',
    'Exp 6: Benzocaine (100)',
    'Exp 7: Paracetamol (100)',
  ];
  const pointsPossibleRow = [
    '    Points Possible',
    '',
    '',
    '',
    '',
    '100',
    '100',
    '100',
    '100',
    '100',
    '100',
    '100',
  ];
  const lines = [
    headers.map(csvEscapeSafe).join(','),
    pointsPossibleRow.map(csvEscapeSafe).join(','),
    ...sortedStudents.map((s) =>
      [
        s.name,
        s.studentNumber,
        s.studentNumber,
        s.email,
        s.section,
        s.scores.exp1_separation_tlc?.score ?? '',
        s.scores.exp2_aspirin?.score ?? '',
        s.scores.exp3_acetanilide?.score ?? '',
        s.scores.exp4_ethanol?.score ?? '',
        s.scores.exp5_benzoic_acid?.score ?? '',
        s.scores.exp6_benzocaine?.score ?? '',
        s.scores.exp7_paracetamol?.score ?? '',
      ]
        .map(csvEscapeSafe)
        .join(',')
    ),
  ];

  downloadCsvFile(
    `nu-pharmacy-canvas-gradebook-${secFilter === 'all' ? 'all-sections' : secFilter.replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`,
    lines.join('\n')
  );
}

function switchAdminTab(tabName: string): void {
  document.querySelectorAll<HTMLButtonElement>('[data-admin-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.adminTab === tabName);
  });
  ['logs', 'analytics', 'checksum', 'policies'].forEach((t) => {
    byId(`admin-panel-${t}`)?.classList.toggle('hidden', t !== tabName);
  });
  if (tabName === 'analytics') renderCohortAnalytics();
  if (tabName === 'policies') renderPolicyAndInstructorsUI();
}

async function openAdminLogsModal(): Promise<void> {
  if (!isInstructorOrAdmin()) return;
  const modal = byId('modal-admin-logs');
  const statusEl = byId('admin-logs-status');
  if (!modal) return;
  modal.classList.remove('hidden');
  if (statusEl) {
    statusEl.textContent = 'Loading faculty telemetry, configs & analytics...';
    statusEl.classList.remove('hidden');
  }
  try {
    const expFilter = byId<HTMLSelectElement>('admin-logs-exp-filter')?.value || 'all';
    const evFilter = byId<HTMLSelectElement>('admin-logs-event-filter')?.value || 'all';
    await loadAdminSimulatorLogs({ append: false, experimentId: expFilter, eventType: evFilter });
    await Promise.all(VALID_EXPERIMENTS.map((id) => getLabConfig(id)));
    if (isAdminUser()) {
      await listInstructors();
    }
    if (statusEl) statusEl.classList.add('hidden');
    renderAdminLogsTable();
    renderCohortAnalytics();
    renderPolicyAndInstructorsUI();
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = 'Could not load faculty console data. Please check your connection.';
      statusEl.classList.remove('hidden');
    }
    console.error(err);
  }
}

// =========================================================================
// PORTAL PROGRESS & LAB ATTEMPT HISTORY RENDERING
// =========================================================================

function renderPortalLabProgress(): void {
  for (const expId of VALID_EXPERIMENTS) {
    const slot = byId(`card-progress-${expId}`);
    if (!slot) continue;
    if (!currentUser || !currentProfile) {
      slot.classList.add('hidden');
      slot.textContent = '';
      continue;
    }

    const expAttempts = currentAttempts.filter((a) => a.experimentId === expId);
    if (expAttempts.length === 0) {
      slot.classList.remove('hidden');
      slot.innerHTML = `<span style="color:#64748B;">Account Sync Ready · No saved attempts yet</span>`;
      continue;
    }

    const latest = expAttempts[0];
    const gradedLocked = expAttempts
      .filter((a) => a.mode === 'graded' && a.status === 'locked')
      .sort((a, b) => b.overallScore - a.overallScore);
    const bestGraded = gradedLocked[0];

    const parts: string[] = [
      `Latest: ${latest.progressPercent}% (${latest.mode === 'graded' ? 'Graded' : 'Guided'})`,
    ];
    if (bestGraded) {
      parts.push(`Best Graded: ${bestGraded.overallScore}% (Locked · ${bestGraded.checksum})`);
    }
    slot.classList.remove('hidden');
    slot.innerHTML = `<span style="color:#0F766E;font-weight:700;">● ${escapeHtml(parts.join(' · '))}</span>`;
  }

  const section = byId('acct-lab-attempts-section');
  const listEl = byId('acct-lab-attempts-list');
  if (!section || !listEl) return;

  if (!currentUser || !currentProfile) {
    section.classList.add('hidden');
    return;
  }

  section.classList.remove('hidden');
  if (currentAttempts.length === 0) {
    listEl.innerHTML = `<p style="margin:0;font-size:12px;color:#64748B;">No saved lab sessions yet. Launch any live experiment (Exp 1–7) to sync your progress and graded checksums here.</p>`;
    return;
  }

  listEl.innerHTML = currentAttempts
    .map((a) => {
      const baseHref = EXP_PAGES[a.experimentId] || 'experiment_1_basic_separation_isolation_techniques_virtual_lab.html';
      const href = `${baseHref}?attemptId=${encodeURIComponent(a.attemptId)}`;
      const statusText =
        a.status === 'locked'
          ? `Locked · ${a.checksum}`
          : a.status === 'completed'
            ? 'Completed'
            : 'In Progress';
      return `
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.5rem;padding:0.6rem 0.7rem;border:1px solid #E2E8F0;border-radius:10px;background:#F8FAFC;">
          <div>
            <div style="font-size:12.5px;font-weight:700;color:#0F172A;">${escapeHtml(a.experimentTitle)}</div>
            <div class="mono" style="font-size:11px;color:#475569;margin-top:2px;">
              ${escapeHtml(a.datasetCode)} · ${a.mode === 'graded' ? 'Graded' : 'Guided'} · ${escapeHtml(statusText)} · Score: <strong>${a.overallScore}%</strong>
            </div>
          </div>
          <a href="${href}" class="btn btn-outline" style="min-height:30px;padding:4px 10px;font-size:11.5px;">Open Lab →</a>
        </div>
      `;
    })
    .join('');
}

// =========================================================================
// ACCOUNT MODAL & HEADER UI
// =========================================================================

function populateFormFields(): void {
  const emailEl = byId('acct-verified-email');
  const fullNameEl = byId<HTMLInputElement>('acct-full-name');
  const studentNumEl = byId<HTMLInputElement>('acct-student-number');
  const sectionEl = byId<HTMLInputElement>('acct-course-section');
  const campusEl = byId<HTMLSelectElement>('acct-campus');
  const trackEl = byId<HTMLSelectElement>('acct-program-track');
  const saveBtn = byId<HTMLButtonElement>('btn-acct-save');
  const existingActions = byId('acct-existing-actions');
  const profileBadge = byId('acct-profile-status-badge');

  if (emailEl) emailEl.textContent = currentUser?.email || '';
  if (fullNameEl) fullNameEl.value = currentProfile?.fullName || currentUser?.displayName || '';
  if (studentNumEl) studentNumEl.value = currentProfile?.studentNumber || '';
  if (sectionEl) sectionEl.value = currentProfile?.courseSection || '';
  if (campusEl) campusEl.value = currentProfile?.campus || 'NU Manila';
  if (trackEl) trackEl.value = currentProfile?.programTrack || 'Both Courses';
  if (saveBtn) saveBtn.textContent = currentProfile ? 'Save Account Changes' : 'Create Account';
  if (existingActions) existingActions.classList.toggle('hidden', !currentProfile);
  if (profileBadge) {
    if (currentProfile) {
      profileBadge.textContent = 'Active NU Virtual Lab Account';
      profileBadge.className = 'acct-status-badge acct-status-active';
    } else {
      profileBadge.textContent = 'Step 2 of 2 • Complete Account Setup';
      profileBadge.className = 'acct-status-badge acct-status-setup';
    }
  }
}

function updateAuthModeUI(): void {
  const tabSignup = byId('acct-tab-signup');
  const tabSignin = byId('acct-tab-signin');
  const modalTitle = byId('acct-modal-title');
  const modalSubtitle = byId('acct-modal-subtitle');
  const googleLead = byId('acct-google-lead');
  const googleBtnLabel = document.querySelector('#btn-acct-google [data-google-label]');

  tabSignup?.classList.toggle('active', authMode === 'signup');
  tabSignin?.classList.toggle('active', authMode === 'signin');

  if (currentUser) {
    if (modalTitle) {
      modalTitle.textContent = currentProfile
        ? 'My NU Pharmacy Lab Account'
        : 'Complete Your Account Registration';
    }
    if (modalSubtitle) {
      modalSubtitle.textContent = currentProfile
        ? 'Manage your student profile and saved virtual lab attempts.'
        : 'Google verified! Fill in your NU Pharmacy student details below to finish creating your account.';
    }
    return;
  }

  if (authMode === 'signup') {
    if (modalTitle) modalTitle.textContent = 'Create a Virtual Lab Account';
    if (modalSubtitle) {
      modalSubtitle.textContent =
        'Step 1 of 2: Verify with Google, then save your NU student number and section.';
    }
    if (googleLead) {
      googleLead.textContent =
        'Use your Google account (or NU Google Workspace email) to create your student profile. Your name, section, and lab scores will sync across sessions.';
    }
    if (googleBtnLabel) googleBtnLabel.textContent = 'Continue with Google to Create Account';
  } else {
    if (modalTitle) modalTitle.textContent = 'Sign In to Your Account';
    if (modalSubtitle) {
      modalSubtitle.textContent = 'Access your saved NU Pharmacy Virtual Laboratory profile and lab grades.';
    }
    if (googleLead) {
      googleLead.textContent =
        'Sign in with the Google account linked to your NU BS Pharmacy Virtual Lab profile.';
    }
    if (googleBtnLabel) googleBtnLabel.textContent = 'Sign In with Google';
  }
}

function renderAccountUI(): void {
  const guestNav = byId('nav-auth-guest');
  const userNav = byId('nav-auth-user');
  const adminBtn = byId('btn-open-admin-logs');
  const userNameEl = byId('nav-user-name');
  const userMetaEl = byId('nav-user-meta');
  const userAvatarEl = byId('nav-user-initials');

  const stepAuth = byId('acct-step-auth');
  const stepProfile = byId('acct-step-profile');

  if (adminBtn) {
    adminBtn.classList.toggle('hidden', !isInstructorOrAdmin());
    adminBtn.textContent = isAdminUser() ? 'Faculty & Admin Console' : 'Instructor Console';
  }

  if (currentUser) {
    guestNav?.classList.add('hidden');
    userNav?.classList.remove('hidden');

    const displayName =
      currentProfile?.fullName || currentUser.displayName || currentUser.email || 'Student';
    const initials =
      displayName
        .split(/[\s,]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() || '')
        .join('') || 'NU';

    if (userAvatarEl) userAvatarEl.textContent = initials;
    if (userNameEl) userNameEl.textContent = displayName;
    if (userMetaEl) {
      userMetaEl.textContent = currentProfile
        ? `${currentProfile.courseSection} · ${currentProfile.studentNumber}`
        : 'Finish account setup';
    }

    stepAuth?.classList.add('hidden');
    stepProfile?.classList.remove('hidden');
    populateFormFields();
  } else {
    guestNav?.classList.remove('hidden');
    userNav?.classList.add('hidden');
    stepAuth?.classList.remove('hidden');
    stepProfile?.classList.add('hidden');
  }

  updateAuthModeUI();
  renderPortalLabProgress();
  hydrateExperimentLabUI();
}

function hydrateExperimentLabUI(): void {
  const labBadge = byId('lab-account-badge');
  if (labBadge) {
    if (currentProfile) {
      labBadge.textContent = `${currentProfile.fullName} (${currentProfile.courseSection})`;
      labBadge.setAttribute('href', 'index.html#account');
      labBadge.classList.remove('hidden');
    } else if (currentUser) {
      labBadge.textContent = 'Finish Account Setup';
      labBadge.setAttribute('href', 'index.html#account');
      labBadge.classList.remove('hidden');
    } else {
      labBadge.textContent = 'Create Account / Sign In';
      labBadge.setAttribute('href', 'index.html#create-account');
      labBadge.classList.remove('hidden');
    }
  }

  if (currentProfile) {
    const repName = byId<HTMLInputElement>('rep-name');
    const repSection = byId<HTMLInputElement>('rep-section');
    const repStudentNum = byId<HTMLInputElement>('rep-student-number');
    if (repName && !repName.value.trim()) {
      repName.value = currentProfile.fullName;
      repName.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (repSection && !repSection.value.trim()) {
      repSection.value = currentProfile.courseSection;
      repSection.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (repStudentNum && !repStudentNum.value.trim()) {
      repStudentNum.value = currentProfile.studentNumber;
      repStudentNum.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
}

function openAccountModal(mode: 'signup' | 'signin' = 'signup'): void {
  authMode = mode;
  pendingDeleteConfirm = false;
  updateDeleteConfirmUI();
  setBanner('none');
  renderAccountUI();
  const modal = byId('modal-account');
  if (modal) modal.classList.remove('hidden');
}

function closeAccountModal(): void {
  pendingDeleteConfirm = false;
  updateDeleteConfirmUI();
  const modal = byId('modal-account');
  if (modal) modal.classList.add('hidden');
}

function updateDeleteConfirmUI(): void {
  const deleteBtn = byId<HTMLButtonElement>('btn-acct-delete');
  const confirmRow = byId('acct-delete-confirm-row');
  if (deleteBtn) deleteBtn.classList.toggle('hidden', pendingDeleteConfirm);
  if (confirmRow) confirmRow.classList.toggle('hidden', !pendingDeleteConfirm);
}

async function handleGoogleAuth(): Promise<void> {
  if (isBusy) return;
  setBanner('none');
  setBusy(true, 'Connecting to Google...');

  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const credential = await signInWithPopup(auth, provider);
    currentUser = credential.user;

    currentInstructor = await fetchInstructorRole(credential.user.uid);
    const existing = await fetchUserProfile(credential.user.uid);
    currentProfile = existing;
    if (existing) {
      try {
        await loadLabAttempts();
      } catch (e) {
        console.warn('Could not load lab attempts:', e);
      }
    }
    renderAccountUI();

    if (existing) {
      setBanner('success', `Welcome back, ${existing.fullName}! Your account profile and lab history are loaded.`);
    } else {
      setBanner(
        'info',
        'Google account verified! Complete the fields below and click "Create Account" to finish.'
      );
    }
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      setBanner('info', 'Sign-in window was closed before completing authentication.');
    } else if (code === 'auth/popup-blocked') {
      setBanner('error', 'Your browser blocked the sign-in popup. Please allow popups and try again.');
    } else {
      const rawMsg = error instanceof Error ? error.message : '';
      const isJsonInfo = rawMsg.trim().startsWith('{') && rawMsg.includes('"authInfo"');
      setBanner(
        'error',
        isJsonInfo
          ? 'Could not reach your NU Pharmacy cloud profile. Please check your connection and try again.'
          : rawMsg || 'Unable to authenticate with Google. Please try again.'
      );
    }
  } finally {
    setBusy(false);
  }
}

async function handleProfileSubmit(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  if (isBusy) return;
  if (!currentUser) {
    setBanner('error', 'Please verify with Google first.');
    return;
  }

  const fullName = byId<HTMLInputElement>('acct-full-name')?.value || '';
  const studentNumber = byId<HTMLInputElement>('acct-student-number')?.value || '';
  const courseSection = byId<HTMLInputElement>('acct-course-section')?.value || '';
  const campus = byId<HTMLSelectElement>('acct-campus')?.value || '';
  const programTrack = byId<HTMLSelectElement>('acct-program-track')?.value || '';

  const validated = validateAndSanitizeInput({
    fullName,
    studentNumber,
    courseSection,
    campus,
    programTrack,
  });

  if (!validated.ok) {
    setBanner('error', validated.error);
    return;
  }

  setBanner('none');
  setBusy(true);

  try {
    const wasNew = !currentProfile;
    if (wasNew) {
      currentProfile = await createUserProfile(currentUser, validated.data);
      setBanner(
        'success',
        'Account created! Your NU Pharmacy profile is saved and ready to sync lab progress and grades.'
      );
    } else {
      currentProfile = await updateUserProfile(currentUser, validated.data);
      setBanner('success', 'Your account profile changes have been saved.');
    }
    renderAccountUI();
  } catch (error) {
    setBanner(
      'error',
      'Could not save your account profile. Please check your inputs and connection, then try again.'
    );
    console.error(error);
  } finally {
    setBusy(false);
  }
}

async function handleSignOut(): Promise<void> {
  if (isBusy) return;
  setBusy(true);
  try {
    await signOut(auth);
    currentUser = null;
    currentProfile = null;
    currentInstructor = null;
    currentAttempts = [];
    adminLogsCache = [];
    instructorsCache = [];
    pendingDeleteConfirm = false;
    updateDeleteConfirmUI();
    byId('modal-admin-logs')?.classList.add('hidden');
    setBanner('info', 'You have signed out of your account.');
    renderAccountUI();
  } catch (error) {
    setBanner('error', error instanceof Error ? error.message : 'Unable to sign out.');
  } finally {
    setBusy(false);
  }
}

async function handleConfirmDeleteProfile(): Promise<void> {
  if (isBusy || !currentUser) return;
  setBusy(true);
  try {
    await deleteUserProfile(currentUser);
    currentProfile = null;
    currentAttempts = [];
    pendingDeleteConfirm = false;
    updateDeleteConfirmUI();
    renderAccountUI();
    setBanner('info', 'Your saved account profile was deleted. You can recreate it or sign out.');
  } catch (error) {
    setBanner('error', 'Unable to delete your profile right now. Please try again.');
    console.error(error);
  } finally {
    setBusy(false);
  }
}

function notifyAuthListeners(): void {
  const payload = {
    user: currentUser,
    profile: currentProfile,
    isAdmin: isAdminUser(),
    isInstructor: Boolean(currentInstructor),
  };
  authReadyListeners.forEach((cb) => {
    try {
      cb(payload);
    } catch (e) {
      console.error('Auth listener error:', e);
    }
  });
}

function wireEventListeners(): void {
  byId('btn-open-create-account')?.addEventListener('click', () => openAccountModal('signup'));
  byId('btn-hero-create-account')?.addEventListener('click', () => openAccountModal('signup'));
  byId('btn-open-sign-in')?.addEventListener('click', () => openAccountModal('signin'));
  byId('btn-open-my-account')?.addEventListener('click', () => openAccountModal('signin'));
  byId('btn-close-account-modal')?.addEventListener('click', () => closeAccountModal());

  byId('btn-open-admin-logs')?.addEventListener('click', () => {
    void openAdminLogsModal();
  });
  byId('btn-close-admin-logs')?.addEventListener('click', () => {
    byId('modal-admin-logs')?.classList.add('hidden');
  });
  byId('btn-refresh-admin-logs')?.addEventListener('click', () => {
    void openAdminLogsModal();
  });
  byId('btn-export-admin-logs')?.addEventListener('click', () => {
    exportAdminLogsCsv();
  });
  byId('btn-export-canvas-csv')?.addEventListener('click', () => {
    exportCanvasGradebookCsv();
  });
  const reloadFilteredAdminLogs = async (): Promise<void> => {
    adminLogsCursor = null;
    adminLogsHasMore = false;
    const expFilter = byId<HTMLSelectElement>('admin-logs-exp-filter')?.value || 'all';
    const evFilter = byId<HTMLSelectElement>('admin-logs-event-filter')?.value || 'all';
    try {
      await loadAdminSimulatorLogs({ append: false, experimentId: expFilter, eventType: evFilter });
      renderAdminLogsTable();
      renderCohortAnalytics();
    } catch (err) {
      console.error(err);
      renderAdminLogsTable();
    }
  };
  byId('admin-logs-search')?.addEventListener('input', renderAdminLogsTable);
  byId('admin-logs-exp-filter')?.addEventListener('change', () => { void reloadFilteredAdminLogs(); });
  byId('admin-logs-event-filter')?.addEventListener('change', () => { void reloadFilteredAdminLogs(); });
  byId('admin-logs-section-filter')?.addEventListener('change', renderAdminLogsTable);
  byId('modal-admin-logs')?.addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) {
      byId('modal-admin-logs')?.classList.add('hidden');
    }
  });

  // Faculty Console 4-Tab switching
  document.querySelectorAll<HTMLButtonElement>('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchAdminTab(btn.dataset.adminTab || 'logs');
    });
  });

  // Server-Verifiable Checksum Lookup (#9)
  byId('btn-verify-checksum')?.addEventListener('click', async () => {
    const input = byId<HTMLInputElement>('admin-checksum-input');
    const out = byId('admin-checksum-result');
    if (!input || !out) return;
    const code = input.value.trim().toUpperCase();
    if (!LIMITS.lockedChecksum.test(code)) {
      out.innerHTML = `<div style="padding:0.7rem;border-radius:10px;background:#FEF3C7;color:#92400E;font-size:12.5px;font-weight:700;">Enter a valid checksum in the format CHK-XXXX-XXXX.</div>`;
      return;
    }
    out.innerHTML = `<div style="font-size:12px;color:#475569;">Verifying against Firestore audit records...</div>`;
    let match: SimulatorLogRecord | null = null;
    try {
      match = await verifyChecksum(code);
    } catch (err) {
      console.error('Checksum lookup error:', err);
      out.innerHTML = `<div style="padding:0.75rem;border-radius:10px;background:#FEF3C7;border:1px solid #F59E0B;color:#92400E;font-size:12.5px;font-weight:700;">⚠ VERIFICATION ERROR — Could not reach Firestore. Please check your connection/indexes and try again.</div>`;
      return;
    }
    if (!match) {
      out.innerHTML = `<div style="padding:0.75rem;border-radius:10px;background:#FEF2F2;border:1px solid #FCA5A5;color:#991B1B;font-size:12.5px;font-weight:700;">✖ UNVERIFIED — No locked Firestore submission matches ${escapeHtml(code)} within your assigned sections.</div>`;
      return;
    }
    const mins = Math.floor((match.elapsedSeconds || 0) / 60);
    const secs = (match.elapsedSeconds || 0) % 60;
    const dedText = match.deductions && match.deductions.length > 0
      ? match.deductions.map((d) => escapeHtml(d)).join('; ')
      : 'None recorded';
    out.innerHTML = `
      <div style="padding:0.85rem;border-radius:12px;background:#ECFDF5;border:1px solid #6EE7B7;color:#065F46;font-size:12.5px;line-height:1.65;">
        <div style="font-weight:800;font-size:13px;margin-bottom:4px;">✓ AUTHENTIC FIRESTORE RECORD VERIFIED (${escapeHtml(match.checksum)})</div>
        <div><strong>Student:</strong> ${escapeHtml(match.studentName)} (${escapeHtml(match.studentNumber || 'No ID')} · ${escapeHtml(match.courseSection || 'No Section')})</div>
        <div><strong>Experiment:</strong> ${escapeHtml(match.experimentTitle)} · Dataset <span class="mono">${escapeHtml(match.datasetCode)}</span></div>
        <div><strong>Score &amp; Mode:</strong> ${match.overallScore}% (${match.mode.toUpperCase()}) · Progress ${match.progressPercent}% · Event: <span class="mono">${escapeHtml(match.eventType)}</span> · Time: ${mins}m ${String(secs).padStart(2, '0')}s · Logged ${escapeHtml(formatDateTime(match.createdAtMs))}</div>
        <div><strong>Audit Deductions:</strong> ${dedText}</div>
      </div>
    `;
  });

  // Add Instructor form (#13)
  byId<HTMLFormElement>('admin-add-instructor-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const uid = byId<HTMLInputElement>('inst-uid')?.value || '';
    const email = byId<HTMLInputElement>('inst-email')?.value || '';
    const fullName = byId<HTMLInputElement>('inst-name')?.value || '';
    const assignedSections = byId<HTMLInputElement>('inst-sections')?.value || 'ALL';
    const fb = byId('inst-feedback');
    try {
      const res = await addInstructor(uid, email, fullName, assignedSections);
      if (!res.ok) {
        if (fb) fb.textContent = res.error || 'Could not add instructor.';
        return;
      }
      if (fb) fb.textContent = 'Instructor added ✓';
      await listInstructors();
      renderPolicyAndInstructorsUI();
      (ev.target as HTMLFormElement).reset();
    } catch (err) {
      console.error(err);
      if (fb) fb.textContent = 'Error saving instructor record.';
    }
  });

  byId('acct-tab-signup')?.addEventListener('click', () => {
    authMode = 'signup';
    setBanner('none');
    updateAuthModeUI();
  });

  byId('acct-tab-signin')?.addEventListener('click', () => {
    authMode = 'signin';
    setBanner('none');
    updateAuthModeUI();
  });

  byId('btn-acct-google')?.addEventListener('click', () => {
    void handleGoogleAuth();
  });

  byId<HTMLFormElement>('acct-profile-form')?.addEventListener('submit', (ev) => {
    void handleProfileSubmit(ev);
  });

  byId('btn-acct-signout-setup')?.addEventListener('click', () => {
    void handleSignOut();
  });

  byId('btn-acct-delete')?.addEventListener('click', () => {
    pendingDeleteConfirm = true;
    updateDeleteConfirmUI();
  });

  byId('btn-acct-delete-cancel')?.addEventListener('click', () => {
    pendingDeleteConfirm = false;
    updateDeleteConfirmUI();
  });

  byId('btn-acct-delete-confirm')?.addEventListener('click', () => {
    void handleConfirmDeleteProfile();
  });

  byId('modal-account')?.addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) {
      closeAccountModal();
    }
  });

  if (window.location.hash === '#create-account') {
    openAccountModal('signup');
    history.replaceState(null, '', window.location.pathname);
  } else if (window.location.hash === '#account') {
    openAccountModal('signin');
    history.replaceState(null, '', window.location.pathname);
  }
}

// Expose unified sync bridge on window for all 5 simulators + lab-core.js
const NULabSync = {
  getCurrentUser: () => currentUser,
  getCurrentProfile: () => currentProfile,
  isAdmin: () => isAdminUser(),
  isInstructorOrAdmin: () => isInstructorOrAdmin(),
  onAuthReady: (cb: AuthReadyListener) => {
    authReadyListeners.add(cb);
    if (authResolved) {
      cb({
        user: currentUser,
        profile: currentProfile,
        isAdmin: isAdminUser(),
        isInstructor: Boolean(currentInstructor),
      });
    }
    return () => authReadyListeners.delete(cb);
  },
  saveLabProgress,
  lockGradedAttempt: (input: Omit<LabSyncInput, 'status'>) =>
    saveLabProgress({ ...input, status: 'locked', locked: true }),
  loadLabAttempts,
  loadLatestSnapshot,
  logSimulatorEvent,
  loadAdminSimulatorLogs,
  deleteAdminLogEntry,
  verifyChecksum,
  getLabConfig,
  saveLabConfig,
  listInstructors,
  addInstructor,
  removeInstructor,
};

declare global {
  interface Window {
    NULabSync?: typeof NULabSync;
  }
}

window.NULabSync = NULabSync;

function init(): void {
  wireEventListeners();
  renderAccountUI();

  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (!user) {
      currentProfile = null;
      currentInstructor = null;
      currentAttempts = [];
      adminLogsCache = [];
      instructorsCache = [];
      authResolved = true;
      renderAccountUI();
      notifyAuthListeners();
      return;
    }

    try {
      currentInstructor = await fetchInstructorRole(user.uid);
      currentProfile = await fetchUserProfile(user.uid);
      if (currentProfile) {
        currentAttempts = await loadLabAttempts();
        void flushOfflineSyncQueue();
      } else {
        currentAttempts = [];
      }
    } catch (error) {
      console.error(error);
      currentProfile = null;
      currentAttempts = [];
    }

    authResolved = true;
    renderAccountUI();
    notifyAuthListeners();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
