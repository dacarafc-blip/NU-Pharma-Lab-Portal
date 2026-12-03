/**
 * Security rules specification test cases for /users/{userId}
 * Verifies the "Dirty Dozen" adversarial payloads and valid owner flows against
 * the UserAccount schema invariants defined in firebase-blueprint.json & firestore.rules.
 */

export interface MockAuth {
  uid: string;
  token: {
    email: string;
    email_verified: boolean;
  };
}

export interface UserAccountPayload {
  uid?: unknown;
  email?: unknown;
  fullName?: unknown;
  studentNumber?: unknown;
  courseSection?: unknown;
  campus?: unknown;
  programTrack?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  [extraKey: string]: unknown;
}

const VALID_TRACKS = new Set([
  'Pharmaceutical Organic Chemistry',
  'Pharmaceutical Organic Medicinal Chemistry',
  'Both Courses',
]);

const ALLOWED_KEYS = [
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

const SERVER_TIME = 'SERVER_TIME_TOKEN';

function isValidId(id: unknown): boolean {
  return typeof id === 'string' && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

function isValidUserAccount(data: UserAccountPayload, auth: MockAuth): boolean {
  const keys = Object.keys(data);
  if (!ALLOWED_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => ALLOWED_KEYS.includes(k))) return false;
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
  if (typeof data.createdAt !== 'string' || typeof data.updatedAt !== 'string') return false;
  return true;
}

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update';
  userId: string;
  auth: MockAuth | null;
  incoming?: UserAccountPayload;
  existing?: UserAccountPayload;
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

const validAliceDoc: UserAccountPayload = {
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

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read',
    operation: 'get',
    userId: 'user_alice',
    auth: null,
    expectedAllowed: false,
  },
  {
    id: 2,
    name: 'Cross-User PII Leak',
    operation: 'get',
    userId: 'user_alice',
    auth: bobAuth,
    expectedAllowed: false,
  },
  {
    id: 3,
    name: 'Collection Enumeration',
    operation: 'list',
    userId: 'user_alice',
    auth: aliceAuth,
    expectedAllowed: false,
  },
  {
    id: 4,
    name: 'Unverified Email Write',
    operation: 'create',
    userId: 'user_alice',
    auth: { uid: 'user_alice', token: { email: 'alice@students.national-u.edu.ph', email_verified: false } },
    incoming: validAliceDoc,
    expectedAllowed: false,
  },
  {
    id: 5,
    name: 'Identity Spoofing (UID Mismatch)',
    operation: 'create',
    userId: 'user_alice',
    auth: aliceAuth,
    incoming: { ...validAliceDoc, uid: 'user_bob' },
    expectedAllowed: false,
  },
  {
    id: 6,
    name: 'Email Spoofing',
    operation: 'create',
    userId: 'user_alice',
    auth: aliceAuth,
    incoming: { ...validAliceDoc, email: 'dean@national-u.edu.ph' },
    expectedAllowed: false,
  },
  {
    id: 7,
    name: 'Shadow Field / Privilege Escalation',
    operation: 'create',
    userId: 'user_alice',
    auth: aliceAuth,
    incoming: { ...validAliceDoc, role: 'admin', isVerified: true },
    expectedAllowed: false,
  },
  {
    id: 8,
    name: 'Timestamp Forgery',
    operation: 'create',
    userId: 'user_alice',
    auth: aliceAuth,
    incoming: { ...validAliceDoc, createdAt: '2020-01-01T00:00:00Z' },
    expectedAllowed: false,
  },
  {
    id: 9,
    name: 'Immutable Field Tampering',
    operation: 'update',
    userId: 'user_alice',
    auth: aliceAuth,
    existing: validAliceDoc,
    incoming: { ...validAliceDoc, createdAt: 'FORGED_TIME' },
    expectedAllowed: false,
  },
  {
    id: 10,
    name: 'Value Poisoning (Oversized String)',
    operation: 'update',
    userId: 'user_alice',
    auth: aliceAuth,
    existing: validAliceDoc,
    incoming: { ...validAliceDoc, fullName: 'A'.repeat(200) },
    expectedAllowed: false,
  },
  {
    id: 11,
    name: 'Invalid Regex / Enum Poisoning',
    operation: 'update',
    userId: 'user_alice',
    auth: aliceAuth,
    existing: validAliceDoc,
    incoming: { ...validAliceDoc, studentNumber: '<script>x</script>', programTrack: 'AdminTrack' },
    expectedAllowed: false,
  },
  {
    id: 12,
    name: 'Path ID Poisoning',
    operation: 'create',
    userId: '../evil/path',
    auth: aliceAuth,
    incoming: validAliceDoc,
    expectedAllowed: false,
  },
];

export function evaluateRuleMirror(tc: DirtyDozenCase): boolean {
  if (tc.operation === 'list') return false;
  if (!tc.auth) return false;
  if (!isValidId(tc.userId)) return false;
  if (tc.auth.uid !== tc.userId) return false;

  if (tc.operation === 'get') return true;
  if (!tc.auth.token.email_verified) return false;

  if (tc.operation === 'create') {
    if (!tc.incoming) return false;
    return (
      isValidUserAccount(tc.incoming, tc.auth) &&
      tc.incoming.uid === tc.userId &&
      tc.incoming.createdAt === SERVER_TIME &&
      tc.incoming.updatedAt === SERVER_TIME
    );
  }

  if (tc.operation === 'update') {
    if (!tc.incoming || !tc.existing) return false;
    return (
      isValidUserAccount(tc.incoming, tc.auth) &&
      tc.incoming.uid === tc.existing.uid &&
      tc.incoming.email === tc.existing.email &&
      tc.incoming.createdAt === tc.existing.createdAt &&
      tc.incoming.updatedAt === SERVER_TIME
    );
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
  const validCreate = evaluateRuleMirror({
    id: 100,
    name: 'Valid Owner Account Creation',
    operation: 'create',
    userId: 'user_alice',
    auth: aliceAuth,
    incoming: validAliceDoc,
    expectedAllowed: true,
  });
  if (!validCreate) {
    throw new Error('Valid owner creation was unexpectedly denied.');
  }
}
