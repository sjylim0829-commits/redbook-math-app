/**
 * Redbook Math App - 영서중 수학 통합 LMS DB Integration SDK (v3.0 Dual-Backend)
 * - Grade 1 (중1 1~5단원 + 포털 1학년): Firebase Cloud Firestore (redbook-math-lms, Seoul asia-northeast3)
 *   * Compressed per-student/per-unit documents (g1_students, g1_roster, g1_progress, g1_config, g1_commands)
 *   * Native real-time onSnapshot push (0.2s unlock, remote hints, remote pass, live 5x5 monitoring)
 *   * Official Modular Firebase Web SDK v11.10.0 + Firestore REST fallback + auto-detected long-polling
 * - Grade 2 (중2 1~8단원 + 포털 2학년): Supabase PostgreSQL (100% preserved)
 * - Teacher Master Authentication (260523, 260831, 661227)
 */

(function (window) {
  'use strict';

  // --- Firebase Configuration (Grade 1 Primary Backend: Seoul asia-northeast3) ---
  const FIREBASE_SDK_VERSION = '11.10.0';
  const FIREBASE_CONFIG = {
    projectId: 'redbook-math-lms',
    appId: '1:557576541350:web:25d190ae170d72121c1067',
    storageBucket: 'redbook-math-lms.firebasestorage.app',
    apiKey: 'AIzaSyCLhCUB-EUswYmdOlMetGBtN3L1wqXpZBY',
    authDomain: 'redbook-math-lms.firebaseapp.com',
    messagingSenderId: '557576541350'
  };
  const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`;

  // --- Supabase Configuration (Grade 2 Preserved Backend) ---
  const SUPABASE_URL = 'https://agcmetuneycqzhvshmoe.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_r_0ZhunAe99ftol-JqL5qg_ADZ1BH_X';

  // --- Local Cache & Timeout Constants ---
  const LOCAL_CACHE_USER_KEY = 'redbook_current_user';
  const LOCAL_CACHE_USER_KEY_LEGACY = 'redbook_g1_current_user';
  const LOCAL_CACHE_PROGRESS_PREFIX = 'redbook_progress_';

  const DEFAULT_FETCH_TIMEOUT_MS = 6000;
  const AUTH_RETRY_DELAYS_MS = [350, 900];
  const AUTH_RETRY_BUDGET_MS = 9500;

  let firebaseBundlePromise = null;
  let firebaseBundle = null;
  let supabaseClient = null;

  // --- Utility Helpers ---
  function normalizeUnitId(targetUnitId, fallback) {
    const raw = String(targetUnitId || fallback || 'u1').trim().toLowerCase();
    const m = raw.match(/(?:unit|u)(\d)/);
    if (m && m[1]) {
      const n = parseInt(m[1], 10);
      if (n >= 1 && n <= 8) return `u${n}`;
    }
    if (/^u[1-8]$/.test(raw)) return raw;
    return 'u1';
  }

  function normalizeGrade1StudentId(rawId) {
    const s = String(rawId || '').trim();
    if (/^1[0-9]{4}$/.test(s)) return s;
    // Seamlessly rescue legacy non-standard Grade 1 IDs like "10707김창현" -> "10707"
    const m = s.match(/^(1[0-9]{4})/);
    if (m && m[1]) return m[1];
    return null;
  }

  function isTeacherMasterCredential(id, pw) {
    const a = String(id || '').trim();
    const b = String(pw || '').trim();
    return (
      b === '260523' || b === '260831' || b === '661227' ||
      a === '260523' || a === '260831' || a === '661227'
    );
  }

  function clampInt(val, min, max, fallback) {
    const n = parseInt(val, 10);
    if (isNaN(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function createTimeoutFetch(timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
    return async (input, init = {}) => {
      const controller = new AbortController();
      const externalSignal = init && init.signal;
      let onExternalAbort = null;
      if (externalSignal) {
        if (externalSignal.aborted) {
          controller.abort();
        } else {
          onExternalAbort = () => controller.abort();
          externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        }
      }
      const timerId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(input, { ...init, signal: controller.signal });
      } finally {
        clearTimeout(timerId);
        if (externalSignal && onExternalAbort) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
      }
    };
  }

  function withTimeout(promise, timeoutMs, fallbackValue) {
    let timerId = null;
    const timeoutPromise = new Promise((resolve) => {
      timerId = setTimeout(() => resolve({ __timedOut: true, value: fallbackValue }), timeoutMs);
    });
    return Promise.race([
      Promise.resolve(promise).then((v) => ({ __timedOut: false, value: v })),
      timeoutPromise
    ]).finally(() => {
      if (timerId) clearTimeout(timerId);
    });
  }

  function isTransientError(err) {
    if (!err) return false;
    const status = Number(err.status || err.statusCode || err.code || 0);
    if (status >= 500 || status === 429 || status === 408) return true;
    const codeStr = String(err.code || '').toLowerCase();
    if (codeStr === 'unavailable' || codeStr === 'deadline-exceeded' || codeStr === 'aborted' || codeStr === 'resource-exhausted') {
      return true;
    }
    const msg = String(err.message || err || '').toLowerCase();
    return (
      err.name === 'AbortError' ||
      msg.includes('abort') ||
      msg.includes('timeout') ||
      msg.includes('network') ||
      msg.includes('offline') ||
      msg.includes('unavailable') ||
      msg.includes('failed to fetch') ||
      msg.includes('load failed') ||
      msg.includes('internal server error') ||
      msg.includes('bad gateway') ||
      msg.includes('service unavailable') ||
      msg.includes('gateway timeout') ||
      msg.includes('lock') ||
      msg.includes('500') ||
      msg.includes('502') ||
      msg.includes('503') ||
      msg.includes('504')
    );
  }

  // --- Firestore REST Value Decoder & Single-Doc Fallback (if gstatic CDN is slow/blocked) ---
  function decodeFirestoreValue(v) {
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return parseInt(v.integerValue, 10);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return Boolean(v.booleanValue);
    if ('nullValue' in v) return null;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) {
      const arr = (v.arrayValue && Array.isArray(v.arrayValue.values)) ? v.arrayValue.values : [];
      return arr.map(decodeFirestoreValue);
    }
    if ('mapValue' in v) {
      const out = {};
      const fields = (v.mapValue && v.mapValue.fields) ? v.mapValue.fields : {};
      Object.keys(fields).forEach((k) => {
        out[k] = decodeFirestoreValue(fields[k]);
      });
      return out;
    }
    return null;
  }

  function decodeFirestoreDoc(rawDoc) {
    if (!rawDoc || !rawDoc.fields) return null;
    const out = {};
    Object.keys(rawDoc.fields).forEach((k) => {
      out[k] = decodeFirestoreValue(rawDoc.fields[k]);
    });
    return out;
  }

  async function firestoreRestGet(collectionName, docId, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
    const fetcher = createTimeoutFetch(timeoutMs);
    const url = `${FIRESTORE_REST_BASE}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}?key=${encodeURIComponent(FIREBASE_CONFIG.apiKey)}`;
    const resp = await fetcher(url, {
      method: 'GET',
      headers: { Accept: 'application/json' }
    });
    if (resp.status === 404) {
      return null;
    }
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      const err = new Error(`Firestore REST HTTP ${resp.status}: ${errText.slice(0, 160)}`);
      err.status = resp.status;
      throw err;
    }
    const raw = await resp.json();
    return decodeFirestoreDoc(raw);
  }

  // --- Official Firebase Modular Web SDK Loader (Lazy, Single Instance) ---
  async function getFirebase() {
    if (firebaseBundle) return firebaseBundle;
    if (!firebaseBundlePromise) {
      firebaseBundlePromise = (async () => {
        try {
          const [appMod, fsMod] = await Promise.all([
            import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`),
            import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-firestore.js`)
          ]);

          const existingApps = typeof appMod.getApps === 'function' ? appMod.getApps() : [];
          const app = existingApps.find((a) => a.name === 'redbook-g1') || appMod.initializeApp(FIREBASE_CONFIG, 'redbook-g1');

          let db;
          try {
            // Auto-detect long-polling for school Wi-Fi proxies that interrupt HTTP/2 WebChannel streams
            db = fsMod.initializeFirestore(app, {
              experimentalAutoDetectLongPolling: true
            });
          } catch (initErr) {
            db = fsMod.getFirestore(app);
          }

          firebaseBundle = { app, db, fs: fsMod };
          return firebaseBundle;
        } catch (err) {
          console.warn('⚠️ [LMSIntegration] Firebase Modular SDK load failed (REST fallback active):', err);
          firebaseBundlePromise = null;
          return null;
        }
      })();
    }
    const raced = await withTimeout(firebaseBundlePromise, 5500, null);
    return raced.__timedOut ? null : raced.value;
  }

  // --- Supabase Client Loader (Preserved for Grade 2) ---
  async function directSupabaseRestSelect(tableAndQuery, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
    const fetcher = createTimeoutFetch(timeoutMs);
    const resp = await fetcher(`${SUPABASE_URL}/rest/v1/${tableAndQuery}`, {
      method: 'GET',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        Accept: 'application/json'
      }
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      const err = new Error(`HTTP ${resp.status}: ${errText.slice(0, 160)}`);
      err.status = resp.status;
      throw err;
    }
    return await resp.json();
  }

  function getSupabase() {
    if (!supabaseClient && typeof window.supabase !== 'undefined' && typeof window.supabase.createClient === 'function') {
      try {
        supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
            storageKey: 'redbook-g1-no-auth'
          },
          global: {
            fetch: createTimeoutFetch(DEFAULT_FETCH_TIMEOUT_MS)
          }
        });
      } catch (err) {
        console.warn('⚠️ [LMSIntegration] Supabase init warning:', err);
      }
    }
    return supabaseClient;
  }

  // =========================================================================
  // LMSIntegration Public Singleton (100% Backwards-Compatible API)
  // =========================================================================
  const LMSIntegration = {
    unitId: 'u1',
    currentUser: null,
    onStudentLoadedCallback: null,

    // In-memory caches & real-time unsubscribe handles
    _cloudCompletedMap: {},
    _cachedUnlockStep: null,
    _cachedUnlockFetchedAt: 0,
    _cachedUnlockUnit: null,
    _cachedRosterG1: null,
    _cachedRosterG1At: 0,
    _liveProgressCache: {},
    _monitorUnsubs: {},

    lastKnownUnlockStep: null,
    unlockSyncIntervalId: null,
    unlockSyncUnsub: null,
    unlockSyncInFlight: false,

    autoSaveIntervalId: null,
    lastAutoSaveSig: '',
    lastSavedRemoteSig: '',
    lastSavedRemoteTime: 0,

    teacherCommandIntervalId: null,
    teacherCommandUnsub: null,
    teacherCommandInFlight: false,

    getBackendInfo() {
      return {
        grade1: 'firebase-firestore',
        projectId: FIREBASE_CONFIG.projectId,
        region: 'asia-northeast3',
        sdkVersion: FIREBASE_SDK_VERSION,
        grade2: 'supabase'
      };
    },

    init(options) {
      options = options || {};
      if (options.unitId) {
        this.unitId = normalizeUnitId(options.unitId, 'u1');
      }
      if (typeof options.onStudentLoaded === 'function') {
        this.onStudentLoadedCallback = options.onStudentLoaded;
      }

      const cached = this.getCurrentUserFromCache();
      if (cached) {
        this.currentUser = cached;
      }

      // Pre-warm Firebase SDK asynchronously on Grade 1 pages without blocking render
      const isG1Page = (typeof window.location !== 'undefined' && /g1_|portal\.html/i.test(window.location.pathname || ''));
      if (isG1Page) {
        getFirebase().catch(() => {});
      }

      // Handle iframe postMessage handshake
      if (!this._messageListenerBound) {
        this._messageListenerBound = true;
        window.addEventListener('message', (event) => {
          if (!event.data || typeof event.data !== 'object') return;
          if (event.data.type === 'MATH_LMS_INIT_STUDENT' && event.data.student) {
            const st = event.data.student;
            const normId = normalizeGrade1StudentId(st.id) || String(st.id || '').trim();
            this.setCurrentUser({
              id: normId,
              name: String(st.name || '').trim(),
              grade: String(st.grade || '1').trim(),
              classNum: String(st.classNum || st.class_num || '1').trim(),
              role: st.role || 'student'
            });
            if (this.onStudentLoadedCallback) {
              this.onStudentLoadedCallback(this.currentUser);
            }
          }
        });
      }

      if (window.parent && window.parent !== window) {
        try {
          window.parent.postMessage({ type: 'MATH_LMS_REQUEST_STUDENT_INFO' }, '*');
        } catch (e) {}
      }
    },

    setUnitId(unitId) {
      if (unitId) this.unitId = normalizeUnitId(unitId, this.unitId);
    },

    getCurrentUserFromCache() {
      try {
        const raw = localStorage.getItem(LOCAL_CACHE_USER_KEY) || localStorage.getItem(LOCAL_CACHE_USER_KEY_LEGACY);
        if (raw) return JSON.parse(raw);
      } catch (e) {}
      return null;
    },

    setCurrentUser(userObj) {
      this.currentUser = userObj;
      try {
        if (userObj) {
          const jsonStr = JSON.stringify(userObj);
          localStorage.setItem(LOCAL_CACHE_USER_KEY, jsonStr);
          localStorage.setItem(LOCAL_CACHE_USER_KEY_LEGACY, jsonStr);
        } else {
          localStorage.removeItem(LOCAL_CACHE_USER_KEY);
          localStorage.removeItem(LOCAL_CACHE_USER_KEY_LEGACY);
        }
      } catch (e) {}
    },

    logout() {
      this.stopTeacherCommandSync();
      this.stopUnlockBoundarySync();
      this.stopClassMonitoringSync();
      this.setCurrentUser(null);
    },

    // =========================================================================
    // 1. Dual-Backend Authentication (Grade 1 -> Firebase Firestore, Grade 2 -> Supabase)
    // =========================================================================
    async loginStudent(studentId, password) {
      const cleanId = String(studentId || '').trim();
      const cleanPw = String(password || '').trim();

      if (!cleanId || !cleanPw) {
        return { success: false, message: '학번과 비밀번호를 모두 입력해 주세요.' };
      }

      // Teacher Master Passwords
      if (isTeacherMasterCredential(cleanId, cleanPw)) {
        const masterUser = {
          id: '260523',
          name: '임종윤 선생님',
          grade: '1',
          classNum: '1',
          role: 'teacher'
        };
        this.setCurrentUser(masterUser);
        return { success: true, user: masterUser, message: '선생님 마스터 비밀번호로 인증되었습니다.' };
      }

      const normG1Id = normalizeGrade1StudentId(cleanId);
      if (normG1Id) {
        return await this._loginGrade1Firebase(normG1Id, cleanPw);
      }

      // Non-Grade-1 (e.g. Grade 2 2xxxx): preserve Supabase authentication untouched
      return await this._loginGrade2Supabase(cleanId, cleanPw);
    },

    async _loginGrade1Firebase(normId, cleanPw) {
      let dbError = null;
      let studentRow = null;
      let dbResponded = false;

      const queryOnce = async () => {
        // Fast path: direct Firestore REST single-doc GET (no SDK bootstrap wait on cold login!)
        // or Modular SDK if already warm. Both hit the exact same Seoul asia-northeast3 endpoint.
        if (firebaseBundle && firebaseBundle.db) {
          const { db, fs } = firebaseBundle;
          const raced = await withTimeout(fs.getDoc(fs.doc(db, 'g1_students', normId)), DEFAULT_FETCH_TIMEOUT_MS, { __err: new Error('Firestore timeout') });
          if (raced.__timedOut) {
            const e = new Error('Firestore request timeout');
            e.name = 'AbortError';
            throw e;
          }
          const snap = raced.value;
          return snap && snap.exists() ? snap.data() : null;
        }
        return await firestoreRestGet('g1_students', normId, DEFAULT_FETCH_TIMEOUT_MS);
      };

      const startedAt = Date.now();
      for (let attempt = 0; attempt <= AUTH_RETRY_DELAYS_MS.length; attempt++) {
        try {
          studentRow = await queryOnce();
          dbResponded = true;
          dbError = null;
          break;
        } catch (err) {
          dbError = err;
          console.warn(`[LMSIntegration-Firebase] Login attempt ${attempt + 1} failed:`, err);
          const withinBudget = (Date.now() - startedAt) < AUTH_RETRY_BUDGET_MS;
          if (attempt < AUTH_RETRY_DELAYS_MS.length && withinBudget && isTransientError(err)) {
            await new Promise((r) => setTimeout(r, AUTH_RETRY_DELAYS_MS[attempt]));
            continue;
          }
          break;
        }
      }

      if (dbResponded) {
        if (studentRow) {
          if (String(studentRow.password || '').trim() === cleanPw) {
            const userObj = {
              id: String(studentRow.id || normId).trim(),
              name: String(studentRow.name || `학생 ${normId}`).trim(),
              grade: '1',
              classNum: String(studentRow.class_num || normId.slice(2, 3) || '1'),
              role: 'student'
            };
            this.setCurrentUser(userObj);
            // Warm up Firebase Modular SDK in background for real-time onSnapshot listeners
            getFirebase().catch(() => {});
            return { success: true, user: userObj, message: `환영합니다, ${userObj.name}님!` };
          }
          return { success: false, errorType: 'invalid_password', message: '비밀번호가 일치하지 않습니다.' };
        }
        return {
          success: false,
          errorType: 'not_found',
          message: '영서중 수학 LMS DB에 등록되지 않은 학번이거나 비밀번호가 올바르지 않습니다.'
        };
      }

      if (dbError) {
        return {
          success: false,
          errorType: 'network',
          message: '서버 응답이 지연되고 있습니다. 와이파이 연결을 확인한 뒤 잠시 후 다시 로그인해 주세요.'
        };
      }

      return {
        success: false,
        errorType: 'not_found',
        message: '영서중 수학 LMS DB에 등록되지 않은 학번이거나 비밀번호가 올바르지 않습니다.'
      };
    },

    async _loginGrade2Supabase(cleanId, cleanPw) {
      let dbError = null;
      let studentRow = null;
      let dbResponded = false;

      const queryStudentOnce = async () => {
        const sb = getSupabase();
        if (sb) {
          const { data, error, status } = await sb
            .from('students')
            .select('id, name, password, grade, class_num')
            .eq('id', cleanId)
            .maybeSingle();
          if (error) {
            if (status && !error.status) error.status = status;
            throw error;
          }
          return data || null;
        }
        const rows = await directSupabaseRestSelect(
          `students?select=id,name,password,grade,class_num&id=eq.${encodeURIComponent(cleanId)}&limit=1`,
          DEFAULT_FETCH_TIMEOUT_MS
        );
        return (Array.isArray(rows) && rows.length > 0) ? rows[0] : null;
      };

      const startedAt = Date.now();
      for (let attempt = 0; attempt <= AUTH_RETRY_DELAYS_MS.length; attempt++) {
        try {
          studentRow = await queryStudentOnce();
          dbResponded = true;
          dbError = null;
          break;
        } catch (err) {
          dbError = err;
          console.warn(`[LMSIntegration-Supabase] Grade 2 login attempt ${attempt + 1} failed:`, err);
          const withinBudget = (Date.now() - startedAt) < AUTH_RETRY_BUDGET_MS;
          if (attempt < AUTH_RETRY_DELAYS_MS.length && withinBudget && isTransientError(err)) {
            await new Promise((r) => setTimeout(r, AUTH_RETRY_DELAYS_MS[attempt]));
            continue;
          }
          break;
        }
      }

      if (dbResponded && studentRow) {
        if (String(studentRow.password || '').trim() === cleanPw) {
          const userObj = {
            id: String(studentRow.id).trim(),
            name: String(studentRow.name || `학생 ${cleanId}`).trim(),
            grade: String(studentRow.grade || '2'),
            classNum: String(studentRow.class_num || cleanId.slice(2, 3) || '1'),
            role: 'student'
          };
          this.setCurrentUser(userObj);
          return { success: true, user: userObj, message: `환영합니다, ${userObj.name}님!` };
        }
        return { success: false, errorType: 'invalid_password', message: '비밀번호가 일치하지 않습니다.' };
      }

      // Fallback cache check (if mathlab_students_cache exists)
      try {
        const cachedStudentsRaw = localStorage.getItem('mathlab_students_cache');
        if (cachedStudentsRaw) {
          const cachedStudents = JSON.parse(cachedStudentsRaw);
          const matched = cachedStudents.find((s) => String(s.id).trim() === cleanId);
          if (matched && String(matched.password).trim() === cleanPw) {
            const userObj = {
              id: matched.id,
              name: matched.name,
              grade: String(matched.grade || '2'),
              classNum: String(matched.classNum || cleanId.slice(2, 3) || '1'),
              role: 'student'
            };
            this.setCurrentUser(userObj);
            return { success: true, user: userObj, message: `환영합니다, ${userObj.name}님!` };
          }
        }
      } catch (e) {}

      if (dbError && !dbResponded) {
        return {
          success: false,
          errorType: 'network',
          message: '서버 응답이 지연되고 있습니다. 와이파이 연결을 확인한 뒤 잠시 후 다시 로그인해 주세요.'
        };
      }

      return {
        success: false,
        errorType: 'not_found',
        message: '영서중 수학 LMS DB에 등록되지 않은 학번이거나 비밀번호가 올바르지 않습니다.'
      };
    },

    // =========================================================================
    // 2. Grade 1 Student Progress Load & Upsert (Firebase Firestore: 1 doc per unit+student)
    // =========================================================================
    async loadStudentProgress(studentId, targetUnitId) {
      if (!studentId) return { lastSubStep: '0-1', completedSteps: [], visitedSteps: [] };
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      const cleanId = normalizeGrade1StudentId(studentId) || String(studentId).trim();
      const localCacheKey = `${LOCAL_CACHE_PROGRESS_PREFIX}${uId}_${cleanId}`;
      const localProg = this.getProgressFromLocal(localCacheKey) || { lastSubStep: '0-1', completedSteps: [], visitedSteps: [] };

      const completedSet = new Set(Array.isArray(localProg.completedSteps) ? localProg.completedSteps : []);
      const visitedSet = new Set(Array.isArray(localProg.visitedSteps) ? localProg.visitedSteps : []);
      if (localProg.lastSubStep) visitedSet.add(localProg.lastSubStep);

      let dbLastStep = null;
      let dbUpdatedAt = null;
      const docId = `${uId}_${cleanId}`;

      if (/^1[0-9]{4}$/.test(cleanId)) {
        try {
          let docData = null;
          if (firebaseBundle && firebaseBundle.db) {
            const { db, fs } = firebaseBundle;
            const raced = await withTimeout(fs.getDoc(fs.doc(db, 'g1_progress', docId)), 5500, null);
            if (!raced.__timedOut && raced.value && raced.value.exists()) {
              docData = raced.value.data();
            }
          } else {
            docData = await firestoreRestGet('g1_progress', docId, 5500);
          }

          if (docData) {
            if (Array.isArray(docData.completedSteps)) {
              docData.completedSteps.forEach((c) => {
                if (typeof c === 'string' && c.trim()) {
                  completedSet.add(c.trim());
                  visitedSet.add(c.trim());
                }
              });
              this._cloudCompletedMap[docId] = new Set(docData.completedSteps.filter((c) => typeof c === 'string' && c.trim()));
            }
            if (typeof docData.lastSubStep === 'string' && docData.lastSubStep.trim()) {
              dbLastStep = docData.lastSubStep.trim();
              visitedSet.add(dbLastStep);
            }
            if (docData.updatedAt) {
              dbUpdatedAt = String(docData.updatedAt);
            }
          }
        } catch (err) {
          console.warn('[Firebase DB] Error loading student progress:', err);
        }
      }

      const mergedCompleted = Array.from(completedSet);
      const mergedVisited = Array.from(visitedSet);

      let resolvedLastStep = '0-1';
      if (dbLastStep && dbLastStep !== '0-1') {
        resolvedLastStep = dbLastStep;
      } else if (localProg.lastSubStep && localProg.lastSubStep !== '0-1') {
        resolvedLastStep = localProg.lastSubStep;
      } else if (dbLastStep) {
        resolvedLastStep = dbLastStep;
      } else if (localProg.lastSubStep) {
        resolvedLastStep = localProg.lastSubStep;
      }

      const progressObj = {
        lastSubStep: resolvedLastStep,
        completedSteps: mergedCompleted,
        visitedSteps: mergedVisited,
        updatedAt: dbUpdatedAt || new Date().toISOString()
      };
      this.saveProgressToLocal(localCacheKey, progressObj);
      console.log(`🔥 [Firebase LMS] Loaded progress for ${cleanId} (${uId}): ${mergedCompleted.length} completed, last=${resolvedLastStep}`);
      return progressObj;
    },

    async saveStudentProgress(subStepCode, data = {}, targetUnitId) {
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      let rawId = '10101';
      let studentName = '학생';
      let classNum = 1;

      const activeUser = this.currentUser || this.getCurrentUserFromCache();
      if (data.studentId) {
        rawId = String(data.studentId).trim();
        studentName = data.studentName || ((activeUser && String(activeUser.id) === rawId) ? activeUser.name : `학생 ${rawId}`);
        classNum = clampInt(data.classNum || rawId.slice(2, 3), 1, 15, 1);
      } else if (activeUser && activeUser.id) {
        rawId = String(activeUser.id).trim();
        studentName = activeUser.name || `학생 ${rawId}`;
        classNum = clampInt(activeUser.classNum || rawId.slice(2, 3), 1, 15, 1);
      }

      if (isTeacherMasterCredential(rawId, '')) {
        return { lastSubStep: subStepCode || '0-1', completedSteps: Array.isArray(data.completedSteps) ? data.completedSteps : [], visitedSteps: [] };
      }

      const cleanId = normalizeGrade1StudentId(rawId) || rawId;
      const docId = `${uId}_${cleanId}`;
      const localCacheKey = `${LOCAL_CACHE_PROGRESS_PREFIX}${uId}_${cleanId}`;
      const existing = this.getProgressFromLocal(localCacheKey) || { lastSubStep: '0-1', completedSteps: [], visitedSteps: [] };
      const completedSet = new Set(Array.isArray(existing.completedSteps) ? existing.completedSteps : []);
      const visitedSet = new Set(Array.isArray(existing.visitedSteps) ? existing.visitedSteps : []);

      // Merge cloud-known completed steps so completedSteps is always monotonic
      const cloudSet = this._cloudCompletedMap[docId];
      if (cloudSet) {
        cloudSet.forEach((c) => completedSet.add(c));
      }

      if (Array.isArray(data.completedSteps)) {
        data.completedSteps.forEach((c) => {
          const s = String(c || '').trim();
          if (s && s.length <= 24) {
            completedSet.add(s);
            visitedSet.add(s);
          }
        });
      }

      const safeStep = String(subStepCode || existing.lastSubStep || '0-1').trim().slice(0, 24) || '0-1';
      visitedSet.add(safeStep);

      const score = clampInt(typeof data.score === 'number' ? Math.round(data.score) : 0, 0, 100, 0);
      const isCompletedSubmission = (score >= 100 || data.completed === true);
      if (isCompletedSubmission) {
        completedSet.add(safeStep);
      }

      const updatedCompleted = Array.from(completedSet).filter((c) => typeof c === 'string' && c.length >= 1 && c.length <= 24).slice(0, 150);
      const updatedVisited = Array.from(visitedSet);
      const nowIso = new Date().toISOString();

      const progressObj = {
        lastSubStep: safeStep,
        completedSteps: updatedCompleted,
        visitedSteps: updatedVisited,
        updatedAt: nowIso
      };

      // 1. Always save locally first
      this.saveProgressToLocal(localCacheKey, progressObj);
      this._cloudCompletedMap[docId] = new Set(updatedCompleted);

      if (data.skipRemote || data.isNavigationOnly) {
        return progressObj;
      }

      // Only valid 5-digit Grade 1 student IDs write to Firestore g1_progress
      if (!/^1[0-9]{4}$/.test(cleanId)) {
        return progressObj;
      }

      // Clean answer text (strip legacy [진도:...] suffix to keep Firestore docs ultra-compact)
      const cleanAnswer = String(data.answerText || '').replace(/\s*\[진도:[^\]]*\]/g, '').trim().slice(0, 3500);
      let unitPrefix = '[중1-1 소인수분해]';
      if (uId === 'u2') unitPrefix = '[중1-2 정수와 유리수]';
      else if (uId === 'u3') unitPrefix = '[중1-3 문자와 식]';
      else if (uId === 'u4') unitPrefix = '[중1-4 좌표평면]';
      else if (uId === 'u5') unitPrefix = '[중1-5 도형의 기초]';

      const activityTitle = String(data.activityTitle || `${unitPrefix} [단계: ${safeStep}]`).trim().slice(0, 180);

      let eventType = 'visit';
      if (isCompletedSubmission || activityTitle.includes('교사 패스') || activityTitle.includes('원격 패스')) {
        eventType = 'pass';
      } else if (score === 5 || activityTitle.includes('오답') || cleanAnswer.includes('오답')) {
        eventType = 'wrong';
      } else if (score === 30 || activityTitle.includes('작성 중') || activityTitle.includes('자동저장')) {
        eventType = 'draft';
      }

      // Deduplicate identical remote writes within 3 seconds
      const remoteSig = `${cleanId}|${uId}|${safeStep}|${score}|${eventType}|${cleanAnswer}|${updatedCompleted.length}`;
      const nowMs = Date.now();
      if (remoteSig === this.lastSavedRemoteSig && (nowMs - this.lastSavedRemoteTime) < 3000) {
        return progressObj;
      }
      this.lastSavedRemoteSig = remoteSig;
      this.lastSavedRemoteTime = nowMs;

      const safeName = String(studentName || `학생 ${cleanId}`).trim().slice(0, 40) || `학생 ${cleanId}`;

      try {
        const fb = await getFirebase();
        if (fb && fb.db) {
          const { db, fs } = fb;
          const docRef = fs.doc(db, 'g1_progress', docId);
          // Use atomic arrayUnion(...) so completedSteps is ALWAYS monotonic across devices/tabs
          const completedField = updatedCompleted.length > 0 ? fs.arrayUnion(...updatedCompleted) : [];
          const payload = {
            unitId: uId,
            studentId: cleanId,
            studentName: safeName,
            grade: 1,
            classNum: classNum,
            lastSubStep: safeStep,
            completedSteps: completedField,
            latestAnswer: cleanAnswer,
            latestScore: score,
            latestEventType: eventType,
            latestTitle: activityTitle,
            updatedAt: nowIso
          };

          if (isCompletedSubmission && cleanAnswer && !safeStep.includes('.')) {
            payload.passedAnswers = {
              [safeStep]: cleanAnswer.slice(0, 200)
            };
          }

          await fs.setDoc(docRef, payload, { merge: true });
          console.log(`🔥 [Firebase DB] Upserted g1_progress/${docId}: step=${safeStep}, score=${score}, event=${eventType}`);
        }
      } catch (e) {
        console.warn('[Firebase DB] Save progress error:', e);
      }

      if (window.parent && window.parent !== window) {
        try {
          window.parent.postMessage({
            type: 'MATH_LMS_SUBMIT',
            activityTitle: activityTitle,
            answerText: cleanAnswer,
            score: score,
            submittedAt: nowIso
          }, '*');
        } catch (e) {}
      }

      return progressObj;
    },

    getProgressFromLocal(cacheKey) {
      try {
        const raw = localStorage.getItem(cacheKey);
        if (raw) return JSON.parse(raw);
      } catch (e) {}
      return null;
    },

    saveProgressToLocal(cacheKey, progressObj) {
      try {
        localStorage.setItem(cacheKey, JSON.stringify(progressObj));
      } catch (e) {}
    },

    // =========================================================================
    // 3. Teacher Global Unlock Boundary (Firebase Firestore + Real-Time onSnapshot)
    // =========================================================================
    async saveGlobalUnlockStep(stepCode, targetUnitId) {
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      const cleanStep = String(stepCode || '0-1').trim().slice(0, 24) || '0-1';
      const nowIso = new Date().toISOString();

      this._cachedUnlockStep = cleanStep;
      this._cachedUnlockFetchedAt = Date.now();
      this._cachedUnlockUnit = uId;
      this.lastKnownUnlockStep = cleanStep;

      try {
        localStorage.setItem(`redbook_g1_${uId}_global_unlock_step`, cleanStep);
      } catch (e) {}

      try {
        const fb = await getFirebase();
        if (fb && fb.db) {
          const { db, fs } = fb;
          await fs.setDoc(
            fs.doc(db, 'g1_config', `unlock_${uId}`),
            {
              unitId: uId,
              stepCode: cleanStep,
              updatedAt: nowIso,
              updatedBy: 'teacher'
            },
            { merge: true }
          );
          console.log(`🔥 [Firebase DB] Saved unlock boundary g1_config/unlock_${uId}:`, cleanStep);
        }
      } catch (e) {
        console.warn('[Firebase DB] Save unlock step error:', e);
      }
    },

    async loadGlobalUnlockStep(targetUnitId, options = {}) {
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      const forceRefresh = !!(options && options.force);

      let localSaved = '0-1';
      try {
        localSaved = localStorage.getItem(`redbook_g1_${uId}_global_unlock_step`) || '0-1';
      } catch (e) {}

      if (!forceRefresh && this._cachedUnlockStep && this._cachedUnlockUnit === uId && (Date.now() - this._cachedUnlockFetchedAt) < 10000) {
        return this._cachedUnlockStep;
      }

      try {
        let docData = null;
        if (firebaseBundle && firebaseBundle.db) {
          const { db, fs } = firebaseBundle;
          const raced = await withTimeout(fs.getDoc(fs.doc(db, 'g1_config', `unlock_${uId}`)), 5000, null);
          if (!raced.__timedOut && raced.value && raced.value.exists()) {
            docData = raced.value.data();
          }
        } else {
          docData = await firestoreRestGet('g1_config', `unlock_${uId}`, 5000);
        }

        if (docData && typeof docData.stepCode === 'string' && docData.stepCode.trim()) {
          const dbStep = docData.stepCode.trim();
          this._cachedUnlockStep = dbStep;
          this._cachedUnlockFetchedAt = Date.now();
          this._cachedUnlockUnit = uId;
          try { localStorage.setItem(`redbook_g1_${uId}_global_unlock_step`, dbStep); } catch (e) {}
          return dbStep;
        }
      } catch (e) {
        console.warn('[Firebase DB] Load unlock step error:', e);
      }

      return localSaved;
    },

    stopUnlockBoundarySync() {
      if (this.unlockSyncUnsub) {
        try { this.unlockSyncUnsub(); } catch (e) {}
        this.unlockSyncUnsub = null;
      }
      if (this.unlockSyncIntervalId) {
        clearInterval(this.unlockSyncIntervalId);
        this.unlockSyncIntervalId = null;
      }
      this.unlockSyncInFlight = false;
    },

    startUnlockBoundarySync(onUpdateCallback, intervalMs = 15000, targetUnitId) {
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      this.stopUnlockBoundarySync();

      // Primary: True real-time Firestore onSnapshot listener (0.2s instant push, zero polling!)
      const startRealtime = async () => {
        const fb = await getFirebase();
        if (fb && fb.db) {
          const { db, fs } = fb;
          const ref = fs.doc(db, 'g1_config', `unlock_${uId}`);
          this.unlockSyncUnsub = fs.onSnapshot(
            ref,
            (snap) => {
              if (!snap.exists()) return;
              const d = snap.data();
              const latestStep = d && typeof d.stepCode === 'string' ? d.stepCode.trim() : '';
              if (!latestStep) return;

              this._cachedUnlockStep = latestStep;
              this._cachedUnlockFetchedAt = Date.now();
              this._cachedUnlockUnit = uId;
              try { localStorage.setItem(`redbook_g1_${uId}_global_unlock_step`, latestStep); } catch (e) {}

              if (latestStep !== this.lastKnownUnlockStep) {
                this.lastKnownUnlockStep = latestStep;
                if (typeof onUpdateCallback === 'function') {
                  onUpdateCallback(latestStep);
                }
              }
            },
            (err) => {
              console.warn('[Firebase DB] unlock onSnapshot warning:', err);
            }
          );
          return;
        }

        // Fallback if CDN blocked: lightweight REST polling
        const safeInterval = Math.max(15000, Number(intervalMs) || 15000);
        this.unlockSyncIntervalId = setInterval(async () => {
          if (this.unlockSyncInFlight) return;
          if (typeof document !== 'undefined' && document.hidden) return;
          this.unlockSyncInFlight = true;
          try {
            const latestStep = await this.loadGlobalUnlockStep(uId, { force: true });
            if (latestStep && latestStep !== this.lastKnownUnlockStep) {
              this.lastKnownUnlockStep = latestStep;
              if (typeof onUpdateCallback === 'function') onUpdateCallback(latestStep);
            }
          } catch (e) {
          } finally {
            this.unlockSyncInFlight = false;
          }
        }, safeInterval);
      };

      startRealtime();
    },

    startPeriodicAutoSave(getFormStateFn, intervalMs = 15000, targetUnitId) {
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      if (this.autoSaveIntervalId) {
        clearInterval(this.autoSaveIntervalId);
      }

      this.autoSaveIntervalId = setInterval(() => {
        try {
          if (typeof getFormStateFn === 'function') {
            const info = getFormStateFn();
            if (info && info.subStep) {
              const ans = String(info.answerText || '').trim();
              const sig = `${info.subStep}|${ans}`;
              const skipRemote = (!ans || sig === this.lastAutoSaveSig);
              if (ans) this.lastAutoSaveSig = sig;
              this.saveStudentProgress(info.subStep, {
                studentId: info.studentId,
                studentName: info.studentName,
                answerText: ans,
                score: info.score || 0,
                completedSteps: info.completedSteps,
                skipRemote: skipRemote
              }, uId);
            }
          }
        } catch (e) {}
      }, intervalMs);
    },

    // =========================================================================
    // 4. Helper Formatters (Preserved for Full Compatibility)
    // =========================================================================
    formatRelativeTime(isoStr) {
      if (!isoStr) return '미접속';
      const ts = new Date(isoStr).getTime();
      if (isNaN(ts)) return '미접속';
      const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
      if (diffSec < 60) return '방금 전';
      const diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return `${diffMin}분 전`;
      const diffHr = Math.floor(diffMin / 60);
      if (diffHr < 24) return `${diffHr}시간 전`;
      const diffDay = Math.floor(diffHr / 24);
      return `${diffDay}일 전`;
    },

    extractSubStepFromTitle(title) {
      const stripped = String(title || '').replace(/\[중\d-\d[^\]]*\]/g, '').trim();
      const labeled = stripped.match(/(?:단계|작성 중|활동 중|오답 시도|교사 패스|교사 원격 패스)\]?[:\s]+(?:단계\s*)?([0-9]+-[0-9]+)/);
      if (labeled && labeled[1]) return labeled[1];
      const hyphen = stripped.match(/\b([0-9]-[0-9]{1,2})\b/);
      if (hyphen && hyphen[1]) return hyphen[1];
      const legacySec = stripped.match(/^\d\.([1-6])\s+(\d{1,2})\./);
      if (legacySec && legacySec[1] && legacySec[2]) return `${legacySec[1]}-${legacySec[2]}`;
      const legacyZero = stripped.match(/^0\.\s*되짚어\s*보기\s*(\d)/);
      if (legacyZero && legacyZero[1]) return `0-${legacyZero[1]}`;
      return null;
    },

    matchesUnitTitle(title, uId) {
      const normU = normalizeUnitId(uId, 'u4');
      const t = String(title || '');
      if (normU === 'u1') return t.includes('소인수분해') || t.includes('[중1-1') || t.includes('u1');
      if (normU === 'u2') return t.includes('정수와 유리수') || t.includes('[중1-2') || t.includes('u2');
      if (normU === 'u3') return t.includes('문자와 식') || t.includes('[중1-3') || t.includes('u3');
      if (normU === 'u5') return t.includes('도형의 기초') || t.includes('[중1-5') || t.includes('u5');
      return t.includes('좌표평면') || t.includes('[중1-4') || t.includes('u4') ||
        (!t.includes('소인수분해') && !t.includes('정수와 유리수') && !t.includes('문자와 식') && !t.includes('도형의 기초') &&
         !t.includes('[중1-1') && !t.includes('[중1-2') && !t.includes('[중1-3') && !t.includes('[중1-5'));
    },

    // =========================================================================
    // 5. Teacher 5x5 Live Monitoring (Firestore Roster + Real-Time onSnapshot Cache)
    // =========================================================================
    stopClassMonitoringSync() {
      Object.keys(this._monitorUnsubs).forEach((k) => {
        try { this._monitorUnsubs[k](); } catch (e) {}
      });
      this._monitorUnsubs = {};
      this._liveProgressCache = {};
    },

    async _ensureMonitoringStream(uId) {
      if (this._monitorUnsubs[uId] && this._liveProgressCache[uId]) {
        return this._liveProgressCache[uId];
      }
      const fb = await getFirebase();
      if (!fb || !fb.db) return null;
      const { db, fs } = fb;

      return await new Promise((resolve) => {
        let settled = false;
        const map = new Map();
        const q = fs.query(fs.collection(db, 'g1_progress'), fs.where('unitId', '==', uId));

        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(map);
          }
        }, 6000);

        const unsub = fs.onSnapshot(
          q,
          (snap) => {
            snap.docChanges().forEach((change) => {
              const d = change.doc.data();
              const sid = String(d && d.studentId ? d.studentId : '').trim();
              if (!sid) return;
              if (change.type === 'removed') {
                map.delete(sid);
              } else {
                map.set(sid, d);
              }
            });
            this._liveProgressCache[uId] = map;
            const isFromCache = !!(snap.metadata && snap.metadata.fromCache);
            if (!settled && !isFromCache) {
              settled = true;
              clearTimeout(timer);
              resolve(map);
            }
          },
          (err) => {
            console.warn('[Firebase DB] monitoring onSnapshot error:', err);
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(null);
            }
          }
        );

        this._monitorUnsubs[uId] = unsub;
      });
    },

    async loadClassMonitoringData(targetUnitId, totalStepsCount = 81) {
      const uId = normalizeUnitId(targetUnitId, this.unitId || 'u4');

      try {
        // 1. Load password-free Grade 1 roster (cached 5 minutes -> 1 doc read per session!)
        const rosterFresh = Array.isArray(this._cachedRosterG1) && (Date.now() - this._cachedRosterG1At) < 300000;
        const rosterPromise = rosterFresh
          ? Promise.resolve(this._cachedRosterG1)
          : (async () => {
              const fb = await getFirebase();
              let rosterDoc = null;
              if (fb && fb.db) {
                const snap = await fb.fs.getDoc(fb.fs.doc(fb.db, 'g1_roster', 'grade1'));
                if (snap.exists()) rosterDoc = snap.data();
              } else {
                rosterDoc = await firestoreRestGet('g1_roster', 'grade1', 5000);
              }
              const list = (rosterDoc && Array.isArray(rosterDoc.students)) ? rosterDoc.students : [];
              if (list.length > 0) {
                this._cachedRosterG1 = list;
                this._cachedRosterG1At = Date.now();
              }
              return list;
            })();

        // 2. Attach (or reuse) real-time onSnapshot progress cache for unitId -> 0 extra reads on tick!
        const progressMapPromise = this._ensureMonitoringStream(uId);

        const [rosterList, progressMap] = await Promise.all([rosterPromise, progressMapPromise]);
        if (!progressMap && (!rosterList || rosterList.length === 0)) {
          return { students: [], fetchedAt: new Date().toISOString(), isCloudConnected: false };
        }

        const rosterMap = new Map();
        (rosterList || []).forEach((st) => {
          const sid = String(st.id || '').trim();
          if (!/^1[0-9]{4}$/.test(sid)) return;
          const cNum = clampInt(st.class_num || sid.charAt(2), 1, 15, 1);
          rosterMap.set(sid, {
            id: sid,
            name: String(st.name || `학생 ${sid}`).trim(),
            classNum: cNum,
            step: '0-1',
            status: 'inactive',
            hasActivity: false,
            completedSteps: [],
            completedCount: 0,
            score: 0,
            wrongCount: 0,
            ans: '아직 접속 기록 없음',
            lastSubmittedAt: null,
            lastActive: '미접속',
            point: null
          });
        });

        if (progressMap) {
          progressMap.forEach((doc, sid) => {
            if (!/^1[0-9]{4}$/.test(sid)) return;
            const completedSteps = Array.isArray(doc.completedSteps) ? doc.completedSteps : [];
            const completedSet = new Set(completedSteps);
            const completedCount = completedSteps.length;
            const step = String(doc.lastSubStep || '0-1').trim();
            const progressPct = Math.min(100, Math.round((completedCount / Math.max(1, totalStepsCount)) * 100));
            const evt = String(doc.latestEventType || 'visit');
            const isPass = (completedSet.has(step) || evt === 'pass' || Number(doc.latestScore || 0) >= 100);
            const isWrong = (evt === 'wrong');

            let status = 'active';
            if (isPass) status = 'submitted';
            else if (isWrong) status = 'stuck';

            const base = rosterMap.get(sid) || {
              id: sid,
              name: String(doc.studentName || `학생 ${sid}`).trim(),
              classNum: clampInt(doc.classNum || sid.charAt(2), 1, 15, 1)
            };

            const cleanAns = String(doc.latestAnswer || '').trim();
            rosterMap.set(sid, {
              id: sid,
              name: base.name || String(doc.studentName || `학생 ${sid}`).trim(),
              classNum: base.classNum || clampInt(doc.classNum || sid.charAt(2), 1, 15, 1),
              step: step,
              status: status,
              hasActivity: true,
              completedSteps: completedSteps,
              completedCount: completedCount,
              score: progressPct,
              wrongCount: isWrong ? 1 : 0,
              ans: cleanAns || '현재 단계 탐색 중',
              lastSubmittedAt: doc.updatedAt || null,
              lastActive: this.formatRelativeTime(doc.updatedAt),
              point: null
            });
          });
        }

        const list = Array.from(rosterMap.values());
        list.sort((a, b) => {
          if (a.hasActivity !== b.hasActivity) return a.hasActivity ? -1 : 1;
          if (a.hasActivity && b.hasActivity) {
            const ta = a.lastSubmittedAt ? new Date(a.lastSubmittedAt).getTime() : 0;
            const tb = b.lastSubmittedAt ? new Date(b.lastSubmittedAt).getTime() : 0;
            if (tb !== ta) return tb - ta;
          }
          return a.id.localeCompare(b.id);
        });

        return { students: list, fetchedAt: new Date().toISOString(), isCloudConnected: true };
      } catch (err) {
        console.warn('[Firebase DB] loadClassMonitoringData error:', err);
        return { students: [], fetchedAt: new Date().toISOString(), isCloudConnected: false };
      }
    },

    // =========================================================================
    // 6. Teacher -> Student Real-Time Commands (Hints & Remote Pass via onSnapshot)
    // =========================================================================
    async sendRemoteHint(studentId, hintText, targetUnitId) {
      const cleanId = normalizeGrade1StudentId(studentId);
      const cleanHint = String(hintText || '').trim().slice(0, 1000);
      if (!cleanId || !cleanHint) return { success: false };
      const uId = normalizeUnitId(targetUnitId, this.unitId || 'u4');
      const nowIso = new Date().toISOString();

      try {
        const fb = await getFirebase();
        if (!fb || !fb.db) return { success: false };
        const { db, fs } = fb;
        await fs.setDoc(
          fs.doc(db, 'g1_commands', `${uId}_${cleanId}`),
          {
            unitId: uId,
            studentId: cleanId,
            hintText: cleanHint,
            hintAt: nowIso,
            hintId: Date.now(),
            updatedAt: nowIso
          },
          { merge: true }
        );
        console.log(`📨 [Firebase DB] Sent remote hint to ${cleanId} (${uId}):`, cleanHint);
        return { success: true };
      } catch (e) {
        console.warn('[Firebase DB] sendRemoteHint error:', e);
        return { success: false, error: e };
      }
    },

    async sendRemotePass(studentId, stepCode, studentName, targetUnitId) {
      const cleanId = normalizeGrade1StudentId(studentId);
      const cleanStep = String(stepCode || '0-1').trim().slice(0, 24) || '0-1';
      if (!cleanId || !cleanStep) return { success: false };
      const uId = normalizeUnitId(targetUnitId, this.unitId || 'u4');
      const classNum = clampInt(cleanId.charAt(2), 1, 15, 1);
      const safeName = String(studentName || `학생 ${cleanId}`).trim().slice(0, 40) || `학생 ${cleanId}`;
      const nowIso = new Date().toISOString();

      try {
        const fb = await getFirebase();
        if (!fb || !fb.db) return { success: false };
        const { db, fs } = fb;
        const docId = `${uId}_${cleanId}`;

        const progPayload = {
          unitId: uId,
          studentId: cleanId,
          studentName: safeName,
          grade: 1,
          classNum: classNum,
          lastSubStep: cleanStep,
          completedSteps: fs.arrayUnion(cleanStep),
          latestAnswer: '교사 원격 패스 승인 완료',
          latestScore: 100,
          latestEventType: 'pass',
          latestTitle: `[교사 원격 패스: ${cleanStep}]`,
          updatedAt: nowIso
        };
        if (!cleanStep.includes('.')) {
          progPayload.passedAnswers = { [cleanStep]: '교사 원격 패스 승인 완료' };
        }

        await Promise.all([
          fs.setDoc(fs.doc(db, 'g1_progress', docId), progPayload, { merge: true }),
          fs.setDoc(
            fs.doc(db, 'g1_commands', docId),
            {
              unitId: uId,
              studentId: cleanId,
              passStep: cleanStep,
              passAt: nowIso,
              passId: Date.now(),
              updatedAt: nowIso
            },
            { merge: true }
          )
        ]);
        console.log(`✅ [Firebase DB] Sent remote pass to ${cleanId} (${uId}) for step ${cleanStep}`);
        return { success: true };
      } catch (e) {
        console.warn('[Firebase DB] sendRemotePass error:', e);
        return { success: false, error: e };
      }
    },

    stopTeacherCommandSync() {
      if (this.teacherCommandUnsub) {
        try { this.teacherCommandUnsub(); } catch (e) {}
        this.teacherCommandUnsub = null;
      }
      if (this.teacherCommandIntervalId) {
        clearInterval(this.teacherCommandIntervalId);
        this.teacherCommandIntervalId = null;
      }
      this.teacherCommandInFlight = false;
    },

    startTeacherCommandSync(studentId, handlers = {}, intervalMs = 8000, targetUnitId) {
      const cleanId = normalizeGrade1StudentId(studentId);
      if (!cleanId || isTeacherMasterCredential(studentId, '')) return;
      const uId = normalizeUnitId(targetUnitId, this.unitId || 'u4');
      const seenHintStorage = `redbook_seen_hint_${uId}_${cleanId}`;
      const seenPassStorage = `redbook_seen_pass_${uId}_${cleanId}`;

      this.stopTeacherCommandSync();

      const processCommandDoc = (d) => {
        if (!d || typeof d !== 'object') return;
        if (d.hintId && d.hintText) {
          const lastSeen = parseInt(localStorage.getItem(seenHintStorage) || '0', 10) || 0;
          const hintId = Number(d.hintId) || 0;
          const ageMs = d.hintAt ? (Date.now() - new Date(d.hintAt).getTime()) : 0;
          if (hintId > lastSeen && ageMs < 30 * 60 * 1000) {
            localStorage.setItem(seenHintStorage, String(hintId));
            if (typeof handlers.onHint === 'function') {
              handlers.onHint(String(d.hintText || ''), d);
            }
          } else if (hintId > lastSeen) {
            localStorage.setItem(seenHintStorage, String(hintId));
          }
        }

        if (d.passId && d.passStep) {
          const lastSeen = parseInt(localStorage.getItem(seenPassStorage) || '0', 10) || 0;
          const passId = Number(d.passId) || 0;
          const ageMs = d.passAt ? (Date.now() - new Date(d.passAt).getTime()) : 0;
          if (passId > lastSeen && ageMs < 30 * 60 * 1000) {
            localStorage.setItem(seenPassStorage, String(passId));
            if (typeof handlers.onPass === 'function') {
              handlers.onPass(String(d.passStep || '').trim(), d);
            }
          } else if (passId > lastSeen) {
            localStorage.setItem(seenPassStorage, String(passId));
          }
        }
      };

      // Primary: True real-time Firestore onSnapshot listener (0.2s instant toast, zero polling!)
      const startRealtime = async () => {
        const fb = await getFirebase();
        if (fb && fb.db) {
          const { db, fs } = fb;
          this.teacherCommandUnsub = fs.onSnapshot(
            fs.doc(db, 'g1_commands', `${uId}_${cleanId}`),
            (snap) => {
              if (snap.exists()) {
                processCommandDoc(snap.data());
              }
            },
            (err) => {
              console.warn('[Firebase DB] command onSnapshot warning:', err);
            }
          );
          return;
        }

        // Fallback if CDN blocked: single-doc REST poll
        const safeInterval = Math.max(8000, Number(intervalMs) || 8000);
        const pollOnce = async () => {
          if (this.teacherCommandInFlight) return;
          if (typeof document !== 'undefined' && document.hidden) return;
          this.teacherCommandInFlight = true;
          try {
            const d = await firestoreRestGet('g1_commands', `${uId}_${cleanId}`, 5000);
            if (d) processCommandDoc(d);
          } catch (e) {
          } finally {
            this.teacherCommandInFlight = false;
          }
        };
        pollOnce();
        this.teacherCommandIntervalId = setInterval(pollOnce, safeInterval);
      };

      startRealtime();
    }
  };

  window.LMSIntegration = LMSIntegration;
  window.LMSIntegrationG1 = LMSIntegration;
})(typeof window !== 'undefined' ? window : globalThis);
