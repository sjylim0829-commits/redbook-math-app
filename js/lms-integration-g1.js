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

  let supabaseClient = null;

  function getSupabase() {
    if (!supabaseClient && typeof window.supabase !== 'undefined') {
      try {
        supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      } catch (err) {
        console.warn('⚠️ [LMSIntegration-G1] Supabase init warning:', err);
      }
    }
    return supabaseClient;
  }

  const LMSIntegration = {
    unitId: 'u1',
    currentUser: null,
    _ssoUser: null,
    _messageBound: false,
    onStudentLoadedCallback: null,

    bootstrapFromEmbedContext() {
      try {
        const params = new URLSearchParams(window.location.search || '');
        const isEmbed = params.get('lms_embed') === '1' || (window.parent && window.parent !== window);
        const uid = (params.get('lms_uid') || '').trim();
        const role = (params.get('lms_role') || 'student').trim();

        if (isEmbed && document.documentElement) {
          document.documentElement.classList.add('lms-embedded');
          if (role !== 'teacher') {
            document.documentElement.classList.add('lms-embedded-student');
          }
        }

        this.injectTabletAndEmbedStyles();

        if (uid) {
          const ssoObj = {
            id: uid,
            name: (params.get('lms_name') || uid).trim(),
            grade: (params.get('lms_grade') || '2').trim(),
            classNum: (params.get('lms_class') || uid.slice(2, 3) || '1').trim(),
            role: role === 'teacher' ? 'teacher' : 'student'
          };
          this._ssoUser = ssoObj;
          this.setCurrentUser(ssoObj);
        }
      } catch (e) {}
    },

    injectTabletAndEmbedStyles() {
      if (typeof document === 'undefined' || document.getElementById('curlymath-tablet-readability')) return;
      const style = document.createElement('style');
      style.id = 'curlymath-tablet-readability';
      style.textContent = `
        html, body {
          height: 100vh;
          height: 100dvh !important;
        }
        .main-container {
          flex: 1 1 auto !important;
          height: auto !important;
          min-height: 0 !important;
        }
        /* Reclaim duplicate header height when embedded as a student inside curlymath */
        html.lms-embedded-student header.app-header {
          display: none !important;
        }
        .tab-bar-container,
        .substep-pills-bar {
          -webkit-overflow-scrolling: touch;
          scrollbar-width: none;
        }
        .tab-bar-container::-webkit-scrollbar,
        .substep-pills-bar::-webkit-scrollbar {
          display: none;
        }

        /* Tablet Landscape & Compact Desktop Readability (<= 1180px) */
        @media (max-width: 1180px) {
          header.app-header {
            height: 42px !important;
            min-height: 42px !important;
            padding: 4px 14px !important;
          }
          .tab-bar-container {
            height: 38px !important;
            min-height: 38px !important;
            padding: 4px 12px !important;
          }
          .substep-bar,
          .substep-pills-bar {
            min-height: 38px !important;
            padding: 4px 12px !important;
          }
          .right-work-panel,
          .sidebar-section {
            padding: 14px 16px !important;
            gap: 12px !important;
          }
          .card,
          .scaffold-card {
            padding: 14px 16px !important;
          }
          .card h4,
          .scaffold-card h3 {
            font-size: 0.98rem !important;
            line-height: 1.48 !important;
          }
          .card p,
          .scaffold-card p {
            font-size: 0.92rem !important;
            line-height: 1.56 !important;
          }
          /* Prevent iPadOS / Android tablet auto-zoom on input focus */
          .proof-input-text,
          .form-control,
          select.substep-dropdown-select {
            font-size: 16px !important;
          }
        }

        /* Tablet Portrait & Narrow Split: Clean Top-Canvas / Bottom-Worksheet Stack (<= 820px) */
        @media (max-width: 820px) {
          #view-activity.view-panel.active,
          .activity-layout {
            display: flex !important;
            flex-direction: column !important;
            height: 100% !important;
            overflow-y: auto !important;
            -webkit-overflow-scrolling: touch;
          }
          .canvas-panel {
            flex: 0 0 auto !important;
            width: 100% !important;
            height: 44dvh !important;
            min-height: 340px !important;
            max-height: 440px !important;
            border-right: none !important;
            border-bottom: 1px solid #cbd5e1 !important;
          }
          .plane-section {
            flex: 0 0 auto !important;
            width: 100% !important;
            height: 505px !important;
            min-height: 495px !important;
            max-height: 520px !important;
            border-right: none !important;
            border-bottom: 1px solid #cbd5e1 !important;
          }
          .right-work-panel,
          .sidebar-section {
            flex: 1 0 auto !important;
            width: 100% !important;
            height: auto !important;
            overflow-y: visible !important;
            padding: 16px 18px 36px !important;
          }
          .substep-dropdown-select {
            min-width: 0 !important;
            flex: 1 1 auto;
          }
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    },

    autoEnterActivityIfAuthenticated() {
      const user = this.getCurrentUserFromCache();
      if (!user || !user.id) return;

      const loginView = document.getElementById('view-login');
      if (!loginView) return;

      const isLoginVisible = loginView.classList.contains('active') ||
        (window.getComputedStyle && window.getComputedStyle(loginView).display !== 'none');
      if (!isLoginVisible) return;

      let pageState = null;
      try {
        pageState = Function('return typeof state !== "undefined" ? state : null')();
      } catch (e) {}

      const isTeacher = user.role === 'teacher' || user.id === '260523' || user.id === '260831';

      if (pageState && typeof pageState === 'object') {
        pageState.currentUser = user;
        pageState.studentId = user.id;
        pageState.studentName = user.name;
        pageState.isTeacherLoggedIn = isTeacher;
      }

      if (typeof window.applyLoginSuccess === 'function') {
        const label = isTeacher
          ? '임종윤 선생님 (교사 관리자)'
          : `${user.name} (${user.id})`;
        window.applyLoginSuccess(label);
      } else if (typeof window.switchView === 'function') {
        const infoEl = document.getElementById('current-user-info');
        if (infoEl) {
          infoEl.textContent = isTeacher
            ? '임종윤 선생님 (교사 관리자)'
            : `${user.name} (${user.id})`;
        }
        window.switchView('activity');
        if (typeof window.loadSubStep === 'function') {
          try { window.loadSubStep('0-1'); } catch (e) {}
        }
      }

      setTimeout(() => {
        try { window.dispatchEvent(new Event('resize')); } catch (e) {}
      }, 60);
    },

    bindHandshakeListeners() {
      if (this._messageBound) return;
      this._messageBound = true;

      window.addEventListener('message', (event) => {
        if (!event.data || typeof event.data !== 'object') return;
        if (event.data.type === 'MATH_LMS_INIT_STUDENT' && event.data.student) {
          const st = event.data.student;
          const userObj = {
            id: String(st.id || '').trim(),
            name: String(st.name || '').trim(),
            grade: String(st.grade || '1').trim(),
            classNum: String(st.classNum || st.class_num || '1').trim(),
            role: st.role || 'student'
          };
          this._ssoUser = userObj;
          this.setCurrentUser(userObj);
          if (this.onStudentLoadedCallback) {
            this.onStudentLoadedCallback(this.currentUser);
          }
          this.autoEnterActivityIfAuthenticated();
        }
      });

      if (window.parent && window.parent !== window) {
        try {
          window.parent.postMessage({ type: 'MATH_LMS_REQUEST_STUDENT_INFO' }, '*');
        } catch (e) {}
      }
    },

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

      this.bindHandshakeListeners();
    },

    setUnitId(unitId) {
      if (unitId) this.unitId = String(unitId).toLowerCase();
    },

    getCurrentUserFromCache() {
      if (this._ssoUser && this._ssoUser.id) {
        return this._ssoUser;
      }
      try {
        const raw = localStorage.getItem(LOCAL_CACHE_USER_KEY) || localStorage.getItem(LOCAL_CACHE_USER_KEY_LEGACY);
        if (raw) return JSON.parse(raw);
      } catch (e) {}
      return null;
    },

    setCurrentUser(userObj) {
      this.currentUser = userObj;
      if (!userObj) {
        this._ssoUser = null;
      }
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
        return { success: true, user: masterUser, student: masterUser, message: '선생님 마스터 비밀번호로 인증되었습니다.' };
      }

      // Supabase Direct Query
      const sb = getSupabase();
      if (sb) {
        try {
          const { data, error } = await sb
            .from('students')
            .select('*')
            .eq('id', cleanId)
            .maybeSingle();

          if (!error && data) {
            if (String(data.password).trim() === cleanPw) {
              const userObj = {
                id: String(data.id).trim(),
                name: String(data.name || `학생 ${cleanId}`).trim(),
                grade: String(data.grade || '1'),
                classNum: String(data.class_num || cleanId.slice(2, 3) || '1'),
                role: 'student'
              };
              this.setCurrentUser(userObj);
              return { success: true, user: userObj, student: userObj, message: `환영합니다, ${userObj.name}님!` };
            } else {
              return { success: false, message: '비밀번호가 일치하지 않습니다.' };
            }
          }
        } catch (err) {
          console.warn('[LMSIntegration-G1] Supabase login error:', err);
        }
      }

      // Fallback cache check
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

      return { success: false, message: '영서중 수학 LMS DB에 등록되지 않은 학번이거나 비밀번호가 올바르지 않습니다.' };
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

      // Query Supabase Activity Submissions
      const sb = getSupabase();
      if (sb) {
        try {
          const { data, error } = await sb
            .from('activity_submissions')
            .select('*')
            .eq('student_id', cleanId)
            .eq('grade', 1)
            .order('submitted_at', { ascending: false })
            .limit(300);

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
                const match = title.match(/(?:단계|교사 패스\]?):\s*([0-9]-[0-9]+)/) || title.match(/([0-9]-[0-9]+)/);
                if (match && match[1]) {
                  const s = match[1];
                  visitedSet.add(s);
                  if (!dbLatestAnyStep) dbLatestAnyStep = s;
                  if (scoreNum >= 100 || title.includes('교사 패스')) {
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
      if (activeUser && activeUser.id) {
        cleanId = String(activeUser.id).trim();
        studentName = activeUser.name || `학생 ${cleanId}`;
        classNum = parseInt(activeUser.classNum || cleanId.slice(2, 3)) || 1;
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
      if (isCompletedSubmission && updatedCompleted.length > 0 && !answerText.includes('[진도:')) {
        answerText = `${answerText ? answerText + ' ' : '100점 완료 '}[진도:${updatedCompleted.join(',')}]`;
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
        grade: parseInt(activeUser && activeUser.grade, 10) || 1,
        class_num: classNum,
        activity_title: activityTitle,
        answer_text: answerText,
        score: score,
        submitted_at: new Date().toISOString()
      };

      // 3. Save to Supabase
      let savedToSupabase = false;
      const sb = getSupabase();
      if (sb) {
        try {
          const { error: insErr } = await sb.from('activity_submissions').insert(payload);
          if (!insErr) {
            savedToSupabase = true;
            console.log(`🏛️ [Supabase DB] Saved activity for ${cleanId} (${uId}):`, subStepCode, `score=${score}`);
          }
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
            submittedAt: payload.submitted_at,
            alreadySavedToCloud: savedToSupabase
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
    async loadGlobalUnlockStep(targetUnitId) {
      const uId = String(targetUnitId || this.unitId || 'u1').toLowerCase();
      const sysKey = `SYS_UNLOCK_G1_${uId.toUpperCase()}`;

      let localSaved = '0-1';
      try {
        localSaved = localStorage.getItem(`redbook_g1_${uId}_global_unlock_step`) || '0-1';
      } catch (e) {}

      const sb = getSupabase();
      if (sb) {
        try {
          const { data, error } = await sb
            .from('activity_submissions')
            .select('*')
            .eq('student_id', sysKey)
            .order('id', { ascending: false })
            .limit(1);

          if (!error && Array.isArray(data) && data.length > 0 && data[0].answer_text) {
            const dbStep = String(data[0].answer_text).trim();
            if (dbStep) {
              try { localStorage.setItem(`redbook_g1_${uId}_global_unlock_step`, dbStep); } catch (e) {}
              return dbStep;
            }
          }

          // Fallback for coordinate unit u4 to SYS_UNLOCK_G1
          if (uId === 'u4') {
            const { data: legacyData, error: legacyErr } = await sb
              .from('activity_submissions')
              .select('*')
              .eq('student_id', 'SYS_UNLOCK_G1')
              .order('id', { ascending: false })
              .limit(1);

            if (!legacyErr && Array.isArray(legacyData) && legacyData.length > 0 && legacyData[0].answer_text) {
              const legacyStep = String(legacyData[0].answer_text).trim();
              if (legacyStep) return legacyStep;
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

    startUnlockBoundarySync(onUpdateCallback, intervalMs = 5000, targetUnitId) {
      const uId = String(targetUnitId || this.unitId || 'u1').toLowerCase();
      if (this.unlockSyncIntervalId) clearInterval(this.unlockSyncIntervalId);
      this.unlockSyncIntervalId = setInterval(async () => {
        try {
          const latestStep = await this.loadGlobalUnlockStep(uId);
          if (latestStep && latestStep !== this.lastKnownUnlockStep) {
            this.lastKnownUnlockStep = latestStep;
            if (typeof onUpdateCallback === 'function') {
              onUpdateCallback(latestStep);
            }
          }
        } catch (e) {}
      }, intervalMs);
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
                answerText: ans,
                score: info.score || 0,
                completedSteps: info.completedSteps,
                skipRemote: skipRemote
              }, uId);
            }
          }
        } catch (e) {}
      }, intervalMs);
    }
  };

  // Auto-bootstrap SSO params, tablet readability CSS, and iframe handshake for all Redbook pages
  LMSIntegration.bootstrapFromEmbedContext();
  LMSIntegration.bindHandshakeListeners();

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
      setTimeout(() => LMSIntegration.autoEnterActivityIfAuthenticated(), 20);
    });
    window.addEventListener('load', () => {
      setTimeout(() => LMSIntegration.autoEnterActivityIfAuthenticated(), 40);
    });
  }

  window.LMSIntegration = LMSIntegration;
  window.LMSIntegrationG1 = LMSIntegration;
})(typeof window !== 'undefined' ? window : globalThis);
