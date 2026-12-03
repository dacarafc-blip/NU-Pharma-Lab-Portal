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
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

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

const LIMITS = {
  uid: { min: 1, max: 128, pattern: /^[a-zA-Z0-9_\-]+$/ },
  email: { min: 3, max: 254 },
  fullName: { min: 2, max: 120 },
  studentNumber: { min: 3, max: 40, pattern: /^[a-zA-Z0-9\- ]+$/ },
  courseSection: { min: 2, max: 60 },
  campus: { min: 2, max: 80 },
  programTrack: { min: 4, max: 60 },
} as const;

interface UserAccountProfile {
  uid: string;
  email: string;
  fullName: string;
  studentNumber: string;
  courseSection: string;
  campus: string;
  programTrack: ProgramTrack;
}

interface AccountFormInput {
  fullName: string;
  studentNumber: string;
  courseSection: string;
  campus: string;
  programTrack: string;
}

let currentUser: User | null = null;
let currentProfile: UserAccountProfile | null = null;
let authMode: 'signup' | 'signin' = 'signup';
let pendingDeleteConfirm = false;
let isBusy = false;

function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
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
  const signOutBtn = byId<HTMLButtonElement>('btn-acct-signout');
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

  if (emailEl) {
    emailEl.textContent = currentUser?.email || '';
  }
  if (fullNameEl) {
    fullNameEl.value = currentProfile?.fullName || currentUser?.displayName || '';
  }
  if (studentNumEl) {
    studentNumEl.value = currentProfile?.studentNumber || '';
  }
  if (sectionEl) {
    sectionEl.value = currentProfile?.courseSection || '';
  }
  if (campusEl) {
    campusEl.value = currentProfile?.campus || 'NU Manila';
  }
  if (trackEl) {
    trackEl.value = currentProfile?.programTrack || 'Both Courses';
  }
  if (saveBtn) {
    saveBtn.textContent = currentProfile ? 'Save Account Changes' : 'Create Account';
  }
  if (existingActions) {
    existingActions.classList.toggle('hidden', !currentProfile);
  }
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
        ? 'Manage your student profile synced with virtual lab reports.'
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
        'Use your Google account (or NU Google Workspace email) to create your student profile. Your name and section will automatically populate digital lab reports.';
    }
    if (googleBtnLabel) googleBtnLabel.textContent = 'Continue with Google to Create Account';
  } else {
    if (modalTitle) modalTitle.textContent = 'Sign In to Your Account';
    if (modalSubtitle) {
      modalSubtitle.textContent = 'Access your saved NU Pharmacy Virtual Laboratory profile.';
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
  const userNameEl = byId('nav-user-name');
  const userMetaEl = byId('nav-user-meta');
  const userAvatarEl = byId('nav-user-initials');

  const stepAuth = byId('acct-step-auth');
  const stepProfile = byId('acct-step-profile');

  if (currentUser) {
    guestNav?.classList.add('hidden');
    userNav?.classList.remove('hidden');

    const displayName =
      currentProfile?.fullName || currentUser.displayName || currentUser.email || 'Student';
    const initials = displayName
      .split(/[\s,]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'NU';

    if (userAvatarEl) userAvatarEl.textContent = initials;
    if (userNameEl) userNameEl.textContent = displayName;
    if (userMetaEl) {
      userMetaEl.textContent = currentProfile
        ? `${currentProfile.courseSection} • ${currentProfile.studentNumber}`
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
  hydrateExperimentLabUI();
}

function hydrateExperimentLabUI(): void {
  // Update optional lab page account badge
  const labBadge = byId('lab-account-badge');
  if (labBadge) {
    if (currentProfile) {
      labBadge.textContent = `👤 ${currentProfile.fullName} (${currentProfile.courseSection})`;
      labBadge.setAttribute('href', 'index.html#account');
      labBadge.classList.remove('hidden');
    } else if (currentUser) {
      labBadge.textContent = '👤 Finish Account Setup';
      labBadge.setAttribute('href', 'index.html#account');
      labBadge.classList.remove('hidden');
    } else {
      labBadge.textContent = '👤 Create Account';
      labBadge.setAttribute('href', 'index.html#create-account');
      labBadge.classList.remove('hidden');
    }
  }

  // Auto-fill Experiment 3 digital report student fields if currently empty
  if (currentProfile) {
    const repName = byId<HTMLInputElement>('rep-name');
    const repSection = byId<HTMLInputElement>('rep-section');
    if (repName && !repName.value.trim()) {
      repName.value = currentProfile.fullName;
      repName.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (repSection && !repSection.value.trim()) {
      repSection.value = currentProfile.courseSection;
      repSection.dispatchEvent(new Event('input', { bubbles: true }));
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
    renderAccountUI();

    if (existing) {
      setBanner('success', `Welcome back, ${existing.fullName}! Your account profile is loaded.`);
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
        'Account created! Your NU Pharmacy profile is saved and synced with lab reports.'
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
    pendingDeleteConfirm = false;
    updateDeleteConfirmUI();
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

function wireEventListeners(): void {
  byId('btn-open-create-account')?.addEventListener('click', () => openAccountModal('signup'));
  byId('btn-hero-create-account')?.addEventListener('click', () => openAccountModal('signup'));
  byId('btn-open-sign-in')?.addEventListener('click', () => openAccountModal('signin'));
  byId('btn-open-my-account')?.addEventListener('click', () => openAccountModal('signin'));
  byId('btn-close-account-modal')?.addEventListener('click', () => closeAccountModal());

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

  byId('btn-acct-signout')?.addEventListener('click', () => {
    void handleSignOut();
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

  // Close modal when clicking backdrop
  byId('modal-account')?.addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) {
      closeAccountModal();
    }
  });

  // Deep-link support from experiment pages (index.html#create-account or #account)
  if (window.location.hash === '#create-account') {
    openAccountModal('signup');
    history.replaceState(null, '', window.location.pathname);
  } else if (window.location.hash === '#account') {
    openAccountModal('signin');
    history.replaceState(null, '', window.location.pathname);
  }
}

function init(): void {
  wireEventListeners();
  renderAccountUI();

  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (!user) {
      currentProfile = null;
      renderAccountUI();
      return;
    }

    try {
      currentProfile = await fetchUserProfile(user.uid);
    } catch (error) {
      console.error(error);
      currentProfile = null;
    }
    renderAccountUI();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
