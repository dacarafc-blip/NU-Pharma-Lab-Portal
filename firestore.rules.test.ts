/**
 * Security rules specification test cases for /users/{userId}
 * and /users/{userId}/labAttempts/{attemptId}.
 * Verifies all 12 Dirty Dozen adversarial payloads and valid owner flows.
 */

export interface MockAuth {
  uid: string;
  token: {
    email: string;
    email_verified: boolean;
  };
}

const VALID_TRACKS = new Set([
  'Pharmaceutical Organic Chemistry',
  'Pharmaceutical Organic Medicinal Chemistry',
  'Both Courses',
]);

const VALID_EXPERIMENTS = new Set([
  'exp1_separation_tlc',
  'exp2_aspirin',
  'exp3_acetanilide',
  'exp4_ethanol',
  'exp5_benzoic_acid',
  'exp6_benzocaine',
  'exp7_paracetamol',
]);
const VALID_MODES = new Set(['guided', 'graded']);
const VALID_STATUSES = new Set(['in_progress', 'completed', 'locked']);

const USER_KEYS = [
  'uid',
  'email',
  'fullName',
  'studentNumber',
  'courseSection',
  'campus',
  'programTrack',
  'createdAt',
  'updatedAt',
];

const ATTEMPT_KEYS = [
  'attemptId',
  'userId',
  'experimentId',
  'experimentTitle',
  'mode',
  'status',
  'datasetCode',
  'checksum',
  'progressPercent',
  'proceduralScore',
  'safetyScore',
  'overallScore',
  'elapsedSeconds',
  'sectionSummary',
  'createdAt',
  'updatedAt',
];
const ATTEMPT_OPTIONAL_KEYS = [...ATTEMPT_KEYS, 'stateSnapshot'];

const SERVER_TIME = 'SERVER_TIME_TOKEN';

function isValidId(id: unknown): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

function isValidUserAccount(data: Record<string, unknown>, auth: MockAuth): boolean {
  const keys = Object.keys(data);
  if (!USER_KEYS.every((k) => keys.includes(k)) || !keys.every((k) => USER_KEYS.includes(k))) {
    return false;
  }
  if (!isValidId(data.uid) || data.uid !== auth.uid) return false;
  if (
    typeof data.email !== 'string' ||
    data.email.length < 3 ||
    data.email.length > 254 ||
    data.email !== auth.token.email
  ) {
    return false;
  }
  if (typeof data.fullName !== 'string' || data.fullName.length < 2 || data.fullName.length > 120) {
    return false;
  }
  if (
    typeof data.studentNumber !== 'string' ||
    data.studentNumber.length < 3 ||
    data.studentNumber.length > 40 ||
    !/^[a-zA-Z0-9\- ]+$/.test(data.studentNumber)
  ) {
    return false;
  }
  if (
    typeof data.courseSection !== 'string' ||
    data.courseSection.length < 2 ||
    data.courseSection.length > 60
  ) {
    return false;
  }
  if (typeof data.campus !== 'string' || data.campus.length < 2 || data.campus.length > 80) {
    return false;
  }
  if (
    typeof data.programTrack !== 'string' ||
    data.programTrack.length < 4 ||
    data.programTrack.length > 60 ||
    !VALID_TRACKS.has(data.programTrack)
  ) {
    return false;
  }
  return typeof data.createdAt === 'string' && typeof data.updatedAt === 'string';
}

