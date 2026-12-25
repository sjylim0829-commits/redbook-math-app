/**
 * Redbook Math App - 영서중 수학 통합 LMS DB Integration SDK (v5.0 All-Grade Firebase Auth Custom Claims)
 * - All Grades (중1·중2·중3 + 포털): Firebase Auth Custom Claims + Cloud Functions v2 (`authG1`, `registerStudent`, Seoul) + Cloud Firestore (Seoul asia-northeast3)
 *   * Passwords (`students`, `g1_students`) & teacher PIN hashes (`g1_private/teacher_auth`) are completely sealed (Admin SDK only)
 *   * Server mints cryptographic Custom Tokens: `{ role: 'student', studentId, grade: 1|2|3, classNum }` or `{ role: 'teacher', grade: 0 }`
 *   * Grade 1 uses `g1_progress`, `g1_config`, `g1_commands`, `g1_roster/grade1` (100% backwards-compatible)
 *   * Grades 2 & 3 use `lms_progress`, `lms_config`, `lms_commands`, `rosters/grade{2|3}`
 *   * Native real-time onSnapshot push (unlock boundary, remote hints, remote pass, live 5x5 monitoring)
 *   * Zero hardcoded teacher PINs in client JS
 */

(function (window) {
  'use strict';

  // --- Firebase Configuration (All-Grade Primary Backend: Seoul asia-northeast3) ---
  const FIREBASE_SDK_VERSION = '11.10.0';
  const AUTH_FUNCTION_URL = 'https://asia-northeast3-redbook-math-lms.cloudfunctions.net/authG1';
  const REGISTER_FUNCTION_URL = 'https://asia-northeast3-redbook-math-lms.cloudfunctions.net/registerStudent';
  const FIREBASE_CONFIG = {
    projectId: 'redbook-math-lms',
    appId: '1:557576541350:web:25d190ae170d72121c1067',
    storageBucket: 'redbook-math-lms.firebasestorage.app',
    apiKey: 'AIzaSyCLhCUB-EUswYmdOlMetGBtN3L1wqXpZBY',
    authDomain: 'redbook-math-lms.firebaseapp.com',
    messagingSenderId: '557576541350'
  };
  const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`;

  // --- Local Cache & Timeout Constants ---
  const LOCAL_CACHE_USER_KEY = 'redbook_current_user';
  const LOCAL_CACHE_USER_KEY_LEGACY = 'redbook_g1_current_user';
  const LOCAL_CACHE_PROGRESS_PREFIX = 'redbook_progress_';
  const DEFAULT_FETCH_TIMEOUT_MS = 6500;

  const TRUSTED_PARENT_LMS_PATTERN = /^https:\/\/(curlymath-lms\.(web|firebaseapp)\.app|redbook-math-lms\.(web|firebaseapp)\.app|(curlymath|mathlab-lms-9fdt(?:-[a-z0-9-]+)?|mathlab-lms-two)\.vercel\.app|sjylim0829-commits\.github\.io)$/i;
  const LOCAL_DEV_ORIGIN_PATTERN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

  function isTrustedLmsParentOrigin(origin) {
    const clean = String(origin || '').trim();
    if (!clean || clean === 'null') return false;
    if (TRUSTED_PARENT_LMS_PATTERN.test(clean)) return true;
    if (typeof window !== 'undefined' && window.location && LOCAL_DEV_ORIGIN_PATTERN.test(window.location.origin)) {
      return LOCAL_DEV_ORIGIN_PATTERN.test(clean);
    }
    return false;
  }

  function resolveTrustedParentOrigin() {
    if (typeof document !== 'undefined' && document.referrer) {
      try {
        const refOrigin = new URL(document.referrer).origin;
        if (isTrustedLmsParentOrigin(refOrigin)) return refOrigin;
      } catch (_e) {}
    }
    return null;
  }
  const AUTH_FUNC_TIMEOUT_MS = 12000; // Accommodates occasional minInstances=0 cold starts cleanly
  const AUTH_RETRY_DELAYS_MS = [400, 1000];
  const AUTH_RETRY_BUDGET_MS = 14000;

  let firebaseBundlePromise = null;
  let firebaseBundle = null;

  // --- Utility Helpers ---
  function normalizeUnitId(targetUnitId, fallback) {
    const raw = String(targetUnitId || fallback || 'u1').trim().toLowerCase();
    const m = raw.match(/(?:unit|ch|u)(\d)/);
    if (m && m[1]) {
      const n = parseInt(m[1], 10);
      if (n >= 1 && n <= 8) return `u${n}`;
    }
    if (/^u[1-8]$/.test(raw)) return raw;
    return 'u1';
  }

  function normalizeStudentId(rawId) {
    const s = String(rawId || '').trim();
    if (/^[1-3][0-9]{4}$/.test(s)) return s;
    if (s === '2803') return '20803';
    // Rescue legacy non-standard IDs like "10707김창현" -> "10707", "20701 - 2학년 7반 1번" -> "20701"
    const m = s.match(/^([1-3][0-9]{4})/);
    if (m && m[1]) return m[1];
    return null;
  }

  function normalizeGrade1StudentId(rawId) {
    const norm = normalizeStudentId(rawId);
    return norm && norm.startsWith('1') ? norm : null;
  }

  function getGradeFromStudentId(normId) {
    if (!normId || typeof normId !== 'string') return 1;
    const g = parseInt(normId.charAt(0), 10);
    return (g >= 1 && g <= 3) ? g : 1;
  }

  function detectPageGrade(fallback = 1) {
    if (typeof window !== 'undefined' && window.location && window.location.pathname) {
      const p = window.location.pathname;
      if (/g1_/i.test(p)) return 1;
      if (/g2_/i.test(p)) return 2;
      if (/g3_/i.test(p)) return 3;
    }
    const n = parseInt(fallback, 10);
    return (n >= 1 && n <= 3) ? n : 1;
  }

  function resolveGradePaths(grade, uId, cleanId) {
    const g = (grade >= 1 && grade <= 3) ? grade : 1;
    if (g === 1) {
      return {
        grade: 1,
        progressCol: 'g1_progress',
        progressDocId: cleanId ? `${uId}_${cleanId}` : '',
        configCol: 'g1_config',
        configDocId: `unlock_${uId}`,
        commandCol: 'g1_commands',
        commandDocId: cleanId ? `${uId}_${cleanId}` : '',
        rosterCol: 'g1_roster',
        rosterDocId: 'grade1',
        unlockStorageKey: `redbook_g1_${uId}_global_unlock_step`
      };
    }
    return {
      grade: g,
      progressCol: 'lms_progress',
      progressDocId: cleanId ? `g${g}_${uId}_${cleanId}` : '',
      configCol: 'lms_config',
      configDocId: `unlock_g${g}_${uId}`,
      commandCol: 'lms_commands',
      commandDocId: cleanId ? `g${g}_${uId}_${cleanId}` : '',
      rosterCol: 'rosters',
      rosterDocId: `grade${g}`,
      unlockStorageKey: `redbook_g${g}_${uId}_global_unlock_step`
    };
  }

  function getUnitPrefixLabel(grade, uId) {
    if (grade === 2) {
      const map2 = {
        u1: '[중2-1 유리수와 순환소수]',
        u2: '[중2-2 식의 계산]',
        u3: '[중2-3 일차부등식과 연립일차방정식]',
        u4: '[중2-4 일차함수]',
        u5: '[중2-5 삼각형의 성질]',
        u6: '[중2-6 사각형의 성질]',
        u7: '[중2-7 도형의 닮음]',
        u8: '[중2-8 확률]'
      };
      return map2[uId] || `[중2-${uId.slice(1)}]`;
    }
    if (grade === 3) {
      return `[중3-${uId.slice(1)}]`;
    }
    const map1 = {
      u1: '[중1-1 소인수분해]',
      u2: '[중1-2 정수와 유리수]',
      u3: '[중1-3 문자와 식]',
      u4: '[중1-4 좌표평면]',
      u5: '[중1-5 도형의 기초]',
      u6: '[중1-6 평면도형]',
      u7: '[중1-7 입체도형]',
      u8: '[중1-8 자료의 정리]'
    };
    return map1[uId] || '[중1-1 소인수분해]';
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

  // --- Firestore Authenticated REST Fallback ---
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

  async function firestoreAuthRestGet(collectionName, docId, idToken, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
    const fetcher = createTimeoutFetch(timeoutMs);
    const url = `${FIRESTORE_REST_BASE}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}?key=${encodeURIComponent(FIREBASE_CONFIG.apiKey)}`;
    const headers = { Accept: 'application/json' };
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    const resp = await fetcher(url, { method: 'GET', headers });
    if (resp.status === 404) return null;
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      const err = new Error(`Firestore REST HTTP ${resp.status}: ${errText.slice(0, 160)}`);
      err.status = resp.status;
      throw err;
    }
    return decodeFirestoreDoc(await resp.json());
  }

  // --- Official Firebase Modular Web SDK Loader (App + Firestore + Auth) ---
  async function getFirebase() {
    if (firebaseBundle) return firebaseBundle;
    if (!firebaseBundlePromise) {
      firebaseBundlePromise = (async () => {
        try {
          const [appMod, fsMod, authMod] = await Promise.all([
            import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`),
            import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-firestore.js`),
            import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-auth.js`)
          ]);

          const existingApps = typeof appMod.getApps === 'function' ? appMod.getApps() : [];
          const app = existingApps.find((a) => a.name === 'redbook-g1') || appMod.initializeApp(FIREBASE_CONFIG, 'redbook-g1');

          let db;
          try {
            db = fsMod.initializeFirestore(app, {
              experimentalAutoDetectLongPolling: true
            });
          } catch (initErr) {
            db = fsMod.getFirestore(app);
          }

          const auth = authMod.getAuth(app);
          firebaseBundle = { app, db, fs: fsMod, auth, authMod };
          return firebaseBundle;
        } catch (err) {
          console.warn('⚠️ [LMSIntegration] Firebase Modular SDK load failed:', err);
          firebaseBundlePromise = null;
          return null;
        }
      })();
    }
    const raced = await withTimeout(firebaseBundlePromise, 6500, null);
    return raced.__timedOut ? null : raced.value;
  }

  async function ensureAuthReady() {
    const fb = await getFirebase();
    if (!fb || !fb.auth) return { fb: null, user: null };
    try {
      if (typeof fb.auth.authStateReady === 'function') {
        await withTimeout(fb.auth.authStateReady(), 4500, null);
      }
    } catch (e) {}
    return { fb, user: fb.auth.currentUser || null };
  }

  // =========================================================================
  // LMSIntegration Public Singleton (All-Grade Firebase v5.0, 100% Backwards-Compatible)
  // =========================================================================
  const LMSIntegration = {
    unitId: 'u1',
    currentUser: null,
    onStudentLoadedCallback: null,

    _cloudCompletedMap: {},
    _cachedUnlockStep: null,
    _cachedUnlockFetchedAt: 0,
    _cachedUnlockKey: null,
    _cachedRosters: {},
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
        allGrades: 'firebase-auth-claims-firestore',
        grades: [1, 2, 3],
        grade1: 'firebase-auth-claims-firestore',
        grade2: 'firebase-auth-claims-firestore',
        grade3: 'firebase-auth-claims-firestore',
        authEndpoint: AUTH_FUNCTION_URL,
        registerEndpoint: REGISTER_FUNCTION_URL,
        projectId: FIREBASE_CONFIG.projectId,
        region: 'asia-northeast3',
        sdkVersion: FIREBASE_SDK_VERSION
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

      // Pre-warm Firebase SDK + Auth session across all Redbook pages without blocking render
      ensureAuthReady().catch(() => {});

      if (!this._messageListenerBound) {
        this._messageListenerBound = true;
        window.addEventListener('message', async (event) => {
          if (!event.data || typeof event.data !== 'object') return;
          if (event.data.type === 'MATH_LMS_INIT_STUDENT' && event.data.student) {
            const origin = String(event.origin || '');
            if (!isTrustedLmsParentOrigin(origin) || event.source !== window.parent) return;
            this._verifiedParentOrigin = origin;

            const st = event.data.student;
            const normId = normalizeStudentId(st.id) || String(st.id || '').trim();
            const inferredGrade = normalizeStudentId(st.id)
              ? String(getGradeFromStudentId(normId))
              : String(st.grade || '1').trim();
            const resolvedUser = {
              id: normId,
              name: String(st.name || '').trim(),
              grade: inferredGrade,
              classNum: String(st.classNum || st.class_num || '1').trim(),
              role: st.role || 'student',
              authProvider: st.authProvider || 'firebase_claims'
            };

            // If parent LMS forwarded a Firebase customToken, establish real Firebase Auth session for Firestore sync
            const forwardedToken = typeof event.data.customToken === 'string' ? event.data.customToken.trim() : '';
            if (forwardedToken && resolvedUser.role !== 'teacher') {
              try {
                const alreadyValid = await this.hasValidFirebaseSession(resolvedUser);
                if (!alreadyValid) {
                  const fb = await getFirebase();
                  if (fb && fb.auth && fb.authMod) {
                    const cred = await fb.authMod.signInWithCustomToken(fb.auth, forwardedToken);
                    await cred.user.getIdToken(true);
                    console.log('🔥 [LMSIntegration] SSO Firebase session established via parent LMS:', resolvedUser.id);
                  }
                }
              } catch (ssoErr) {
                console.warn('[LMSIntegration] Parent LMS customToken SSO note:', ssoErr);
              }
            }

            this.setCurrentUser(resolvedUser);
            if (this.onStudentLoadedCallback) {
              this.onStudentLoadedCallback(this.currentUser);
            }
          }
        });
      }

      if (window.parent && window.parent !== window) {
        try {
          const parentOrigin = this._verifiedParentOrigin || resolveTrustedParentOrigin();
          if (parentOrigin) {
            window.parent.postMessage({ type: 'MATH_LMS_REQUEST_STUDENT_INFO' }, parentOrigin);
          }
        } catch (e) {}
      }
    },

    setUnitId(unitId) {
      if (unitId) this.unitId = normalizeUnitId(unitId, this.unitId);
    },

    getCurrentUserFromCache() {
      try {
        const raw = localStorage.getItem(LOCAL_CACHE_USER_KEY) || localStorage.getItem(LOCAL_CACHE_USER_KEY_LEGACY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.id) return null;

        // Cutover safeguard: pre-Firebase-Claims caches (all grades & teachers) re-authenticate cleanly once to obtain a Firebase JWT
        if (parsed.authProvider !== 'firebase_claims') {
          this.setCurrentUser(null);
          return null;
        }
        return parsed;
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

    async getActiveClaims() {
      const { user } = await ensureAuthReady();
      if (!user) return null;
      try {
        const tokenRes = await user.getIdTokenResult();
        return tokenRes && tokenRes.claims ? tokenRes.claims : null;
      } catch (e) {
        return null;
      }
    },

    async hasTeacherAuth() {
      const claims = await this.getActiveClaims();
      return !!(claims && claims.role === 'teacher');
    },

    async hasValidFirebaseSession(cachedUser) {
      const claims = await this.getActiveClaims();
      if (!claims) return false;
      if (!cachedUser) return true;
      if (cachedUser.role === 'teacher') {
        return claims.role === 'teacher';
      }
      const normId = normalizeStudentId(cachedUser.id);
      if (normId) {
        return claims.role === 'teacher' || (claims.role === 'student' && claims.studentId === normId);
      }
      return false;
    },

    logout() {
      this.stopTeacherCommandSync();
      this.stopUnlockBoundarySync();
      this.stopClassMonitoringSync();
      this.setCurrentUser(null);
      if (firebaseBundle && firebaseBundle.auth && firebaseBundle.authMod) {
        firebaseBundle.authMod.signOut(firebaseBundle.auth).catch(() => {});
      }
    },

    // =========================================================================
    // 1. Server-Verified Cloud Functions Auth & Registration (All Grades 1, 2, 3)
    // =========================================================================
    async _callCloudFunction(url, payload, logTag) {
      const fetcher = createTimeoutFetch(AUTH_FUNC_TIMEOUT_MS);
      const startedAt = Date.now();
      let lastErr = null;

      for (let attempt = 0; attempt <= AUTH_RETRY_DELAYS_MS.length; attempt++) {
        try {
          const resp = await fetcher(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json'
            },
            body: JSON.stringify(payload)
          });

          const data = await resp.json().catch(() => null);
          if (resp.ok && data && data.success && data.customToken) {
            return { ok: true, data };
          }

          // Definitive client responses (400/401/404/409/429) must NOT retry
          if (resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429) {
            return {
              ok: false,
              errorType: (data && data.errorType) || (resp.status === 401 ? 'invalid_password' : (resp.status === 409 ? 'already_exists' : 'not_found')),
              message: (data && data.message) || '학번 또는 비밀번호가 올바르지 않습니다.'
            };
          }
          if (resp.status === 429) {
            return {
              ok: false,
              errorType: 'rate_limited',
              message: (data && data.message) || '요청이 너무 많습니다. 1분 후 다시 시도해 주세요.'
            };
          }

          const err = new Error((data && data.message) || `HTTP ${resp.status}`);
          err.status = resp.status;
          throw err;
        } catch (err) {
          lastErr = err;
          console.warn(`[LMSIntegration-${logTag}] Attempt ${attempt + 1} failed:`, err);
          const withinBudget = (Date.now() - startedAt) < AUTH_RETRY_BUDGET_MS;
          if (attempt < AUTH_RETRY_DELAYS_MS.length && withinBudget && isTransientError(err)) {
            await new Promise((r) => setTimeout(r, AUTH_RETRY_DELAYS_MS[attempt]));
            continue;
          }
          break;
        }
      }

      return {
        ok: false,
        errorType: 'network',
        message: '서버 응답이 지연되고 있습니다. 와이파이 연결을 확인한 뒤 잠시 후 다시 시도해 주세요.',
        error: lastErr
      };
    },

    async _callAuthG1(payload) {
      return this._callCloudFunction(AUTH_FUNCTION_URL, payload, 'AuthG1');
    },

    async _signInWithReturnedToken(data) {
      const fb = await getFirebase();
      if (!fb || !fb.auth || !fb.authMod) {
        return {
          success: false,
          errorType: 'network',
          message: '인증 모듈을 불러오지 못했습니다. 와이파이 연결을 확인한 뒤 새로고침해 주세요.'
        };
      }
      const cred = await fb.authMod.signInWithCustomToken(fb.auth, data.customToken);
      await cred.user.getIdToken(true);

      const userObj = {
        id: String(data.user.id || '').trim(),
        name: String(data.user.name || '').trim(),
        grade: String(data.user.grade || '1'),
        classNum: String(data.user.classNum || '1'),
        role: data.user.role || 'student',
        authProvider: 'firebase_claims'
      };
      this.setCurrentUser(userObj);
      return {
        success: true,
        user: userObj,
        student: userObj,
        message: data.message || `환영합니다, ${userObj.name}님!`
      };
    },

    async registerStudent(studentData) {
      const payload = {
        id: String((studentData && (studentData.id || studentData.studentId)) || '').trim(),
        name: String((studentData && studentData.name) || '').trim(),
        grade: Number((studentData && studentData.grade) || 0),
        classNum: Number((studentData && (studentData.classNum || studentData.class_num)) || 0),
        password: String((studentData && studentData.password) || '').trim()
      };

      const regRes = await this._callCloudFunction(REGISTER_FUNCTION_URL, payload, 'Register');
      if (!regRes.ok) {
        return {
          success: false,
          errorType: regRes.errorType || 'register_failed',
          message: regRes.message || '계정 등록 중 오류가 발생했습니다.'
        };
      }

      try {
        return await this._signInWithReturnedToken(regRes.data);
      } catch (err) {
        console.warn('[LMSIntegration-Register] signInWithCustomToken error:', err);
        return {
          success: false,
          errorType: 'network',
          message: '계정은 등록되었으나 인증 세션 생성 중 오류가 발생했습니다. 로그인 화면에서 다시 접속해 주세요.'
        };
      }
    },

    async loginTeacher(password) {
      const cleanPw = String(password || '').trim();
      if (!cleanPw) {
        return { success: false, errorType: 'invalid_input', message: '교사 비밀번호를 입력해 주세요.' };
      }

      const authRes = await this._callAuthG1({ mode: 'teacher', password: cleanPw });
      if (!authRes.ok) {
        return {
          success: false,
          errorType: authRes.errorType || 'invalid_password',
          message: authRes.message || '교사 비밀번호가 올바르지 않습니다.'
        };
      }

      try {
        return await this._signInWithReturnedToken(authRes.data);
      } catch (err) {
        console.warn('[LMSIntegration-AuthG1] Teacher signInWithCustomToken error:', err);
        return {
          success: false,
          errorType: 'network',
          message: '교사 인증 세션 생성 중 오류가 발생했습니다. 다시 시도해 주세요.'
        };
      }
    },

    async loginStudent(studentId, password) {
      const cleanId = String(studentId || '').trim();
      const cleanPw = String(password || '').trim();

      if (!cleanId || !cleanPw) {
        return { success: false, message: '학번과 비밀번호를 모두 입력해 주세요.' };
      }

      const authRes = await this._callAuthG1({
        mode: 'student',
        studentId: cleanId,
        password: cleanPw
      });

      if (!authRes.ok) {
        return {
          success: false,
          errorType: authRes.errorType || 'invalid_password',
          message: authRes.message || '학번 또는 비밀번호가 일치하지 않습니다.'
        };
      }

      try {
        return await this._signInWithReturnedToken(authRes.data);
      } catch (err) {
        console.warn('[LMSIntegration-AuthG1] Student signInWithCustomToken error:', err);
        return {
          success: false,
          errorType: 'network',
          message: '인증 세션 생성 중 오류가 발생했습니다. 잠시 후 다시 로그인해 주세요.'
        };
      }
    },

    // =========================================================================
    // 2. All-Grade Student Progress Load & Upsert (Authenticated Firestore)
    // =========================================================================
    async loadStudentProgress(studentId, targetUnitId) {
      if (!studentId) return { lastSubStep: '0-1', completedSteps: [], visitedSteps: [] };
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      const cleanId = normalizeStudentId(studentId) || String(studentId).trim();
      const grade = getGradeFromStudentId(cleanId);
      const paths = resolveGradePaths(grade, uId, cleanId);

      const localCacheKey = grade === 1
        ? `${LOCAL_CACHE_PROGRESS_PREFIX}${uId}_${cleanId}`
        : `${LOCAL_CACHE_PROGRESS_PREFIX}g${grade}_${uId}_${cleanId}`;
      const localProg = this.getProgressFromLocal(localCacheKey) || { lastSubStep: '0-1', completedSteps: [], visitedSteps: [] };

      const completedSet = new Set(Array.isArray(localProg.completedSteps) ? localProg.completedSteps : []);
      const visitedSet = new Set(Array.isArray(localProg.visitedSteps) ? localProg.visitedSteps : []);
      if (localProg.lastSubStep) visitedSet.add(localProg.lastSubStep);

      let dbLastStep = null;
      let dbUpdatedAt = null;
      const docId = paths.progressDocId;

      if (/^[1-3][0-9]{4}$/.test(cleanId)) {
        try {
          const { fb, user } = await ensureAuthReady();
          let docData = null;
          if (fb && fb.db && user) {
            const raced = await withTimeout(fb.fs.getDoc(fb.fs.doc(fb.db, paths.progressCol, docId)), 5500, null);
            if (!raced.__timedOut && raced.value && raced.value.exists()) {
              docData = raced.value.data();
            }
          } else if (user) {
            const idToken = await user.getIdToken();
            docData = await firestoreAuthRestGet(paths.progressCol, docId, idToken, 5500);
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
        completedSubSteps: mergedCompleted, // backwards-compat alias for Unit 2
        visitedSteps: mergedVisited,
        updatedAt: dbUpdatedAt || new Date().toISOString()
      };
      this.saveProgressToLocal(localCacheKey, progressObj);
      console.log(`🔥 [Firebase LMS] Loaded progress for ${cleanId} (G${grade} ${uId}): ${mergedCompleted.length} completed, last=${resolvedLastStep}`);
      return progressObj;
    },

    async saveStudentProgress(subStepCode, data = {}, targetUnitId) {
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      let rawId = '';
      let studentName = '학생';
      let classNum = 1;

      const activeUser = this.currentUser || this.getCurrentUserFromCache();
      if (activeUser && activeUser.role === 'teacher' && !data.studentId) {
        return { lastSubStep: subStepCode || '0-1', completedSteps: Array.isArray(data.completedSteps) ? data.completedSteps : [], visitedSteps: [] };
      }

      if (data.studentId) {
        rawId = String(data.studentId).trim();
        studentName = data.studentName || ((activeUser && String(activeUser.id) === rawId) ? activeUser.name : `학생 ${rawId}`);
        classNum = clampInt(data.classNum || rawId.slice(1, 3), 1, 15, 1);
      } else if (activeUser && activeUser.id) {
        rawId = String(activeUser.id).trim();
        studentName = activeUser.name || `학생 ${rawId}`;
        classNum = clampInt(activeUser.classNum || rawId.slice(1, 3), 1, 15, 1);
      }

      const cleanId = normalizeStudentId(rawId);
      if (!cleanId) {
        return { lastSubStep: subStepCode || '0-1', completedSteps: Array.isArray(data.completedSteps) ? data.completedSteps : [], visitedSteps: [] };
      }

      const grade = getGradeFromStudentId(cleanId);
      const paths = resolveGradePaths(grade, uId, cleanId);
      const docId = paths.progressDocId;
      const localCacheKey = grade === 1
        ? `${LOCAL_CACHE_PROGRESS_PREFIX}${uId}_${cleanId}`
        : `${LOCAL_CACHE_PROGRESS_PREFIX}g${grade}_${uId}_${cleanId}`;

      const existing = this.getProgressFromLocal(localCacheKey) || { lastSubStep: '0-1', completedSteps: [], visitedSteps: [] };
      const completedSet = new Set(Array.isArray(existing.completedSteps) ? existing.completedSteps : []);
      const visitedSet = new Set(Array.isArray(existing.visitedSteps) ? existing.visitedSteps : []);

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

      this.saveProgressToLocal(localCacheKey, progressObj);
      this._cloudCompletedMap[docId] = new Set(updatedCompleted);

      if (data.skipRemote || data.isNavigationOnly) {
        return progressObj;
      }

      const cleanAnswer = String(data.answerText || '').replace(/\s*\[진도:[^\]]*\]/g, '').trim().slice(0, 3500);
      const unitPrefix = getUnitPrefixLabel(grade, uId);
      const activityTitle = String(data.activityTitle || `${unitPrefix} [단계: ${safeStep}]`).trim().slice(0, 180);

      let eventType = 'visit';
      if (isCompletedSubmission || activityTitle.includes('교사 패스') || activityTitle.includes('원격 패스')) {
        eventType = 'pass';
      } else if (score === 5 || activityTitle.includes('오답') || cleanAnswer.includes('오답')) {
        eventType = 'wrong';
      } else if (score === 30 || activityTitle.includes('작성 중') || activityTitle.includes('자동저장')) {
        eventType = 'draft';
      }

      const remoteSig = `${cleanId}|${grade}|${uId}|${safeStep}|${score}|${eventType}|${cleanAnswer}|${updatedCompleted.length}`;
      const nowMs = Date.now();
      if (remoteSig === this.lastSavedRemoteSig && (nowMs - this.lastSavedRemoteTime) < 3000) {
        return progressObj;
      }
      this.lastSavedRemoteSig = remoteSig;
      this.lastSavedRemoteTime = nowMs;

      const safeName = String(studentName || `학생 ${cleanId}`).trim().slice(0, 40) || `학생 ${cleanId}`;

      try {
        const { fb, user } = await ensureAuthReady();
        if (fb && fb.db && user) {
          const { db, fs } = fb;
          const docRef = fs.doc(db, paths.progressCol, docId);
          // Atomic arrayUnion guarantees monotonic completedSteps even across devices
          const completedField = updatedCompleted.length > 0 ? fs.arrayUnion(...updatedCompleted) : fs.arrayUnion();
          const payload = {
            unitId: uId,
            studentId: cleanId,
            studentName: safeName,
            grade: grade,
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
          console.log(`🔥 [Firebase DB] Upserted ${paths.progressCol}/${docId}: step=${safeStep}, score=${score}, event=${eventType}`);
        }
      } catch (e) {
        console.warn('[Firebase DB] Save progress error:', e);
      }

      if (window.parent && window.parent !== window) {
        try {
          const parentOrigin = this._verifiedParentOrigin || resolveTrustedParentOrigin();
          if (parentOrigin) {
            window.parent.postMessage({
              type: 'MATH_LMS_SUBMIT',
              activityTitle: activityTitle,
              answerText: cleanAnswer,
              score: score,
              submittedAt: nowIso
            }, parentOrigin);
          }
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
    // 3. Teacher Global Unlock Boundary (Teacher-Only Write + Auth onSnapshot)
    // =========================================================================
    async saveGlobalUnlockStep(stepCode, targetUnitId, targetGrade) {
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      const grade = clampInt(targetGrade || detectPageGrade(1), 1, 3, 1);
      const paths = resolveGradePaths(grade, uId, '');
      const cleanStep = String(stepCode || '0-1').trim().slice(0, 24) || '0-1';
      const nowIso = new Date().toISOString();

      this._cachedUnlockStep = cleanStep;
      this._cachedUnlockFetchedAt = Date.now();
      this._cachedUnlockKey = `${paths.configCol}/${paths.configDocId}`;
      this.lastKnownUnlockStep = cleanStep;

      try {
        localStorage.setItem(paths.unlockStorageKey, cleanStep);
      } catch (e) {}

      try {
        const { fb, user } = await ensureAuthReady();
        if (fb && fb.db && user) {
          const { db, fs } = fb;
          const docPayload = grade === 1
            ? {
                unitId: uId,
                stepCode: cleanStep,
                updatedAt: nowIso,
                updatedBy: 'teacher'
              }
            : {
                grade: grade,
                unitId: uId,
                stepCode: cleanStep,
                updatedAt: nowIso,
                updatedBy: 'teacher'
              };
          await fs.setDoc(fs.doc(db, paths.configCol, paths.configDocId), docPayload, { merge: true });
          console.log(`🔥 [Firebase DB] Saved unlock boundary ${paths.configCol}/${paths.configDocId}:`, cleanStep);
          return { success: true };
        }
        return { success: false, errorType: 'unauthenticated' };
      } catch (e) {
        console.warn('[Firebase DB] Save unlock step error:', e);
        return { success: false, error: e };
      }
    },

    async loadGlobalUnlockStep(targetUnitId, options = {}) {
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      const grade = clampInt((options && options.grade) || detectPageGrade(1), 1, 3, 1);
      const paths = resolveGradePaths(grade, uId, '');
      const forceRefresh = !!(options && options.force);
      const cacheKey = `${paths.configCol}/${paths.configDocId}`;

      let localSaved = '0-1';
      try {
        localSaved = localStorage.getItem(paths.unlockStorageKey) || '0-1';
      } catch (e) {}

      if (!forceRefresh && this._cachedUnlockStep && this._cachedUnlockKey === cacheKey && (Date.now() - this._cachedUnlockFetchedAt) < 10000) {
        return this._cachedUnlockStep;
      }

      try {
        const { fb, user } = await ensureAuthReady();
        if (!user) return localSaved;

        let docData = null;
        if (fb && fb.db) {
          const raced = await withTimeout(fb.fs.getDoc(fb.fs.doc(fb.db, paths.configCol, paths.configDocId)), 5000, null);
          if (!raced.__timedOut && raced.value && raced.value.exists()) {
            docData = raced.value.data();
          }
        } else {
          const idToken = await user.getIdToken();
          docData = await firestoreAuthRestGet(paths.configCol, paths.configDocId, idToken, 5000);
        }

        if (docData && typeof docData.stepCode === 'string' && docData.stepCode.trim()) {
          const dbStep = docData.stepCode.trim();
          this._cachedUnlockStep = dbStep;
          this._cachedUnlockFetchedAt = Date.now();
          this._cachedUnlockKey = cacheKey;
          try { localStorage.setItem(paths.unlockStorageKey, dbStep); } catch (e) {}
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

    startUnlockBoundarySync(onUpdateCallback, intervalMs = 15000, targetUnitId, targetGrade) {
      const uId = normalizeUnitId(targetUnitId, this.unitId);
      const grade = clampInt(targetGrade || detectPageGrade(1), 1, 3, 1);
      const paths = resolveGradePaths(grade, uId, '');
      const cacheKey = `${paths.configCol}/${paths.configDocId}`;
      this.stopUnlockBoundarySync();

      const startRealtime = async () => {
        const { fb, user } = await ensureAuthReady();
        if (fb && fb.db && user) {
          const { db, fs } = fb;
          const ref = fs.doc(db, paths.configCol, paths.configDocId);
          this.unlockSyncUnsub = fs.onSnapshot(
            ref,
            (snap) => {
              if (!snap.exists()) return;
              const d = snap.data();
              const latestStep = d && typeof d.stepCode === 'string' ? d.stepCode.trim() : '';
              if (!latestStep) return;

              this._cachedUnlockStep = latestStep;
              this._cachedUnlockFetchedAt = Date.now();
              this._cachedUnlockKey = cacheKey;
              try { localStorage.setItem(paths.unlockStorageKey, latestStep); } catch (e) {}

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
        }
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
            if (info && (info.subStep || info.currentSubstep)) {
              const step = info.subStep || info.currentSubstep;
              const ans = String(info.answerText || '').trim();
              const sig = `${step}|${ans}`;
              const skipRemote = (!ans || sig === this.lastAutoSaveSig);
              if (ans) this.lastAutoSaveSig = sig;
              this.saveStudentProgress(step, {
                studentId: info.studentId,
                studentName: info.studentName,
                answerText: ans,
                score: info.score || 0,
                completedSteps: info.completedSteps || info.completedSubsteps,
                skipRemote: skipRemote
              }, uId);
            }
          }
        } catch (e) {}
      }, intervalMs);
    },

    // =========================================================================
    // 4. Helper Formatters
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
      if (normU === 'u1') return t.includes('소인수분해') || t.includes('유리수와 순환소수') || t.includes('[중1-1') || t.includes('[중2-1') || t.includes('u1');
      if (normU === 'u2') return t.includes('정수와 유리수') || t.includes('식의 계산') || t.includes('[중1-2') || t.includes('[중2-2') || t.includes('u2');
      if (normU === 'u3') return t.includes('문자와 식') || t.includes('부등식') || t.includes('연립') || t.includes('[중1-3') || t.includes('[중2-3') || t.includes('u3');
      if (normU === 'u5') return t.includes('도형의 기초') || t.includes('삼각형의 성질') || t.includes('[중1-5') || t.includes('[중2-5') || t.includes('u5');
      if (normU === 'u6') return t.includes('평면도형') || t.includes('사각형의 성질') || t.includes('[중1-6') || t.includes('[중2-6') || t.includes('u6');
      if (normU === 'u7') return t.includes('입체도형') || t.includes('도형의 닮음') || t.includes('피타고라스') || t.includes('[중1-7') || t.includes('[중2-7') || t.includes('u7');
      if (normU === 'u8') return t.includes('자료의 정리') || t.includes('확률') || t.includes('[중1-8') || t.includes('[중2-8') || t.includes('u8');
      return t.includes('좌표평면') || t.includes('일차함수') || t.includes('[중1-4') || t.includes('[중2-4') || t.includes('u4') ||
        (!t.includes('소인수분해') && !t.includes('정수와 유리수') && !t.includes('문자와 식') && !t.includes('도형의 기초') &&
         !t.includes('평면도형') && !t.includes('입체도형') && !t.includes('자료의 정리') &&
         !t.includes('[중1-1') && !t.includes('[중1-2') && !t.includes('[중1-3') && !t.includes('[중1-5') &&
         !t.includes('[중1-6') && !t.includes('[중1-7') && !t.includes('[중1-8'));
    },

    // =========================================================================
    // 5. Teacher-Only 5x5 Live Monitoring (All Grades 1, 2, 3)
    // =========================================================================
    stopClassMonitoringSync() {
      Object.keys(this._monitorUnsubs).forEach((k) => {
        try { this._monitorUnsubs[k](); } catch (e) {}
      });
      this._monitorUnsubs = {};
      this._liveProgressCache = {};
    },

    async _ensureMonitoringStream(uId, grade = 1) {
      const streamKey = `g${grade}_${uId}`;
      if (this._monitorUnsubs[streamKey] && this._liveProgressCache[streamKey]) {
        return this._liveProgressCache[streamKey];
      }
      const { fb, user } = await ensureAuthReady();
      if (!fb || !fb.db || !user) return null;
      const { db, fs } = fb;
      const paths = resolveGradePaths(grade, uId, '');

      return await new Promise((resolve) => {
        let settled = false;
        const map = new Map();
        const q = grade === 1
          ? fs.query(fs.collection(db, paths.progressCol), fs.where('unitId', '==', uId))
          : fs.query(fs.collection(db, paths.progressCol), fs.where('grade', '==', grade), fs.where('unitId', '==', uId));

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
            this._liveProgressCache[streamKey] = map;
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

        this._monitorUnsubs[streamKey] = unsub;
      });
    },

    async loadClassMonitoringData(targetUnitId, totalStepsCount = 81, targetGrade) {
      const uId = normalizeUnitId(targetUnitId, this.unitId || 'u4');
      const grade = clampInt(targetGrade || detectPageGrade(1), 1, 3, 1);
      const paths = resolveGradePaths(grade, uId, '');
      const rosterKey = `${paths.rosterCol}/${paths.rosterDocId}`;
      const idPrefixRegex = new RegExp(`^${grade}[0-9]{4}$`);

      try {
        const isTeacher = await this.hasTeacherAuth();
        if (!isTeacher) {
          return { students: [], fetchedAt: new Date().toISOString(), isCloudConnected: false, needsTeacherAuth: true };
        }

        const cachedRoster = this._cachedRosters[rosterKey];
        const rosterFresh = cachedRoster && Array.isArray(cachedRoster.list) && (Date.now() - cachedRoster.at) < 300000;
        const rosterPromise = rosterFresh
          ? Promise.resolve(cachedRoster.list)
          : (async () => {
              const { fb, user } = await ensureAuthReady();
              let rosterDoc = null;
              if (fb && fb.db && user) {
                const snap = await fb.fs.getDoc(fb.fs.doc(fb.db, paths.rosterCol, paths.rosterDocId));
                if (snap.exists()) rosterDoc = snap.data();
              } else if (user) {
                const idToken = await user.getIdToken();
                rosterDoc = await firestoreAuthRestGet(paths.rosterCol, paths.rosterDocId, idToken, 5000);
              }
              const list = (rosterDoc && Array.isArray(rosterDoc.students)) ? rosterDoc.students : [];
              if (list.length > 0) {
                this._cachedRosters[rosterKey] = { list, at: Date.now() };
              }
              return list;
            })();

        const progressMapPromise = this._ensureMonitoringStream(uId, grade);

        const [rosterList, progressMap] = await Promise.all([rosterPromise, progressMapPromise]);
        if (!progressMap && (!rosterList || rosterList.length === 0)) {
          return { students: [], fetchedAt: new Date().toISOString(), isCloudConnected: false };
        }

        const rosterMap = new Map();
        (rosterList || []).forEach((st) => {
          const sid = String(st.id || '').trim();
          if (!idPrefixRegex.test(sid)) return;
          const cNum = clampInt(st.class_num || sid.slice(1, 3), 1, 15, 1);
          rosterMap.set(sid, {
            id: sid,
            name: String(st.name || `학생 ${sid}`).trim(),
            grade: grade,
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
            if (!idPrefixRegex.test(sid)) return;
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
              classNum: clampInt(doc.classNum || sid.slice(1, 3), 1, 15, 1)
            };

            const cleanAns = String(doc.latestAnswer || '').trim();
            rosterMap.set(sid, {
              id: sid,
              name: base.name || String(doc.studentName || `학생 ${sid}`).trim(),
              grade: grade,
              classNum: base.classNum || clampInt(doc.classNum || sid.slice(1, 3), 1, 15, 1),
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
    // 6. Teacher -> Student Real-Time Commands (All Grades 1, 2, 3)
    // =========================================================================
    async sendRemoteHint(studentId, hintText, targetUnitId) {
      const cleanId = normalizeStudentId(studentId);
      const cleanHint = String(hintText || '').trim().slice(0, 1000);
      if (!cleanId || !cleanHint) return { success: false };
      const uId = normalizeUnitId(targetUnitId, this.unitId || 'u4');
      const grade = getGradeFromStudentId(cleanId);
      const paths = resolveGradePaths(grade, uId, cleanId);
      const nowIso = new Date().toISOString();

      try {
        const { fb, user } = await ensureAuthReady();
        if (!fb || !fb.db || !user) return { success: false, errorType: 'unauthenticated' };
        const { db, fs } = fb;
        const cmdPayload = {
          unitId: uId,
          studentId: cleanId,
          hintText: cleanHint,
          hintAt: nowIso,
          hintId: Date.now(),
          updatedAt: nowIso
        };
        if (grade !== 1) cmdPayload.grade = grade;

        await fs.setDoc(fs.doc(db, paths.commandCol, paths.commandDocId), cmdPayload, { merge: true });
        console.log(`📨 [Firebase DB] Sent remote hint to ${cleanId} (G${grade} ${uId}):`, cleanHint);
        return { success: true };
      } catch (e) {
        console.warn('[Firebase DB] sendRemoteHint error:', e);
        return { success: false, error: e };
      }
    },

    async sendRemotePass(studentId, stepCode, studentName, targetUnitId) {
      const cleanId = normalizeStudentId(studentId);
      const cleanStep = String(stepCode || '0-1').trim().slice(0, 24) || '0-1';
      if (!cleanId || !cleanStep) return { success: false };
      const uId = normalizeUnitId(targetUnitId, this.unitId || 'u4');
      const grade = getGradeFromStudentId(cleanId);
      const paths = resolveGradePaths(grade, uId, cleanId);
      const classNum = clampInt(cleanId.slice(1, 3), 1, 15, 1);
      const safeName = String(studentName || `학생 ${cleanId}`).trim().slice(0, 40) || `학생 ${cleanId}`;
      const nowIso = new Date().toISOString();

      try {
        const { fb, user } = await ensureAuthReady();
        if (!fb || !fb.db || !user) return { success: false, errorType: 'unauthenticated' };
        const { db, fs } = fb;

        const progPayload = {
          unitId: uId,
          studentId: cleanId,
          studentName: safeName,
          grade: grade,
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

        const cmdPayload = {
          unitId: uId,
          studentId: cleanId,
          passStep: cleanStep,
          passAt: nowIso,
          passId: Date.now(),
          updatedAt: nowIso
        };
        if (grade !== 1) cmdPayload.grade = grade;

        await Promise.all([
          fs.setDoc(fs.doc(db, paths.progressCol, paths.progressDocId), progPayload, { merge: true }),
          fs.setDoc(fs.doc(db, paths.commandCol, paths.commandDocId), cmdPayload, { merge: true })
        ]);
        console.log(`✅ [Firebase DB] Sent remote pass to ${cleanId} (G${grade} ${uId}) for step ${cleanStep}`);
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
      const cleanId = normalizeStudentId(studentId);
      if (!cleanId) return;
      const uId = normalizeUnitId(targetUnitId, this.unitId || 'u4');
      const grade = getGradeFromStudentId(cleanId);
      const paths = resolveGradePaths(grade, uId, cleanId);
      const seenHintStorage = `redbook_seen_hint_g${grade}_${uId}_${cleanId}`;
      const seenPassStorage = `redbook_seen_pass_g${grade}_${uId}_${cleanId}`;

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

      const startRealtime = async () => {
        const { fb, user } = await ensureAuthReady();
        if (fb && fb.db && user) {
          const { db, fs } = fb;
          this.teacherCommandUnsub = fs.onSnapshot(
            fs.doc(db, paths.commandCol, paths.commandDocId),
            (snap) => {
              if (snap.exists()) {
                processCommandDoc(snap.data());
              }
            },
            (err) => {
              console.warn('[Firebase DB] command onSnapshot warning:', err);
            }
          );
        }
      };

      startRealtime();
    }
  };

  window.LMSIntegration = LMSIntegration;
  window.LMSIntegrationG1 = LMSIntegration;
})(typeof window !== 'undefined' ? window : globalThis);
