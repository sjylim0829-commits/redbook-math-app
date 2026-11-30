/**
 * Redbook Math App - 영서중 수학 1학년 통합 LMS DB Integration SDK
 * Connects directly with Supabase Cloud DB Engine (PostgreSQL)
 * Features:
 *  - 100% Supabase Cloud DB Single Source of Truth (Zero reliance on expired mock APIs)
 *  - Unit-specific progress and unlock isolation (u1, u2, u4)
 *  - Cross-unit unified session sharing
 *  - Teacher master authentication (260523, 260831)
 */

(function(window) {
  'use strict';

  const SUPABASE_URL = 'https://agcmetuneycqzhvshmoe.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_r_0ZhunAe99ftol-JqL5qg_ADZ1BH_X';

  const LOCAL_CACHE_USER_KEY = 'redbook_current_user';
  const LOCAL_CACHE_USER_KEY_LEGACY = 'redbook_g1_current_user';
  const LOCAL_CACHE_PROGRESS_PREFIX = 'redbook_progress_';

  const DEFAULT_FETCH_TIMEOUT_MS = 6000;
  const AUTH_RETRY_DELAYS_MS = [350, 900];
  const AUTH_RETRY_BUDGET_MS = 9500;

  let supabaseClient = null;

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

  async function directRestSelect(tableAndQuery, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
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

  function isTransientError(err) {
    if (!err) return false;
    const status = Number(err.status || err.statusCode || err.code || 0);
    if (status >= 500 || status === 429 || status === 408) return true;
    const msg = String(err.message || err || '').toLowerCase();
    return (
      err.name === 'AbortError' ||
      msg.includes('abort') ||
      msg.includes('timeout') ||
      msg.includes('network') ||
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

  function getSupabase() {
    if (!supabaseClient && typeof window.supabase !== 'undefined' && typeof window.supabase.createClient === 'function') {
      try {
        // Disable Supabase Auth session persistence/locks (this app queries PostgreSQL tables directly with anon key).
        // Prevents intermittent cross-tab / background-tab navigator.locks deadlocks in @supabase/supabase-js v2.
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
        console.warn('⚠️ [LMSIntegration-G1] Supabase init warning:', err);
      }
    }
    return supabaseClient;
  }

  const LMSIntegration = {
    unitId: 'u1',
    currentUser: null,
    onStudentLoadedCallback: null,

    init(options) {
      options = options || {};
      if (options.unitId) {
        this.unitId = String(options.unitId).toLowerCase();
      }
      if (typeof options.onStudentLoaded === 'function') {
        this.onStudentLoadedCallback = options.onStudentLoaded;
      }

      const cached = this.getCurrentUserFromCache();
      if (cached) {
        this.currentUser = cached;
      }

      // Handle iframe postMessage handshake
      window.addEventListener('message', (event) => {
        if (!event.data || typeof event.data !== 'object') return;
        if (event.data.type === 'MATH_LMS_INIT_STUDENT' && event.data.student) {
          const st = event.data.student;
          this.setCurrentUser({
            id: String(st.id || '').trim(),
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

      if (window.parent && window.parent !== window) {
        try {
          window.parent.postMessage({ type: 'MATH_LMS_REQUEST_STUDENT_INFO' }, '*');
        } catch (e) {}
      }
    },

    setUnitId(unitId) {
      if (unitId) this.unitId = String(unitId).toLowerCase();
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
      this.setCurrentUser(null);
    },

    async loginStudent(studentId, password) {
      const cleanId = String(studentId || '').trim();
      const cleanPw = String(password || '').trim();

      if (!cleanId || !cleanPw) {
        return { success: false, message: '학번과 비밀번호를 모두 입력해 주세요.' };
      }

      // Teacher Master Passwords
      if (cleanPw === '260523' || cleanPw === '260831' || cleanPw === '661227' ||
          cleanId === '260523' || cleanId === '260831' || cleanId === '661227') {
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

      // Supabase Direct Query with automatic transient-error retry + REST fallback (if CDN blocked/slow)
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
        // Fallback to native fetch REST query if jsDelivr @supabase/supabase-js CDN failed to load
        const rows = await directRestSelect(
          `students?select=id,name,password,grade,class_num&id=eq.${encodeURIComponent(cleanId)}&limit=1`,
          DEFAULT_FETCH_TIMEOUT_MS
        );
        return (Array.isArray(rows) && rows.length > 0) ? rows[0] : null;
      };

      const loginStartedAt = Date.now();
      for (let attempt = 0; attempt <= AUTH_RETRY_DELAYS_MS.length; attempt++) {
        try {
          studentRow = await queryStudentOnce();
          dbResponded = true;
          dbError = null;
          break;
        } catch (err) {
          dbError = err;
          console.warn(`[LMSIntegration-G1] Supabase login attempt ${attempt + 1} failed:`, err);
          const withinBudget = (Date.now() - loginStartedAt) < AUTH_RETRY_BUDGET_MS;
          if (attempt < AUTH_RETRY_DELAYS_MS.length && withinBudget && isTransientError(err)) {
            await new Promise((r) => setTimeout(r, AUTH_RETRY_DELAYS_MS[attempt]));
            continue;
          }
          break;
        }
      }

      if (dbResponded) {
        if (studentRow) {
          if (String(studentRow.password).trim() === cleanPw) {
            const userObj = {
              id: String(studentRow.id).trim(),
              name: String(studentRow.name || `학생 ${cleanId}`).trim(),
              grade: String(studentRow.grade || '1'),
              classNum: String(studentRow.class_num || cleanId.slice(2, 3) || '1'),
              role: 'student'
            };
            this.setCurrentUser(userObj);
            return { success: true, user: userObj, message: `환영합니다, ${userObj.name}님!` };
          } else {
            return { success: false, errorType: 'invalid_password', message: '비밀번호가 일치하지 않습니다.' };
          }
        }
      }

      // Fallback cache check (only if pre-populated mathlab_students_cache exists)
      try {
        const cachedStudentsRaw = localStorage.getItem('mathlab_students_cache');
        if (cachedStudentsRaw) {
          const cachedStudents = JSON.parse(cachedStudentsRaw);
          const matched = cachedStudents.find(s => String(s.id).trim() === cleanId);
          if (matched && String(matched.password).trim() === cleanPw) {
            const userObj = {
              id: matched.id,
              name: matched.name,
              grade: String(matched.grade || '1'),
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

      return { success: false, errorType: 'not_found', message: '영서중 수학 LMS DB에 등록되지 않은 학번이거나 비밀번호가 올바르지 않습니다.' };
    },

    /**
     * Load student's saved progress from Supabase DB + localStorage, isolated by unitId (u1, u2, u3, u4, u5)
     */
    async loadStudentProgress(studentId, targetUnitId) {
      if (!studentId) return { lastSubStep: '0-1', completedSteps: [], visitedSteps: [] };
      const cleanId = String(studentId).trim();
      const uId = String(targetUnitId || this.unitId || 'u1').toLowerCase();
      const localCacheKey = `${LOCAL_CACHE_PROGRESS_PREFIX}${uId}_${cleanId}`;
      const localProg = this.getProgressFromLocal(localCacheKey) || { lastSubStep: '0-1', completedSteps: [], visitedSteps: [] };

      const completedSet = new Set(Array.isArray(localProg.completedSteps) ? localProg.completedSteps : []);
      const visitedSet = new Set(Array.isArray(localProg.visitedSteps) ? localProg.visitedSteps : []);
      if (localProg.lastSubStep) visitedSet.add(localProg.lastSubStep);

      let dbLatestCompletedStep = null;
      let dbLatestAnyStep = null;
      let dbUpdatedAt = localProg.updatedAt || '';

      // Query Supabase Activity Submissions (narrow projection + PK order + 6s hard fallback so login never stalls)
      const sb = getSupabase();
      if (sb) {
        try {
          const queryPromise = sb
            .from('activity_submissions')
            .select('id, activity_title, answer_text, score, submitted_at')
            .eq('student_id', cleanId)
            .eq('grade', 1)
            .order('id', { ascending: false })
            .limit(200);
          const race = await withTimeout(queryPromise, 6000, { data: null, error: { message: 'timeout' } });
          const { data, error } = race.__timedOut ? { data: null, error: { message: 'timeout' } } : (race.value || {});

          if (!error && Array.isArray(data) && data.length > 0) {
            data.forEach((sub) => {
              const title = String(sub.activity_title || '');
              const ansTxt = String(sub.answer_text || '');
              const scoreNum = Number(sub.score || 0);

              // Unit Matching Check
              let isMatch = false;
              if (uId === 'u1' || uId === 'unit1') {
                isMatch = title.includes('소인수분해') || title.includes('[중1-1') || title.includes('u1');
              } else if (uId === 'u2' || uId === 'unit2') {
                isMatch = title.includes('정수와 유리수') || title.includes('[중1-2') || title.includes('u2');
              } else if (uId === 'u3' || uId === 'unit3') {
                isMatch = title.includes('문자와 식') || title.includes('[중1-3') || title.includes('u3');
              } else if (uId === 'u4' || uId === 'unit4') {
                isMatch = title.includes('좌표평면') || title.includes('[중1-4') || title.includes('u4') ||
                          (!title.includes('소인수분해') && !title.includes('정수와 유리수') && !title.includes('문자와 식') && !title.includes('도형의 기초') && !title.includes('[중1-1') && !title.includes('[중1-2') && !title.includes('[중1-3') && !title.includes('[중1-5'));
              } else if (uId === 'u5' || uId === 'unit5') {
                isMatch = title.includes('도형의 기초') || title.includes('[중1-5') || title.includes('u5');
              }

              if (isMatch) {
                const isHintOrCmd = title.includes('원격 힌트') || title.includes('원격 패스 명령');
                if (isHintOrCmd) return;
                const s = this.extractSubStepFromTitle(title);
                if (s) {
                  visitedSet.add(s);
                  if (!dbLatestAnyStep) dbLatestAnyStep = s;
                  if (scoreNum >= 100 || title.includes('교사 패스') || title.includes('원격 패스')) {
                    completedSet.add(s);
                    if (!dbLatestCompletedStep) dbLatestCompletedStep = s;
                  }
                }
                // Parse embedded progress tag [진도:0-1,0-2,...] if present in answer_text
                const progTagMatch = ansTxt.match(/\[진도:([0-9,\-\s]+)\]/);
                if (progTagMatch && progTagMatch[1]) {
                  progTagMatch[1].split(',').map(x => x.trim()).filter(Boolean).forEach(code => {
                    completedSet.add(code);
                    visitedSet.add(code);
                  });
                }
              }
            });

            if (data[0] && data[0].submitted_at) {
              dbUpdatedAt = data[0].submitted_at;
            }
          }
        } catch (sbErr) {
          console.warn('[Supabase DB] Error loading student progress:', sbErr);
        }
      }

      const mergedCompleted = Array.from(completedSet);
      const mergedVisited = Array.from(visitedSet);

      // Determine best lastSubStep: prefer non-'0-1' local lastSubStep, or dbLatestCompletedStep, or dbLatestAnyStep
      let resolvedLastStep = '0-1';
      if (localProg.lastSubStep && localProg.lastSubStep !== '0-1') {
        resolvedLastStep = localProg.lastSubStep;
      } else if (dbLatestCompletedStep) {
        resolvedLastStep = dbLatestCompletedStep;
      } else if (dbLatestAnyStep && dbLatestAnyStep !== '0-1') {
        resolvedLastStep = dbLatestAnyStep;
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
      console.log(`🌐 [LMSIntegration] Loaded progress for ${cleanId} (${uId}):`, progressObj);
      return progressObj;
    },

    lastSavedRemoteSig: '',
    lastSavedRemoteTime: 0,

    /**
     * Save student progress to Supabase DB + localStorage, isolated by unitId (u1, u2, u3, u4, u5)
     */
    async saveStudentProgress(subStepCode, data = {}, targetUnitId) {
      const uId = String(targetUnitId || this.unitId || 'u1').toLowerCase();
      let cleanId = '10101';
      let studentName = '학생';
      let classNum = 1;

      const activeUser = this.currentUser || this.getCurrentUserFromCache();
      if (data.studentId) {
        cleanId = String(data.studentId).trim();
        studentName = data.studentName || ((activeUser && String(activeUser.id) === cleanId) ? activeUser.name : `학생 ${cleanId}`);
        classNum = parseInt(data.classNum || cleanId.slice(2, 3)) || 1;
      } else if (activeUser && activeUser.id) {
        cleanId = String(activeUser.id).trim();
        studentName = activeUser.name || `학생 ${cleanId}`;
        classNum = parseInt(activeUser.classNum || cleanId.slice(2, 3)) || 1;
      }

      if (cleanId === '260523' || cleanId === '260831' || cleanId === '661227') {
        return { lastSubStep: subStepCode || '0-1', completedSteps: Array.isArray(data.completedSteps) ? data.completedSteps : [], visitedSteps: [] };
      }

      const localCacheKey = `${LOCAL_CACHE_PROGRESS_PREFIX}${uId}_${cleanId}`;
      const existing = this.getProgressFromLocal(localCacheKey) || { lastSubStep: '0-1', completedSteps: [], visitedSteps: [] };
      const completedSet = new Set(Array.isArray(existing.completedSteps) ? existing.completedSteps : []);
      const visitedSet = new Set(Array.isArray(existing.visitedSteps) ? existing.visitedSteps : []);

      if (Array.isArray(data.completedSteps)) {
        data.completedSteps.forEach(c => { if (c) { completedSet.add(c); visitedSet.add(c); } });
      }
      if (subStepCode) {
        visitedSet.add(subStepCode);
      }

      const score = typeof data.score === 'number' ? data.score : 0;
      const isCompletedSubmission = (score >= 100 || data.completed === true);
      if (subStepCode && isCompletedSubmission) {
        completedSet.add(subStepCode);
      }

      const updatedCompleted = Array.from(completedSet);
      const updatedVisited = Array.from(visitedSet);

      const progressObj = {
        lastSubStep: subStepCode || existing.lastSubStep || '0-1',
        completedSteps: updatedCompleted,
        visitedSteps: updatedVisited,
        updatedAt: new Date().toISOString()
      };

      // 1. Always save to local cache immediately
      this.saveProgressToLocal(localCacheKey, progressObj);

      // If navigation-only or skipRemote flag is set, do not insert score=0 rows into Supabase
      if (data.skipRemote || data.isNavigationOnly) {
        return progressObj;
      }

      // 2. Unit Title Formatting
      let unitPrefix = '[중1-1 소인수분해]';
      if (uId === 'u2' || uId === 'unit2') unitPrefix = '[중1-2 정수와 유리수]';
      else if (uId === 'u3' || uId === 'unit3') unitPrefix = '[중1-3 문자와 식]';
      else if (uId === 'u4' || uId === 'unit4') unitPrefix = '[중1-4 좌표평면]';
      else if (uId === 'u5' || uId === 'unit5') unitPrefix = '[중1-5 도형의 기초]';

      const activityTitle = data.activityTitle || `${unitPrefix} [단계: ${subStepCode || '0-1'}]`;
      let answerText = data.answerText || '';
      if (updatedCompleted.length > 0 && !answerText.includes('[진도:')) {
        answerText = `${answerText ? answerText + ' ' : (isCompletedSubmission ? '100점 완료 ' : '')}[진도:${updatedCompleted.join(',')}]`;
      }

      // Deduplicate identical remote saves within 3 seconds
      const remoteSig = `${cleanId}|${uId}|${subStepCode}|${score}|${answerText}`;
      const nowMs = Date.now();
      if (remoteSig === this.lastSavedRemoteSig && (nowMs - this.lastSavedRemoteTime) < 3000) {
        return progressObj;
      }
      this.lastSavedRemoteSig = remoteSig;
      this.lastSavedRemoteTime = nowMs;

      const payload = {
        student_id: cleanId,
        student_name: studentName,
        grade: 1,
        class_num: classNum,
        activity_title: activityTitle,
        answer_text: answerText,
        score: score,
        submitted_at: new Date().toISOString()
      };

      // 3. Save to Supabase
      const sb = getSupabase();
      if (sb) {
        try {
          await sb.from('activity_submissions').insert(payload);
          console.log(`🏛️ [Supabase DB] Saved activity for ${cleanId} (${uId}):`, subStepCode, `score=${score}`);
        } catch (e) {
          console.warn('[Supabase DB] Save activity error:', e);
        }
      }

      if (window.parent && window.parent !== window) {
        try {
          window.parent.postMessage({
            type: 'MATH_LMS_SUBMIT',
            activityTitle: payload.activity_title,
            answerText: payload.answer_text,
            score: payload.score,
            submittedAt: payload.submitted_at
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

    /**
     * Teacher Global Unlock: Saves unit-specific unlock boundary to Supabase DB
     */
    async saveGlobalUnlockStep(stepCode, targetUnitId) {
      const uId = String(targetUnitId || this.unitId || 'u1').toLowerCase();
      const cleanStep = String(stepCode || '0-1').trim();
      const sysKey = `SYS_UNLOCK_G1_${uId.toUpperCase()}`;

      this._cachedUnlockStep = cleanStep;
      this._cachedUnlockFetchedAt = Date.now();
      this._cachedUnlockUnit = uId;
      this.lastKnownUnlockStep = cleanStep;

      try {
        localStorage.setItem(`redbook_g1_${uId}_global_unlock_step`, cleanStep);
      } catch (e) {}

      const sb = getSupabase();
      if (sb) {
        try {
          // Save primary isolated key
          await sb.from('activity_submissions').insert({
            student_id: sysKey,
            student_name: '교사 관리자',
            grade: 1,
            class_num: 0,
            activity_title: sysKey,
            answer_text: cleanStep,
            score: 100,
            submitted_at: new Date().toISOString()
          });

          // If u4, also update SYS_UNLOCK_G1 for backwards compatibility
          if (uId === 'u4') {
            await sb.from('activity_submissions').insert({
              student_id: 'SYS_UNLOCK_G1',
              student_name: '교사 관리자',
              grade: 1,
              class_num: 0,
              activity_title: 'SYS_UNLOCK_G1',
              answer_text: cleanStep,
              score: 100,
              submitted_at: new Date().toISOString()
            });
          }

          console.log(`🏛️ [Supabase DB] Saved unlock boundary for ${uId} (${sysKey}):`, cleanStep);
        } catch (e) {
          console.warn('[Supabase DB] Save unlock step error:', e);
        }
      }
    },

    /**
     * Teacher Global Unlock: Loads unit-specific unlock boundary from Supabase DB
     */
    _cachedUnlockStep: null,
    _cachedUnlockFetchedAt: 0,
    _cachedUnlockUnit: null,

    async loadGlobalUnlockStep(targetUnitId, options = {}) {
      const uId = String(targetUnitId || this.unitId || 'u1').toLowerCase();
      const sysKey = `SYS_UNLOCK_G1_${uId.toUpperCase()}`;
      const forceRefresh = !!(options && options.force);

      let localSaved = '0-1';
      try {
        localSaved = localStorage.getItem(`redbook_g1_${uId}_global_unlock_step`) || '0-1';
      } catch (e) {}

      // Reuse fresh in-memory unlock boundary within 10s unless force-refreshed (avoids duplicate login round-trip)
      if (!forceRefresh && this._cachedUnlockStep && this._cachedUnlockUnit === uId && (Date.now() - this._cachedUnlockFetchedAt) < 10000) {
        return this._cachedUnlockStep;
      }

      const sb = getSupabase();
      if (sb) {
        try {
          const q1 = sb
            .from('activity_submissions')
            .select('answer_text')
            .eq('student_id', sysKey)
            .order('id', { ascending: false })
            .limit(1);
          const race1 = await withTimeout(q1, 5000, { data: null, error: { message: 'timeout' } });
          const { data, error } = race1.__timedOut ? { data: null, error: { message: 'timeout' } } : (race1.value || {});

          if (!error && Array.isArray(data) && data.length > 0 && data[0].answer_text) {
            const dbStep = String(data[0].answer_text).trim();
            if (dbStep) {
              this._cachedUnlockStep = dbStep;
              this._cachedUnlockFetchedAt = Date.now();
              this._cachedUnlockUnit = uId;
              try { localStorage.setItem(`redbook_g1_${uId}_global_unlock_step`, dbStep); } catch (e) {}
              return dbStep;
            }
          }

          // Fallback for coordinate unit u4 to SYS_UNLOCK_G1 (only when primary query succeeded with 0 rows)
          if (!error && uId === 'u4') {
            const q2 = sb
              .from('activity_submissions')
              .select('answer_text')
              .eq('student_id', 'SYS_UNLOCK_G1')
              .order('id', { ascending: false })
              .limit(1);
            const race2 = await withTimeout(q2, 4000, { data: null, error: { message: 'timeout' } });
            const { data: legacyData, error: legacyErr } = race2.__timedOut ? { data: null, error: { message: 'timeout' } } : (race2.value || {});

            if (!legacyErr && Array.isArray(legacyData) && legacyData.length > 0 && legacyData[0].answer_text) {
              const legacyStep = String(legacyData[0].answer_text).trim();
              if (legacyStep) {
                this._cachedUnlockStep = legacyStep;
                this._cachedUnlockFetchedAt = Date.now();
                this._cachedUnlockUnit = uId;
                return legacyStep;
              }
            }
          }
        } catch (e) {
          console.warn('[Supabase DB] Load unlock step error:', e);
        }
      }

      return localSaved;
    },

    lastKnownUnlockStep: null,
    unlockSyncIntervalId: null,
    unlockSyncInFlight: false,

    stopUnlockBoundarySync() {
      if (this.unlockSyncIntervalId) {
        clearInterval(this.unlockSyncIntervalId);
        this.unlockSyncIntervalId = null;
      }
      this.unlockSyncInFlight = false;
    },

    startUnlockBoundarySync(onUpdateCallback, intervalMs = 15000, targetUnitId) {
      const uId = String(targetUnitId || this.unitId || 'u1').toLowerCase();
      const safeInterval = Math.max(12000, Number(intervalMs) || 15000);
      this.stopUnlockBoundarySync();
      this.unlockSyncIntervalId = setInterval(async () => {
        if (this.unlockSyncInFlight) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        this.unlockSyncInFlight = true;
        try {
          const latestStep = await this.loadGlobalUnlockStep(uId, { force: true });
          if (latestStep && latestStep !== this.lastKnownUnlockStep) {
            this.lastKnownUnlockStep = latestStep;
            if (typeof onUpdateCallback === 'function') {
              onUpdateCallback(latestStep);
            }
          }
        } catch (e) {
        } finally {
          this.unlockSyncInFlight = false;
        }
      }, safeInterval);
    },

    autoSaveIntervalId: null,
    lastAutoSaveSig: '',

    startPeriodicAutoSave(getFormStateFn, intervalMs = 15000, targetUnitId) {
      const uId = String(targetUnitId || this.unitId || 'u1').toLowerCase();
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

    /**
     * Format ISO timestamp into Korean relative time label
     */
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

    /**
     * Helper: Extract substep code (e.g. '3-12', '5-7') from activity_title across current & legacy formats
     */
    extractSubStepFromTitle(title) {
      const stripped = String(title || '').replace(/\[중\d-\d[^\]]*\]/g, '').trim();
      const labeled = stripped.match(/(?:단계|작성 중|활동 중|오답 시도|교사 패스|교사 원격 패스)\]?[:\s]+(?:단계\s*)?([0-9]+-[0-9]+)/);
      if (labeled && labeled[1]) return labeled[1];
      const hyphen = stripped.match(/\b([0-9]-[0-9]{1,2})\b/);
      if (hyphen && hyphen[1]) return hyphen[1];
      // Legacy textbook section format: "4.5 7. [개념 3 ...]" -> "5-7"
      const legacySec = stripped.match(/^\d\.([1-6])\s+(\d{1,2})\./);
      if (legacySec && legacySec[1] && legacySec[2]) return `${legacySec[1]}-${legacySec[2]}`;
      // Legacy Tab 0 format: "0. 되짚어보기 2 ..." -> "0-2"
      const legacyZero = stripped.match(/^0\.\s*되짚어\s*보기\s*(\d)/);
      if (legacyZero && legacyZero[1]) return `0-${legacyZero[1]}`;
      return null;
    },

    /**
     * Helper: Does an activity_title belong to targetUnitId?
     */
    matchesUnitTitle(title, uId) {
      const t = String(title || '');
      if (uId === 'u1' || uId === 'unit1') {
        return t.includes('소인수분해') || t.includes('[중1-1') || t.includes('u1');
      } else if (uId === 'u2' || uId === 'unit2') {
        return t.includes('정수와 유리수') || t.includes('[중1-2') || t.includes('u2');
      } else if (uId === 'u3' || uId === 'unit3') {
        return t.includes('문자와 식') || t.includes('[중1-3') || t.includes('u3');
      } else if (uId === 'u4' || uId === 'unit4') {
        return t.includes('좌표평면') || t.includes('[중1-4') || t.includes('u4') ||
          (!t.includes('소인수분해') && !t.includes('정수와 유리수') && !t.includes('문자와 식') && !t.includes('도형의 기초') &&
           !t.includes('[중1-1') && !t.includes('[중1-2') && !t.includes('[중1-3') && !t.includes('[중1-5'));
      } else if (uId === 'u5' || uId === 'unit5') {
        return t.includes('도형의 기초') || t.includes('[중1-5') || t.includes('u5');
      }
      return true;
    },

    _cachedRosterG1: null,
    _cachedRosterG1At: 0,

    /**
     * Teacher 5x5 Live Monitoring: Fetch real registered students + live activity_submissions from Supabase DB
     */
    async loadClassMonitoringData(targetUnitId, totalStepsCount = 81) {
      const uId = String(targetUnitId || this.unitId || 'u4').toLowerCase();
      const sb = getSupabase();
      if (!sb) {
        return { students: [], fetchedAt: new Date().toISOString(), isCloudConnected: false };
      }

      try {
        const rosterFresh = Array.isArray(this._cachedRosterG1) && (Date.now() - this._cachedRosterG1At) < 60000;
        const stuPromise = rosterFresh
          ? Promise.resolve({ data: this._cachedRosterG1, error: null })
          : sb.from('students')
              .select('id, name, grade, class_num')
              .eq('grade', 1)
              .order('id', { ascending: true })
              .limit(500);

        const subPromise = sb.from('activity_submissions')
          .select('id, student_id, student_name, class_num, activity_title, answer_text, score, submitted_at')
          .eq('grade', 1)
          .order('id', { ascending: false })
          .limit(800);

        const [stuRes, subRes] = await Promise.all([stuPromise, subPromise]);
        if (!rosterFresh && !stuRes.error && Array.isArray(stuRes.data)) {
          this._cachedRosterG1 = stuRes.data;
          this._cachedRosterG1At = Date.now();
        }

        const rosterMap = new Map();
        const registeredIds = new Set();
        const isExcludedMonitorId = (sid, isRegistered) => {
          const s = String(sid || '').trim();
          const low = s.toLowerCase();
          if (!s || s.startsWith('SYS_') || s === '260523' || s === '260831' || s === '661227' || low === 'sjylim') return true;
          // Exclude synthetic QA/verification IDs (95xxx-99xxx) unless explicitly registered in students table
          if (!isRegistered && /^9[5-9]\d{3}$/.test(s)) return true;
          return false;
        };

        // 1. Seed real registered students from Supabase `students` table
        if (!stuRes.error && Array.isArray(stuRes.data)) {
          stuRes.data.forEach((st) => {
            const sid = String(st.id || '').trim();
            if (isExcludedMonitorId(sid, true)) return;
            registeredIds.add(sid);
            const cNum = parseInt(st.class_num || (sid.length >= 3 ? sid.charAt(2) : '1'), 10) || 1;
            rosterMap.set(sid, {
              id: sid,
              name: String(st.name || `학생 ${sid}`).trim(),
              classNum: cNum,
              step: '0-1',
              stepResolved: false,
              status: 'inactive',
              hasActivity: false,
              completedStepsSet: new Set(),
              wrongCount: 0,
              latestEventType: null,
              ans: '',
              lastSubmittedAt: null,
              lastActive: '미접속',
              score: 0,
              completedCount: 0,
              point: null
            });
          });
        }

        // 2. Aggregate live activity_submissions (newest-first)
        if (!subRes.error && Array.isArray(subRes.data)) {
          subRes.data.forEach((row) => {
            const sid = String(row.student_id || '').trim();
            if (isExcludedMonitorId(sid, registeredIds.has(sid))) return;
            const title = String(row.activity_title || '');
            if (!this.matchesUnitTitle(title, uId)) return;
            if (title.includes('원격 힌트') || title.includes('원격 패스 명령')) return;

            let st = rosterMap.get(sid);
            if (!st) {
              const cNum = parseInt(row.class_num || (sid.length >= 3 ? sid.charAt(2) : '1'), 10) || 1;
              st = {
                id: sid,
                name: String(row.student_name || `학생 ${sid}`).trim(),
                classNum: cNum,
                step: '0-1',
                stepResolved: false,
                status: 'active',
                hasActivity: false,
                completedStepsSet: new Set(),
                wrongCount: 0,
                latestEventType: null,
                ans: '',
                lastSubmittedAt: null,
                lastActive: '미접속',
                score: 0,
                completedCount: 0,
                point: null
              };
              rosterMap.set(sid, st);
            } else if (row.student_name && (!st.name || st.name.startsWith('학생'))) {
              st.name = String(row.student_name).trim();
            }

            const rawAns = String(row.answer_text || '');
            const cleanAns = rawAns.replace(/\s*\[진도:[^\]]*\]/g, '').trim();
            const scoreNum = Number(row.score || 0);
            const stepCode = this.extractSubStepFromTitle(title);
            const isPass = (scoreNum >= 100 || title.includes('교사 패스') || title.includes('원격 패스'));
            const isWrong = (title.includes('오답 시도') || scoreNum === 5);

            // First matching row (newest) determines latest timestamp; step resolves from newest row with a valid stepCode
            if (!st.hasActivity) {
              st.hasActivity = true;
              st.lastSubmittedAt = row.submitted_at || null;
              st.lastActive = this.formatRelativeTime(row.submitted_at);
              st.latestEventType = isPass ? 'pass' : (isWrong ? 'wrong' : 'active');
            }
            if (!st.stepResolved && stepCode) {
              st.step = stepCode;
              st.stepResolved = true;
            }

            // Capture latest meaningful non-placeholder answer text for current step
            if (!st.ans && cleanAns && cleanAns !== '현재 탐구 진행 중') {
              st.ans = cleanAns;
            }

            // Track completed steps from score >= 100 or embedded [진도:...] tag
            if (isPass && stepCode) {
              st.completedStepsSet.add(stepCode);
            }
            const progTagMatch = rawAns.match(/\[진도:([0-9,\-\s]+)\]/);
            if (progTagMatch && progTagMatch[1]) {
              progTagMatch[1].split(',').map(x => x.trim()).filter(Boolean).forEach(c => st.completedStepsSet.add(c));
            }

            // Count wrong attempts on the student's current active step
            if (isWrong && stepCode && stepCode === st.step) {
              st.wrongCount += 1;
            }
          });
        }

        // 3. Finalize computed fields (progress %, status)
        const list = Array.from(rosterMap.values()).map((st) => {
          const completedSteps = Array.from(st.completedStepsSet);
          const completedCount = completedSteps.length;
          const progressPct = Math.min(100, Math.round((completedCount / Math.max(1, totalStepsCount)) * 100));

          let status = 'inactive';
          if (st.hasActivity) {
            if (st.completedStepsSet.has(st.step) || st.latestEventType === 'pass') {
              status = 'submitted';
            } else if (st.wrongCount >= 2 || st.latestEventType === 'wrong') {
              status = 'stuck';
            } else {
              status = 'active';
            }
          }

          return {
            id: st.id,
            name: st.name,
            classNum: st.classNum,
            step: st.step,
            status: status,
            hasActivity: st.hasActivity,
            completedSteps: completedSteps,
            completedCount: completedCount,
            score: progressPct,
            wrongCount: st.wrongCount,
            ans: st.ans || (st.hasActivity ? '현재 단계 탐색 중' : '아직 접속 기록 없음'),
            lastSubmittedAt: st.lastSubmittedAt,
            lastActive: st.lastActive,
            point: st.point
          };
        });

        // Sort: active/stuck/submitted students first by latest timestamp desc, then inactive by student ID asc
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
        console.warn('[LMSIntegration] loadClassMonitoringData error:', err);
        return { students: [], fetchedAt: new Date().toISOString(), isCloudConnected: false };
      }
    },

    /**
     * Teacher -> Student: Send a real-time hint message via Supabase DB
     */
    async sendRemoteHint(studentId, hintText, targetUnitId) {
      const cleanId = String(studentId || '').trim();
      const cleanHint = String(hintText || '').trim();
      if (!cleanId || !cleanHint) return { success: false };
      const uId = String(targetUnitId || this.unitId || 'u4').toLowerCase();
      const cmdKey = `SYS_HINT_${uId.toUpperCase()}_${cleanId}`;
      const sb = getSupabase();
      if (!sb) return { success: false };

      try {
        const { error } = await sb.from('activity_submissions').insert({
          student_id: cmdKey,
          student_name: '교사 관리자',
          grade: 1,
          class_num: 0,
          activity_title: `[중1-4 좌표평면] [교사 원격 힌트]`,
          answer_text: cleanHint,
          score: 100,
          submitted_at: new Date().toISOString()
        });
        if (error) throw error;
        console.log(`📨 [Supabase DB] Sent remote hint to ${cleanId}:`, cleanHint);
        return { success: true };
      } catch (e) {
        console.warn('[Supabase DB] sendRemoteHint error:', e);
        return { success: false, error: e };
      }
    },

    /**
     * Teacher -> Student: Remote pass a student's current step via Supabase DB
     */
    async sendRemotePass(studentId, stepCode, studentName, targetUnitId) {
      const cleanId = String(studentId || '').trim();
      const cleanStep = String(stepCode || '0-1').trim();
      if (!cleanId || !cleanStep) return { success: false };
      const uId = String(targetUnitId || this.unitId || 'u4').toLowerCase();
      const cmdKey = `SYS_PASS_${uId.toUpperCase()}_${cleanId}`;
      const classNum = parseInt(cleanId.length >= 3 ? cleanId.charAt(2) : '1', 10) || 1;
      const sb = getSupabase();
      if (!sb) return { success: false };

      const nowIso = new Date().toISOString();
      try {
        const [r1, r2] = await Promise.all([
          // 1) Permanent completion row for student progress restoration
          sb.from('activity_submissions').insert({
            student_id: cleanId,
            student_name: studentName || `학생 ${cleanId}`,
            grade: 1,
            class_num: classNum,
            activity_title: `[중1-4 좌표평면] [교사 원격 패스: ${cleanStep}]`,
            answer_text: '교사 원격 패스 승인 완료',
            score: 100,
            submitted_at: nowIso
          }),
          // 2) Live command notification row for student's active browser
          sb.from('activity_submissions').insert({
            student_id: cmdKey,
            student_name: '교사 관리자',
            grade: 1,
            class_num: 0,
            activity_title: `[중1-4 좌표평면] [원격 패스 명령]`,
            answer_text: cleanStep,
            score: 100,
            submitted_at: nowIso
          })
        ]);
        if (r1.error) throw r1.error;
        if (r2.error) throw r2.error;
        console.log(`✅ [Supabase DB] Sent remote pass to ${cleanId} for step ${cleanStep}`);
        return { success: true };
      } catch (e) {
        console.warn('[Supabase DB] sendRemotePass error:', e);
        return { success: false, error: e };
      }
    },

    teacherCommandIntervalId: null,
    teacherCommandInFlight: false,

    stopTeacherCommandSync() {
      if (this.teacherCommandIntervalId) {
        clearInterval(this.teacherCommandIntervalId);
        this.teacherCommandIntervalId = null;
      }
      this.teacherCommandInFlight = false;
    },

    /**
     * Student-side Poller: Listen for real-time Teacher Remote Hints & Remote Passes
     * Uses a single combined IN query + in-flight guard + visibility pause to halve classroom DB load.
     */
    startTeacherCommandSync(studentId, handlers = {}, intervalMs = 8000, targetUnitId) {
      const cleanId = String(studentId || '').trim();
      if (!cleanId || cleanId === '260523' || cleanId === '260831') return;
      const uId = String(targetUnitId || this.unitId || 'u4').toLowerCase();
      const hintKey = `SYS_HINT_${uId.toUpperCase()}_${cleanId}`;
      const passKey = `SYS_PASS_${uId.toUpperCase()}_${cleanId}`;
      const seenHintStorage = `redbook_seen_hint_${uId}_${cleanId}`;
      const seenPassStorage = `redbook_seen_pass_${uId}_${cleanId}`;
      const safeInterval = Math.max(6000, Number(intervalMs) || 8000);

      this.stopTeacherCommandSync();

      const pollOnce = async () => {
        if (this.teacherCommandInFlight) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        const sb = getSupabase();
        if (!sb) return;
        this.teacherCommandInFlight = true;
        try {
          const { data, error } = await sb
            .from('activity_submissions')
            .select('id, student_id, answer_text, submitted_at')
            .in('student_id', [hintKey, passKey])
            .order('id', { ascending: false })
            .limit(6);

          if (!error && Array.isArray(data) && data.length > 0) {
            const latestHint = data.find((r) => r.student_id === hintKey);
            if (latestHint) {
              const lastSeen = parseInt(localStorage.getItem(seenHintStorage) || '0', 10) || 0;
              const ageMs = latestHint.submitted_at ? (Date.now() - new Date(latestHint.submitted_at).getTime()) : 0;
              if (latestHint.id > lastSeen && ageMs < 30 * 60 * 1000) {
                localStorage.setItem(seenHintStorage, String(latestHint.id));
                if (typeof handlers.onHint === 'function') {
                  handlers.onHint(String(latestHint.answer_text || ''), latestHint);
                }
              } else if (latestHint.id > lastSeen) {
                localStorage.setItem(seenHintStorage, String(latestHint.id));
              }
            }

            const latestPass = data.find((r) => r.student_id === passKey);
            if (latestPass) {
              const lastSeen = parseInt(localStorage.getItem(seenPassStorage) || '0', 10) || 0;
              const ageMs = latestPass.submitted_at ? (Date.now() - new Date(latestPass.submitted_at).getTime()) : 0;
              if (latestPass.id > lastSeen && ageMs < 30 * 60 * 1000) {
                localStorage.setItem(seenPassStorage, String(latestPass.id));
                if (typeof handlers.onPass === 'function') {
                  handlers.onPass(String(latestPass.answer_text || '').trim(), latestPass);
                }
              } else if (latestPass.id > lastSeen) {
                localStorage.setItem(seenPassStorage, String(latestPass.id));
              }
            }
          }
        } catch (e) {
        } finally {
          this.teacherCommandInFlight = false;
        }
      };

      pollOnce();
      this.teacherCommandIntervalId = setInterval(pollOnce, safeInterval);
    }
  };

  window.LMSIntegration = LMSIntegration;
  window.LMSIntegrationG1 = LMSIntegration;
})(typeof window !== 'undefined' ? window : globalThis);
