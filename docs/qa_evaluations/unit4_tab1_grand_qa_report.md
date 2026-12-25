# 📋 [중2 수학 4단원] Tab 1 [4.1 함수의 뜻] 스스로 해결해요 1문항 1페이지 6개 서브스텝 완전 분리 개편 실환경 QA 리포트

## 1. 개요 및 평가 결과
- **평가 일시**: 2026-09-30 22:10 (KST)
- **평가 도구**: `scripts/qa_browser_evaluator_g2_ch4.py` (Selenium Headless Chrome 실환경 런타임)
- **대상 파일**: `web_app/g2_ch4_linear_function.html` (동기화 원본: `projects/g2_ch4_linear_function/index.html`)
- **최종 판정**: **PASS (Class A+ 최우수 등급)**
- **획득 점수**: **150 / 150 (100.0% 만점)**
- **REJECT 결함 플래그**: **0건** (완전 무결점)

---

## 2. 세부 지표별 달성 현황

| 분류 | 점검 항목 (INTENT) | 배점 | 획득 | 상태 |
| :--- | :--- | :---: | :---: | :---: |
| **보안 및 인증** | INTENT-01A: 교사 계정 접속 모달을 통한 학습 뷰 전환 및 로그인 카드 완전 은닉 | 10 | 10 | ✅ PASS |
| | INTENT-01B: 학생 폼 교사 마스터 PIN(`[REDACTED_TEACHER_PIN]`, `[REDACTED_TEACHER_PIN]`, `[REDACTED_TEACHER_PIN]`) 듀얼 바이패스 | 5 | 5 | ✅ PASS |
| | INTENT-01C: 교사 관리자 헤더 UI 표기 및 관제 버튼 2종 활성화 | 5 | 5 | ✅ PASS |
| | INTENT-02: 4대 모달 관제 시스템 완비 | 5 | 5 | ✅ PASS |
| **UI / UX 규격** | INTENT-03: 포커스 네온 글로우 및 scale(1.04) 확대 인풋 CSS | 5 | 5 | ✅ PASS |
| | INTENT-04: bounceInCard 스프링 바운스 & Confetti 폭죽 엔진 | 5 | 5 | ✅ PASS |
| | INTENT-05: 3-Tier 화면 계층 구조 완비 | 5 | 5 | ✅ PASS |
| | INTENT-06: 캔버스 폰트 배율 적정성 및 프레임 안전성 | 5 | 5 | ✅ PASS |
| | INTENT-08, 09, 10: 스스로 해결해요 1문항 1페이지 및 전용 탭 위계 규격 준수 | 15 | 15 | ✅ PASS |
| **컨텐츠 및 인터랙션** | INTENT-07: 교과서 98~142쪽 1:1 무손실 서브스텝 매핑 (총 55단계 등록) | 10 | 10 | ✅ PASS |
| | INTENT-11, 12, 13, 14: 760x460 반응형 캔버스 인터랙션 실환경 렌더링 무결성 | 20 | 20 | ✅ PASS |
| | INTENT-15, 16, 17: 서브스텝 실환경 정답 채점 전수 통과 (55개 전 서브스텝 합격) | 15 | 15 | ✅ PASS |
| | INTENT-19, 20: 1024x768 태블릿 해상도 반응형 레이아웃 및 캔버스 비율 무결성 | 10 | 10 | ✅ PASS |
| **시스템 및 표준** | INTENT-21: Supabase LMS Cloud DB SDK 연동 완비 | 5 | 5 | ✅ PASS |
| | INTENT-22: 브라우저 콘솔 런타임 오류 0건 | 5 | 5 | ✅ PASS |
| | INTENT-23: 제로 스포일러 (정답 누출 0건) 완비 | 5 | 5 | ✅ PASS |
| | INTENT-24: 대단원 4단원 일차함수와 그래프 표준 아키텍처 규격 준수 | 5 | 5 | ✅ PASS |
| | INTENT-25: 실환경 내비게이션 & Tab 8 15개 서브스텝 e2e 연속 전환 완벽 검증 | 15 | 15 | ✅ PASS |
| **합계** | **24대 핵심 품질 지표 종합 심사** | **150** | **150** | **100.0%** |

---

## 3. Tab 1 [4.1 함수의 뜻] 1문항 1페이지 분리 개편 상세

기존 `Step 1-4`(1~3번 과밀)와 `Step 1-5`(4~6번 과밀)를 교과서 P.106 지면과 1:1로 대응하는 **6개 독립 서브스텝(`Step 1-4` ~ `Step 1-9`)**으로 전면 분리 개편 완료.

