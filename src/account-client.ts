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
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const ADMIN_EMAIL = 'dacarafc@gmail.com';

// Startup connection check
async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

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

const VALID_EXPERIMENTS = ['exp1_separation_tlc', 'exp3_acetanilide'] as const;
export type ExperimentId = (typeof VALID_EXPERIMENTS)[number];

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
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LabSyncInput {
  attemptId: string;
  experimentId: ExperimentId;
  experimentTitle: string;
  mode: LabMode;
  status: AttemptStatus;
  datasetCode: string;
  checksum?: string;
  progressPercent: number;
  proceduralScore: number;
  safetyScore: number;
  overallScore: number;
  elapsedSeconds: number;
  sectionSummary?: Record<string, string | number | boolean>;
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
  createdAtMs: number;
}

export interface SimulatorLogInput {
  experimentId: ExperimentId;
  experimentTitle: string;
  eventType: SimulatorEventType;
  mode: LabMode;
  datasetCode: string;
  progressPercent: number;
  overallScore: number;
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
}) => void;

let currentUser: User | null = null;
let currentProfile: UserAccountProfile | null = null;
let currentAttempts: LabAttemptRecord[] = [];
let adminLogsCache: SimulatorLogRecord[] = [];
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

function sanitizeSectionSummary(
  raw?: Record<string, string | number | boolean>
): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string | number | boolean> = {};
  const entries = Object.entries(raw).slice(0, 18);
  for (const [k, v] of entries) {
    const key = String(k).trim().slice(0, 40);
    if (!key) continue;
    if (typeof v === 'string') out[key] = v.slice(0, 120);
    else if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    else if (typeof v === 'boolean') out[key] = v;
  }
  return out;
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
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