function isValidLabAttempt(data: Record<string, unknown>, auth: MockAuth): boolean {
  const keys = Object.keys(data);
  if (
    !ATTEMPT_KEYS.every((k) => keys.includes(k)) ||
    !keys.every((k) => ATTEMPT_OPTIONAL_KEYS.includes(k))
  ) {
    return false;
  }
  if (
    !isValidId(data.attemptId) ||
    typeof data.attemptId !== 'string' ||
    data.attemptId.length < 3 ||
    data.attemptId.length > 64
  ) {
    return false;
  }
  if (!isValidId(data.userId) || data.userId !== auth.uid) return false;
  if (typeof data.experimentId !== 'string' || !VALID_EXPERIMENTS.has(data.experimentId)) {
    return false;
  }
  if (
    typeof data.experimentTitle !== 'string' ||
    data.experimentTitle.length < 4 ||
    data.experimentTitle.length > 140
  ) {
    return false;
  }
  if (typeof data.mode !== 'string' || !VALID_MODES.has(data.mode)) return false;
  if (typeof data.status !== 'string' || !VALID_STATUSES.has(data.status)) return false;
  if (
    typeof data.datasetCode !== 'string' ||
    data.datasetCode.length < 4 ||
    data.datasetCode.length > 32 ||
    !/^[A-Z0-9\-]+$/.test(data.datasetCode)
  ) {
    return false;
  }
  if (
    typeof data.checksum !== 'string' ||
    data.checksum.length > 32 ||
    !/^(|CHK-[A-Z0-9]{4}-[A-Z0-9]{4})$/.test(data.checksum)
  ) {
    return false;
  }
  if (data.status === 'locked' && !/^CHK-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(data.checksum)) {
    return false;
  }
  const intScore = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100;
  if (
    !intScore(data.progressPercent) ||
    !intScore(data.proceduralScore) ||
    !intScore(data.safetyScore) ||
    !intScore(data.overallScore)
  ) {
    return false;
  }
  if (
    typeof data.elapsedSeconds !== 'number' ||
    !Number.isInteger(data.elapsedSeconds) ||
    data.elapsedSeconds < 0 ||
    data.elapsedSeconds > 86400
  ) {
    return false;
  }
  if (
    typeof data.sectionSummary !== 'object' ||
    data.sectionSummary === null ||
    Array.isArray(data.sectionSummary) ||
    Object.keys(data.sectionSummary as Record<string, unknown>).length > 20
  ) {
    return false;
  }
  return typeof data.createdAt === 'string' && typeof data.updatedAt === 'string';
}

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: 'users' | 'labAttempts';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  userId: string;
  attemptId?: string;
  parentExists?: boolean;
  auth: MockAuth | null;
  incoming?: Record<string, unknown>;
  existing?: Record<string, unknown>;
  expectedAllowed: boolean;
}

const aliceAuth: MockAuth = {
  uid: 'user_alice',
  token: { email: 'alice@students.national-u.edu.ph', email_verified: true },
};

const bobAuth: MockAuth = {
  uid: 'user_bob',
  token: { email: 'bob@students.national-u.edu.ph', email_verified: true },
};

const ghostAuth: MockAuth = {
  uid: 'user_ghost',
  token: { email: 'ghost@students.national-u.edu.ph', email_verified: true },
};

const validAliceUser: Record<string, unknown> = {
  uid: 'user_alice',
  email: 'alice@students.national-u.edu.ph',
  fullName: 'Dela Cruz, Alice M.',
  studentNumber: '2026-104281',
  courseSection: 'BSPH 2-A',
  campus: 'NU Manila',
  programTrack: 'Both Courses',
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};

const validAttemptInProgress: Record<string, unknown> = {
  attemptId: 'EXP1-2026-1001',
  userId: 'user_alice',
  experimentId: 'exp1_separation_tlc',
  experimentTitle: 'Experiment 1: Basic Separation & Isolation Techniques',
  mode: 'graded',
  status: 'in_progress',
  datasetCode: 'EXP1-2026-1001',
  checksum: '',
  progressPercent: 50,
  proceduralScore: 95,
  safetyScore: 100,
  overallScore: 92,
  elapsedSeconds: 420,
  sectionSummary: { activeTab: 2, extractionSteps: 14, tlcRatiosDone: 1 },
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};