1. **Step 1-4 [스스로 해결해요 01번: 종이컵 쌓기와 함수의 뜻]**:
   - 높이 $7.5\text{ cm}$ 컵에 1개 추가당 $0.5\text{ cm}$ 증가
   - ⑴ 표 완성: $x=2 \rightarrow 8, x=3 \rightarrow 8.5, x=4 \rightarrow 9, x=5 \rightarrow 9.5$
   - ⑵ $y$는 $x$의 함수인가?: `함수이다`
   - 전용 캔버스: `drawFuncStep1_4Canvas` (종이컵 스택 및 실시간 높이 치수선 랩)
   - 컨트롤 패널: `#canvas-control-panel-1-4` (`➕ 컵 1개 더 쌓기`, `➖ 컵 1개 빼기`, `🔄 리셋`)

2. **Step 1-5 [스스로 해결해요 02번: 함수의 판별 O/X 진위 판정]**:
   - ⑴ 낮의 길이 $x$와 밤의 길이 $y$ ($y = 24 - x$) $\rightarrow$ `O`
   - ⑵ 자연수 $x$보다 작은 자연수 $y$ ($x=3$일 때 $y=1, 2$로 2개 대응 반례) $\rightarrow$ `X`
   - ⑶ 시속 $5\text{ km}$로 $x$시간 동안 걸은 거리 $y$ ($y = 5x$) $\rightarrow$ `O`
   - ⑷ 정육면체 모서리 $x$와 겉넓이 $y$ ($y = 6x^2$) $\rightarrow$ `O`
   - 전용 캔버스: `drawFuncStep1_5Canvas` (4가지 대응 관계 벤다이어그램 매핑 머신 랩)
   - 컨트롤 패널: `#canvas-control-panel-1-5` (`⑴ 낮과 밤`, `⑵ 작은 자연수`, `⑶ 시속 5km`, `⑷ 정육면체 겉넓이`)

3. **Step 1-6 [스스로 해결해요 03번: 분수 함수식과 미지수 계산]**:
   - 함수 $f(x) = \frac{a}{x}$에 $f(2) = -4$일 때 상수 $a = -8$
   - 전용 캔버스: `drawFuncStep1_6Canvas` (반비례 쌍곡선 $y = -\frac{8}{x}$ 및 점 $(2, -4)$ 투영선 랩)
   - 컨트롤 패널: `#canvas-control-panel-1-6` (`🎯 점 추적 및 쌍곡선 관찰`, `🔄 리셋`)

4. **Step 1-7 [스스로 해결해요 04번: 그래프에서 함숫값 읽기]**:
   - 함수 $y = f(x)$ 그래프에서 함숫값 읽기: $f(-2) = 2$, $f(4) = -4$
   - 전용 캔버스: `drawFuncStep1_7Canvas` (좌표평면 상의 점 $(-2, 2)$, $(4, -4)$ 투영 레이저 랩)
   - 컨트롤 패널: `#canvas-control-panel-1-7` (`📍 x=-2 투영`, `📍 x=4 투영`, `🔄 전체 표시`)

5. **Step 1-8 [스스로 해결해요 05번: 일차함수식의 함숫값과 미지수]**:
   - 함수 $f(x) = -4x$에서 $f(-2) = a = 8$, $f(b) = 12 \rightarrow b = -3 \rightarrow a + b = 5$
   - 전용 캔버스: `drawFuncStep1_8Canvas` (Function Machine 입력 $x \rightarrow$ 출력 $y$ 연산 랩)
   - 컨트롤 패널: `#canvas-control-panel-1-8` (`⚙️ x=-2 투입`, `⚙️ y=12 역추적`, `🔄 리셋`)

6. **Step 1-9 [스스로 해결해요 06번 [도전] & Tab 2 해금 피날레: 자동차 연비와 주행거리]**:
   - 휘발유 $1\text{ L}$에 $20\text{ km}$ 주행: ⑴ `함수이다`, ⑵ `20x`, ⑶ `900`
   - Tab 2 공식 해금 피날레 카드: `unlockAndGoToTab2()` 연동
   - 전용 캔버스: `drawFuncStep1_9Canvas` (자동차 고속도로 주행 60fps 애니메이션 & 거리 계측기 랩)
   - 컨트롤 패널: `#canvas-control-panel-1-9` (`🚗 10L 주행`, `🏁 45L 완주 주행`, `🔄 출발선 복귀`)

---

## 4. 아키텍처 및 품질 규격 검증
1. **플랫 DOM 배치**:
   - `#canvas-control-panel-1-1` ~ `1-9` 전 패널이 `#control-panels-container` 직하단에 플랫한 형제 노드로 배치됨 (러시안 인형 DOM 중첩 원천 배제).
2. **제로 스포일러 (Zero Answer Leakage)**:
   - placeholder 및 힌트에 정답 리터럴 노출 0건 확인 완료.
3. **교사 마스터 패스**:
   - `['[REDACTED_TEACHER_PIN]', '[REDACTED_TEACHER_PIN]', '[REDACTED_TEACHER_PIN]']` 바이패스 시 즉시 100점 프리패스 승인 및 폼 피드백 정상 작동.
4. **개행 규격**:
   - LF 개행 100% 유지 (`Has CR: false`).