function validateAndSanitizeInput(input: AccountFormInput): {
  ok: true;
  data: Omit<UserAccountProfile, 'uid' | 'email'>;
} | {
  ok: false;
  error: string;
} {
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

  return {
    uid: user.uid,
    email,
    ...data,
  };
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
    await deleteDoc(doc(db, 'users', user.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =========================================================================
// LAB ATTEMPTS PERSISTENCE (/users/{userId}/labAttempts/{attemptId})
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
        experimentId: (VALID_EXPERIMENTS.includes(d.experimentId)
          ? d.experimentId
          : 'exp1_separation_tlc') as ExperimentId,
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
        sectionSummary: sanitizeSectionSummary(d.sectionSummary),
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

export async function logSimulatorEvent(input: SimulatorLogInput): Promise<{ ok: boolean; reason?: string }> {
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    return { ok: false, reason: 'not_signed_in' };
  }
  const experimentId: ExperimentId = VALID_EXPERIMENTS.includes(input.experimentId)
    ? input.experimentId
    : 'exp1_separation_tlc';
  const mode: LabMode = VALID_MODES.includes(input.mode) ? input.mode : 'guided';
  const eventType: SimulatorEventType = VALID_LOG_EVENTS.includes(input.eventType)
    ? input.eventType
    : 'opened';

  const logId = sanitizeId(
    `LOG-${experimentId === 'exp1_separation_tlc' ? 'E1' : 'E3'}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    'LOG'
  );
  const path = `simulatorLogs/${logId}`;

  const rawName = (currentProfile?.fullName || currentUser.displayName || currentUser.email.split('@')[0] || 'Student')
    .trim()
    .slice(0, 120);
  const studentName = rawName.length >= 2 ? rawName : 'NU Student';

  const payload = {
    logId,
    userId: currentUser.uid,
    userEmail: currentUser.email.trim().slice(0, 254),
    studentName,
    studentNumber: (currentProfile?.studentNumber || '').trim().slice(0, 40),
    courseSection: (currentProfile?.courseSection || '').trim().slice(0, 60),
    experimentId,
    experimentTitle: String(input.experimentTitle || 'Virtual Lab Experiment').trim().slice(0, 140),
    eventType,
    mode,
    datasetCode: sanitizeDatasetCode(input.datasetCode, experimentId === 'exp1_separation_tlc' ? 'EXP1' : 'ACET'),
    progressPercent: clampInt(input.progressPercent, 0, 100),
    overallScore: clampInt(input.overallScore, 0, 100),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'simulatorLogs', logId), payload);
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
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
  const mode: LabMode = VALID_MODES.includes(input.mode) ? input.mode : 'guided';
  const status: AttemptStatus = VALID_STATUSES.includes(input.status) ? input.status : 'in_progress';
  const attemptId = sanitizeId(input.attemptId, experimentId === 'exp1_separation_tlc' ? 'EXP1' : 'ACET');
  const datasetCode = sanitizeDatasetCode(
    input.datasetCode,
    experimentId === 'exp1_separation_tlc' ? 'EXP1' : 'ACET'
  );
  const checksum = String(input.checksum || '').trim().toUpperCase();

  if (status === 'locked' && !LIMITS.lockedChecksum.test(checksum)) {
    return {
      ok: false,
      reason: 'invalid_checksum',
      message: 'A valid CHK-XXXX-XXXX verification checksum is required to lock a graded attempt.',
    };
  }

  const validChecksum = LIMITS.checksum.pattern.test(checksum) ? checksum : '';
  const experimentTitle = String(input.experimentTitle || 'Virtual Lab Experiment').trim().slice(0, 140);
  const progressPercent = clampInt(input.progressPercent, 0, 100);
  const proceduralScore = clampInt(input.proceduralScore, 0, 100);
  const safetyScore = clampInt(input.safetyScore, 0, 100);
  const overallScore = clampInt(input.overallScore, 0, 100);
  const elapsedSeconds = clampInt(input.elapsedSeconds, 0, 86400);
  const sectionSummary = sanitizeSectionSummary(input.sectionSummary);

  const attemptRef = doc(db, 'users', currentUser.uid, 'labAttempts', attemptId);
  const path = `users/${currentUser.uid}/labAttempts/${attemptId}`;

  let existingSnap;
  try {
    existingSnap = await getDoc(attemptRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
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

    try {
      await updateDoc(attemptRef, {
        status,
        checksum: validChecksum,
        progressPercent,
        proceduralScore,
        safetyScore,
        overallScore,
        elapsedSeconds,
        sectionSummary,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  // Record append-only usage entry for the admin simulator log
  try {
    await logSimulatorEvent({
      experimentId,
      experimentTitle,
      eventType: status === 'locked' ? 'graded_locked' : 'progress_saved',
      mode,
      datasetCode,
      progressPercent,
      overallScore,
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
}

// =========================================================================
// ADMIN-ONLY SIMULATOR USAGE LOGS (/simulatorLogs)
// =========================================================================

export async function loadAdminSimulatorLogs(): Promise<SimulatorLogRecord[]> {
  if (!isAdminUser()) return [];
  const path = 'simulatorLogs';
  try {
    const q = query(collection(db, 'simulatorLogs'), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    const rows: SimulatorLogRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      rows.push({
        logId: String(d.logId ?? docSnap.id),
        userId: String(d.userId ?? ''),
        userEmail: String(d.userEmail ?? ''),
        studentName: String(d.studentName ?? 'Student'),
        studentNumber: String(d.studentNumber ?? ''),
        courseSection: String(d.courseSection ?? ''),
        experimentId: (VALID_EXPERIMENTS.includes(d.experimentId)
          ? d.experimentId
          : 'exp1_separation_tlc') as ExperimentId,
        experimentTitle: String(d.experimentTitle ?? 'Virtual Lab'),
        eventType: (VALID_LOG_EVENTS.includes(d.eventType) ? d.eventType : 'opened') as SimulatorEventType,
        mode: (VALID_MODES.includes(d.mode) ? d.mode : 'guided') as LabMode,
        datasetCode: String(d.datasetCode ?? ''),
        progressPercent: clampInt(d.progressPercent, 0, 100),
        overallScore: clampInt(d.overallScore, 0, 100),
        createdAtMs: tsToMs(d.createdAt),
      });
    });
    adminLogsCache = rows;
    return rows;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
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

function renderAdminLogsTable(): void {
  const tbody = byId('admin-logs-tbody');
  const countEl = byId('admin-logs-count');
  const uniqueEl = byId('admin-logs-unique');
  const lockedEl = byId('admin-logs-locked');
  if (!tbody) return;

  const searchQ = (byId<HTMLInputElement>('admin-logs-search')?.value || '').trim().toLowerCase();
  const expFilter = byId<HTMLSelectElement>('admin-logs-exp-filter')?.value || 'all';
  const eventFilter = byId<HTMLSelectElement>('admin-logs-event-filter')?.value || 'all';

  const filtered = adminLogsCache.filter((row) => {
    if (expFilter !== 'all' && row.experimentId !== expFilter) return false;
    if (eventFilter !== 'all' && row.eventType !== eventFilter) return false;
    if (searchQ) {
      const hay = `${row.studentName} ${row.userEmail} ${row.studentNumber} ${row.courseSection} ${row.datasetCode} ${row.experimentTitle}`.toLowerCase();
      if (!hay.includes(searchQ)) return false;
    }
    return true;
  });

  const uniqueUsers = new Set(adminLogsCache.map((r) => r.userId)).size;
  const gradedLocked = adminLogsCache.filter((r) => r.eventType === 'graded_locked').length;

  if (countEl) countEl.textContent = String(adminLogsCache.length);
  if (uniqueEl) uniqueEl.textContent = String(uniqueUsers);
  if (lockedEl) lockedEl.textContent = String(gradedLocked);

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
          <div style="font-weight:600;color:#0F172A;font-size:12px;">${r.experimentId === 'exp1_separation_tlc' ? 'Exp. 1: Separation & TLC' : 'Exp. 3: Acetanilide'}</div>
          <div class="mono" style="font-size:11px;color:#64748B;">${escapeHtml(r.datasetCode)}</div>
        </td>
        <td style="font-size:12px;color:#334155;">
          <strong>${escapeHtml(eventLabel(r.eventType))}</strong>
          <span style="color:#64748B;"> · ${r.mode === 'graded' ? 'Graded' : 'Guided'}</span>
        </td>
        <td class="mono" style="white-space:nowrap;font-size:12px;text-align:right;font-variant-numeric:tabular-nums;">
          ${r.progressPercent}% · <strong>${r.overallScore}%</strong>
        </td>
      </tr>
    `
    )
    .join('');
}

function exportAdminLogsCsv(): void {
  if (!isAdminUser() || adminLogsCache.length === 0) return;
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
    'Progress %',
    'Overall Score %',
  ];
  const csvEscape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    headers.map(csvEscape).join(','),
    ...adminLogsCache.map((r) =>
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
        r.progressPercent,
        r.overallScore,
      ]
        .map(csvEscape)
        .join(',')
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nu-pharmacy-simulator-usage-log-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function openAdminLogsModal(): Promise<void> {
  if (!isAdminUser()) return;
  const modal = byId('modal-admin-logs');
  const statusEl = byId('admin-logs-status');
  if (!modal) return;
  modal.classList.remove('hidden');
  if (statusEl) {
    statusEl.textContent = 'Loading simulator usage logs...';
    statusEl.classList.remove('hidden');
  }
  try {
    await loadAdminSimulatorLogs();
    if (statusEl) statusEl.classList.add('hidden');
    renderAdminLogsTable();
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = 'Could not load simulator usage logs. Please check your connection and try again.';
      statusEl.classList.remove('hidden');
    }
    console.error(err);
  }
}

// =========================================================================
// PORTAL PROGRESS & LAB ATTEMPT HISTORY RENDERING
// =========================================================================

function renderPortalLabProgress(): void {
  const expPages: Record<ExperimentId, string> = {
    exp1_separation_tlc: 'experiment1_separation_isolation_lab.html',
    exp3_acetanilide: 'experiment3_acetanilide_virtual_lab.html',
  };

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

  // Render Account Modal "My Lab Attempts" table
  const section = byId('acct-lab-attempts-section');
  const listEl = byId('acct-lab-attempts-list');
  if (!section || !listEl) return;

  if (!currentUser || !currentProfile) {
    section.classList.add('hidden');
    return;
  }

  section.classList.remove('hidden');
  if (currentAttempts.length === 0) {
    listEl.innerHTML = `<p style="margin:0;font-size:12px;color:#64748B;">No saved lab sessions yet. Launch Experiment 1 or Experiment 3 and click "Save to Account" or lock a Graded Assessment to see your history here.</p>`;
    return;
  }

  listEl.innerHTML = currentAttempts
    .slice(0, 8)
    .map((a) => {
      const href = expPages[a.experimentId] || 'experiment1_separation_isolation_lab.html';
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

  // Admin Usage Log button strictly hidden unless verified admin is signed in
  if (adminBtn) {
    adminBtn.classList.toggle('hidden', !isAdminUser());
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
      setBanner(
        'error',
        error instanceof Error ? error.message : 'Unable to authenticate with Google. Please try again.'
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
    currentAttempts = [];
    adminLogsCache = [];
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
  byId('admin-logs-search')?.addEventListener('input', renderAdminLogsTable);
  byId('admin-logs-exp-filter')?.addEventListener('change', renderAdminLogsTable);
  byId('admin-logs-event-filter')?.addEventListener('change', renderAdminLogsTable);
  byId('modal-admin-logs')?.addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) {
      byId('modal-admin-logs')?.classList.add('hidden');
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

// Expose unified sync bridge on window for Experiment 1 & Experiment 3 simulators
const NULabSync = {
  getCurrentUser: () => currentUser,
  getCurrentProfile: () => currentProfile,
  isAdmin: () => isAdminUser(),
  onAuthReady: (cb: AuthReadyListener) => {
    authReadyListeners.add(cb);
    if (authResolved) {
      cb({ user: currentUser, profile: currentProfile, isAdmin: isAdminUser() });
    }
    return () => authReadyListeners.delete(cb);
  },
  saveLabProgress,
  lockGradedAttempt: (input: Omit<LabSyncInput, 'status'>) =>
    saveLabProgress({ ...input, status: 'locked' }),
  loadLabAttempts,
  logSimulatorEvent,
  loadAdminSimulatorLogs,
  deleteAdminLogEntry,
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
      currentAttempts = [];
      adminLogsCache = [];
      authResolved = true;
      renderAccountUI();
      notifyAuthListeners();
      return;
    }

    try {
      currentProfile = await fetchUserProfile(user.uid);
      if (currentProfile) {
        currentAttempts = await loadLabAttempts();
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