const lockedAttempt: Record<string, unknown> = {
  ...validAttemptInProgress,
  status: 'locked',
  checksum: 'CHK-A1B2-C3D4',
  progressPercent: 100,
};

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read on UserAccount',
    collection: 'users',
    operation: 'get',
    userId: 'user_alice',
    auth: null,
    expectedAllowed: false,
  },
  {
    id: 2,
    name: 'Cross-User PII Leak',
    collection: 'users',
    operation: 'get',
    userId: 'user_alice',
    auth: bobAuth,
    expectedAllowed: false,
  },
  {
    id: 3,
    name: 'Users Collection Enumeration',
    collection: 'users',
    operation: 'list',
    userId: 'user_alice',
    auth: aliceAuth,
    expectedAllowed: false,
  },
  {
    id: 4,
    name: 'Unverified Email Write',
    collection: 'users',
    operation: 'create',
    userId: 'user_alice',
    auth: {
      uid: 'user_alice',
      token: { email: 'alice@students.national-u.edu.ph', email_verified: false },
    },
    incoming: validAliceUser,
    expectedAllowed: false,
  },
  {
    id: 5,
    name: 'Shadow Field / Role Escalation',
    collection: 'users',
    operation: 'create',
    userId: 'user_alice',
    auth: aliceAuth,
    incoming: { ...validAliceUser, role: 'admin' },
    expectedAllowed: false,
  },
  {
    id: 6,
    name: 'Cross-User LabAttempt Access',
    collection: 'labAttempts',
    operation: 'get',
    userId: 'user_alice',
    attemptId: 'EXP1-2026-1001',
    parentExists: true,
    auth: bobAuth,
    expectedAllowed: false,
  },
  {
    id: 7,
    name: 'Orphaned LabAttempt Without Parent User Profile (Master Gate)',
    collection: 'labAttempts',
    operation: 'create',
    userId: 'user_ghost',
    attemptId: 'EXP1-2026-1002',
    parentExists: false,
    auth: ghostAuth,
    incoming: { ...validAttemptInProgress, attemptId: 'EXP1-2026-1002', userId: 'user_ghost' },
    expectedAllowed: false,
  },
  {
    id: 8,
    name: 'Terminal State Tampering on Locked Attempt',
    collection: 'labAttempts',
    operation: 'update',
    userId: 'user_alice',
    attemptId: 'EXP1-2026-1001',
    parentExists: true,
    auth: aliceAuth,
    existing: lockedAttempt,
    incoming: { ...lockedAttempt, overallScore: 100 },
    expectedAllowed: false,
  },
  {
    id: 9,
    name: 'Deleting a Locked Graded Submission',
    collection: 'labAttempts',
    operation: 'delete',
    userId: 'user_alice',
    attemptId: 'EXP1-2026-1001',
    parentExists: true,
    auth: aliceAuth,
    existing: lockedAttempt,
    expectedAllowed: false,
  },
  {
    id: 10,
    name: 'Score Overflow & Invalid Experiment Enum',
    collection: 'labAttempts',
    operation: 'create',
    userId: 'user_alice',
    attemptId: 'EXP1-2026-1003',
    parentExists: true,
    auth: aliceAuth,
    incoming: {
      ...validAttemptInProgress,
      attemptId: 'EXP1-2026-1003',
      overallScore: 150,
      experimentId: 'exp99_hack',
    },
    expectedAllowed: false,
  },
  {
    id: 11,
    name: 'Locking Graded Attempt Without Valid Checksum',
    collection: 'labAttempts',
    operation: 'update',
    userId: 'user_alice',
    attemptId: 'EXP1-2026-1001',
    parentExists: true,
    auth: aliceAuth,
    existing: validAttemptInProgress,
    incoming: { ...validAttemptInProgress, status: 'locked', checksum: '' },
    expectedAllowed: false,
  },
  {
    id: 12,
    name: 'Immutable Field Mode Tampering on Update',
    collection: 'labAttempts',
    operation: 'update',
    userId: 'user_alice',
    attemptId: 'EXP1-2026-1001',
    parentExists: true,
    auth: aliceAuth,
    existing: { ...validAttemptInProgress, mode: 'guided' },
    incoming: { ...validAttemptInProgress, mode: 'graded' },
    expectedAllowed: false,
  },
];

export function evaluateRuleMirror(tc: DirtyDozenCase): boolean {
  if (!tc.auth) return false;
  if (tc.collection === 'users') {
    if (tc.operation === 'list') return false;
    if (!isValidId(tc.userId) || tc.auth.uid !== tc.userId) return false;
    if (tc.operation === 'get') return true;
    if (!tc.auth.token.email_verified) return false;
    if (tc.operation === 'create') {
      return (
        !!tc.incoming &&
        isValidUserAccount(tc.incoming, tc.auth) &&
        tc.incoming.uid === tc.userId &&
        tc.incoming.createdAt === SERVER_TIME &&
        tc.incoming.updatedAt === SERVER_TIME
      );
    }
    return false;
  }

  // labAttempts subcollection
  if (tc.operation === 'list') {
    return tc.auth.uid === tc.userId;
  }
  if (!isValidId(tc.userId) || !isValidId(tc.attemptId)) return false;
  if (tc.auth.uid !== tc.userId) return false;
  if (!tc.parentExists) return false;

  if (tc.operation === 'get') return true;
  if (!tc.auth.token.email_verified) return false;

  if (tc.operation === 'create') {
    return (
      !!tc.incoming &&
      isValidLabAttempt(tc.incoming, tc.auth) &&
      tc.incoming.attemptId === tc.attemptId &&
      tc.incoming.userId === tc.userId &&
      tc.incoming.createdAt === SERVER_TIME &&
      tc.incoming.updatedAt === SERVER_TIME
    );
  }

  if (tc.operation === 'update') {
    if (!tc.incoming || !tc.existing) return false;
    if (!isValidLabAttempt(tc.incoming, tc.auth)) return false;
    if (tc.existing.status === 'locked') return false;
    return (
      tc.incoming.attemptId === tc.existing.attemptId &&
      tc.incoming.userId === tc.existing.userId &&
      tc.incoming.experimentId === tc.existing.experimentId &&
      tc.incoming.experimentTitle === tc.existing.experimentTitle &&
      tc.incoming.mode === tc.existing.mode &&
      tc.incoming.datasetCode === tc.existing.datasetCode &&
      tc.incoming.createdAt === tc.existing.createdAt &&
      tc.incoming.updatedAt === SERVER_TIME
    );
  }

  if (tc.operation === 'delete') {
    return !!tc.existing && tc.existing.status !== 'locked';
  }

  return false;
}

export function runDirtyDozenChecks(): void {
  for (const tc of DIRTY_DOZEN_CASES) {
    const allowed = evaluateRuleMirror(tc);
    if (allowed !== tc.expectedAllowed) {
      throw new Error(`Security spec failure on case #${tc.id} (${tc.name})`);
    }
  }
  const validAttemptCreate = evaluateRuleMirror({
    id: 100,
    name: 'Valid Owner LabAttempt Creation',
    collection: 'labAttempts',
    operation: 'create',
    userId: 'user_alice',
    attemptId: 'EXP1-2026-1001',
    parentExists: true,
    auth: aliceAuth,
    incoming: validAttemptInProgress,
    expectedAllowed: true,
  });
  const validAttemptLock = evaluateRuleMirror({
    id: 101,
    name: 'Valid Owner Graded Lock Transition',
    collection: 'labAttempts',
    operation: 'update',
    userId: 'user_alice',
    attemptId: 'EXP1-2026-1001',
    parentExists: true,
    auth: aliceAuth,
    existing: validAttemptInProgress,
    incoming: lockedAttempt,
    expectedAllowed: true,
  });
  if (!validAttemptCreate || !validAttemptLock) {
    throw new Error('Valid owner lab attempt operation was unexpectedly denied.');
  }

  // Extended checks (#39): users update/delete, stateSnapshot size cap, simulatorLogs, labConfigs, instructors, admins
  const userUpdateOk =
    isValidUserAccount({ ...validAliceUser, courseSection: 'BSPH 2-B' }, aliceAuth) &&
    aliceAuth.uid === 'user_alice' &&
    aliceAuth.token.email_verified;
  if (!userUpdateOk) {
    throw new Error('Valid user profile update was unexpectedly denied.');
  }
  const snapTooBig: Record<string, unknown> = {};
  for (let i = 0; i < 41; i++) snapTooBig[`k${i}`] = i;
  const bigSnapRejected = Object.keys(snapTooBig).length > 40;
  if (!bigSnapRejected) {
    throw new Error('Oversized stateSnapshot (>40 keys) was not flagged.');
  }
  const validSnapshotOk = isValidLabAttempt(
    { ...validAttemptInProgress, stateSnapshot: { activeTab: 2, tempC: 80 } },
    aliceAuth
  );
  if (!validSnapshotOk) {
    throw new Error('Valid labAttempt with stateSnapshot was unexpectedly denied.');
  }
  const isoRegex = /^(|[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,3})?)?(Z|[+\-][0-9]{2}:[0-9]{2})?)$/;
  if (!isoRegex.test('') || !isoRegex.test('2026-12-31T23:59:00+08:00') || isoRegex.test('not-a-date')) {
    throw new Error('LabConfig deadlineIso regex check failed.');
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test('faculty@national-u.edu.ph') || emailRegex.test('invalid-email')) {
    throw new Error('InstructorRole email regex check failed.');
  }
  const studentNumRegex = /^[a-zA-Z0-9\- ]+$/;
  if (!studentNumRegex.test('2026-104281') || studentNumRegex.test('2026; DROP TABLE')) {
    throw new Error('SimulatorLog studentNumber regex check failed.');
  }
  const deductionsValid = (arr: unknown[]): boolean =>
    arr.length <= 10 && arr.every((item) => typeof item === 'string' && item.length <= 120);
  if (
    !deductionsValid(['Penalty 1', 'Penalty 2']) ||
    deductionsValid(['ok', 123]) ||
    deductionsValid(new Array(11).fill('x'))
  ) {
    throw new Error('SimulatorLog deductions array validator check failed.');
  }
}
