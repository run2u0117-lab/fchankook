// ===== 팀 업무 혁신 & 노하우 발표 시스템 프론트엔드 로직 =====

const STATE = {
    presentations: [],
    filterDate: '',
    searchQuery: '',
    isAdmin: false,
    adminPassword: ''
};

// DOM 요소 참조
const els = {
    presentationList: document.getElementById('presentationList'),
    presentationCount: document.getElementById('presentationCount'),
    filterDate: document.getElementById('filterDate'),
    resetFilterBtn: document.getElementById('resetFilterBtn'),
    searchInput: document.getElementById('searchInput'),
    adminToggleBtn: document.getElementById('adminToggleBtn'),
    adminBtnText: document.getElementById('adminBtnText'),
    adminBtnIcon: document.getElementById('adminBtnIcon'),
    openCreateBtn: document.getElementById('openCreateBtn'),

    // 발표 등록/수정 모달
    presModal: document.getElementById('presModal'),
    presForm: document.getElementById('presForm'),
    modalTitle: document.getElementById('modalTitle'),
    formPresId: document.getElementById('formPresId'),
    formDate: document.getElementById('formDate'),
    formPresenter: document.getElementById('formPresenter'),
    formDept: document.getElementById('formDept'),
    formPresTitle: document.getElementById('formPresTitle'),
    formProblem: document.getElementById('formProblem'),
    formFiles: document.getElementById('formFiles'),
    existingAttachmentsPreview: document.getElementById('existingAttachmentsPreview'),
    formSolution: document.getElementById('formSolution'),
    formImpact: document.getElementById('formImpact'),
    formAssets: document.getElementById('formAssets'),
    closePresModalBtn: document.getElementById('closePresModalBtn'),
    cancelPresModalBtn: document.getElementById('cancelPresModalBtn'),

    // 관리자 인증 모달
    adminModal: document.getElementById('adminModal'),
    adminForm: document.getElementById('adminForm'),
    adminPwInput: document.getElementById('adminPwInput'),
    adminErrorMsg: document.getElementById('adminErrorMsg'),
    closeAdminModalBtn: document.getElementById('closeAdminModalBtn'),
    cancelAdminBtn: document.getElementById('cancelAdminBtn'),

    // 설문 결과 모달
    surveyModal: document.getElementById('surveyModal'),
    surveyForm: document.getElementById('surveyForm'),
    surveyPresId: document.getElementById('surveyPresId'),
    surveyRating: document.getElementById('surveyRating'),
    surveyApplicability: document.getElementById('surveyApplicability'),
    surveyResponses: document.getElementById('surveyResponses'),
    surveyPositiveRate: document.getElementById('surveyPositiveRate'),
    surveyFeedback: document.getElementById('surveyFeedback'),
    surveyAdminNotes: document.getElementById('surveyAdminNotes'),
    closeSurveyModalBtn: document.getElementById('closeSurveyModalBtn'),
    cancelSurveyBtn: document.getElementById('cancelSurveyBtn'),

    // 라이트박스
    imageLightbox: document.getElementById('imageLightbox'),
    lightboxImg: document.getElementById('lightboxImg')
};

let currentEditingAttachments = [];

// 초기 실행
document.addEventListener('DOMContentLoaded', () => {
    checkSavedAdminSession();
    fetchPresentations();
    setupEventHandlers();
    setupSSE();
});

// 관리자 세션 체크
function checkSavedAdminSession() {
    const saved = sessionStorage.getItem('admin_session');
    if (saved === 'innovation2027') {
        setAdminState(true, 'innovation2027');
    }
}

function setAdminState(isAdmin, password = '') {
    STATE.isAdmin = isAdmin;
    STATE.adminPassword = password;
    if (isAdmin) {
        sessionStorage.setItem('admin_session', password);
        els.adminToggleBtn.classList.add('verified');
        els.adminBtnIcon.textContent = '🔓';
        els.adminBtnText.textContent = '관리자 모드 (인증됨)';
    } else {
        sessionStorage.removeItem('admin_session');
        els.adminToggleBtn.classList.remove('verified');
        els.adminBtnIcon.textContent = '🔒';
        els.adminBtnText.textContent = '관리자 모드';
    }
    renderPresentations();
}

// 이벤트 핸들러 등록
function setupEventHandlers() {
    // 필터링 및 검색
    els.filterDate.addEventListener('change', (e) => {
        STATE.filterDate = e.target.value;
        renderPresentations();
    });

    els.resetFilterBtn.addEventListener('click', () => {
        STATE.filterDate = '';
        els.filterDate.value = '';
        STATE.searchQuery = '';
        els.searchInput.value = '';
        renderPresentations();
    });

    els.searchInput.addEventListener('input', (e) => {
        STATE.searchQuery = e.target.value.toLowerCase().trim();
        renderPresentations();
    });

    // 관리자 버튼 클릭
    els.adminToggleBtn.addEventListener('click', () => {
        if (STATE.isAdmin) {
            if (confirm('관리자 모드를 로그아웃 하시겠습니까?')) {
                setAdminState(false);
            }
        } else {
            openAdminModal();
        }
    });

    // 관리자 모달 제어
    els.closeAdminModalBtn.addEventListener('click', closeAdminModal);
    els.cancelAdminBtn.addEventListener('click', closeAdminModal);
    els.adminForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const pw = els.adminPwInput.value.trim();
        try {
            const res = await fetch('/api/admin/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: pw })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                setAdminState(true, pw);
                closeAdminModal();
            } else {
                els.adminErrorMsg.textContent = data.error || '비밀번호가 올바르지 않습니다.';
                els.adminErrorMsg.style.display = 'block';
            }
        } catch (err) {
            els.adminErrorMsg.textContent = '관리자 인증 중 네트워크 오류가 발생했습니다.';
            els.adminErrorMsg.style.display = 'block';
        }
    });

    // 발표 등록 버튼 클릭
    els.openCreateBtn.addEventListener('click', () => {
        openPresModal();
    });

    els.closePresModalBtn.addEventListener('click', closePresModal);
    els.cancelPresModalBtn.addEventListener('click', closePresModal);

    // 발표 폼 서밋
    els.presForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        await handlePresFormSubmit();
    });

    // 설문 모달 제어
    els.closeSurveyModalBtn.addEventListener('click', closeSurveyModal);
    els.cancelSurveyBtn.addEventListener('click', closeSurveyModal);
    els.surveyForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        await handleSurveyFormSubmit();
    });

    // 라이트박스 닫기
    els.imageLightbox.addEventListener('click', () => {
        els.imageLightbox.classList.remove('active');
    });
}

// 발표 목록 API 호출
async function fetchPresentations() {
    try {
        const res = await fetch('/api/presentations');
        if (!res.ok) throw new Error('목록을 가져오지 못했습니다.');
        STATE.presentations = await res.json();
        renderPresentations();
    } catch (err) {
        console.error('Error fetching presentations:', err);
        els.presentationList.innerHTML = `
            <div style="text-align: center; padding: 3rem; color: #f87171;">
                발표 목록을 불러오는 중 오류가 발생했습니다.<br>잠시 후 다시 시도해 주세요.
            </div>
        `;
    }
}

// 화면 렌더링
function renderPresentations() {
    let list = STATE.presentations;

    if (STATE.filterDate) {
        list = list.filter(p => p.event_date === STATE.filterDate);
    }

    if (STATE.searchQuery) {
        list = list.filter(p => {
            const fullText = `${p.title} ${p.presenter_name} ${p.department} ${p.problem_def} ${p.solution_knowhow} ${p.improvement_effect} ${p.shared_assets}`.toLowerCase();
            return fullText.includes(STATE.searchQuery);
        });
    }

    els.presentationCount.textContent = `${list.length}건 표시 중`;

    if (list.length === 0) {
        els.presentationList.innerHTML = `
            <div style="text-align: center; padding: 4rem 2rem; background: var(--pres-card-bg); border-radius: 16px; border: 1px dashed var(--pres-border);">
                <div style="font-size: 2.5rem; margin-bottom: 0.75rem;">💡</div>
                <h3 style="margin: 0 0 0.5rem 0; color: #ffffff;">등록된 발표 내역이 없습니다</h3>
                <p style="color: var(--pres-muted); font-size: 0.9rem; margin: 0 0 1.25rem 0;">
                    ${STATE.filterDate ? `선택하신 날짜(${STATE.filterDate})에 신청된 발표가 없습니다.` : '팀원들과 공유하고 싶은 업무 혁신 노하우를 가장 먼저 등록해 보세요!'}
                </p>
                <button type="button" class="pres-btn pres-btn-primary" onclick="openPresModal('${STATE.filterDate || ''}')">
                    + 이 날짜에 첫 발표 등록하기
                </button>
            </div>
        `;
        return;
    }

    els.presentationList.innerHTML = list.map(item => createPresentationCardHTML(item)).join('');
}

// 발표 카드 HTML 생성 (4대 표준 포맷 규격 반영)
function createPresentationCardHTML(p) {
    const attachments = Array.isArray(p.problem_attachments) ? p.problem_attachments : [];

    const hasSurvey = p.survey_id !== null && p.survey_id !== undefined;

    return `
    <article class="pres-card" id="pres-card-${p.id}">
        <!-- 상단 헤더 -->
        <header class="pres-card-header">
            <div>
                <div class="pres-card-meta">
                    <span class="pres-date-badge">
                        📅 ${escapeHtml(p.event_date)}
                    </span>
                    <span class="pres-presenter-badge">
                        👤 ${escapeHtml(p.presenter_name)} ${p.department ? `(${escapeHtml(p.department)})` : ''}
                    </span>
                    ${hasSurvey ? `
                        <span style="background: rgba(245, 158, 11, 0.2); border: 1px solid rgba(245, 158, 11, 0.4); color: #fbbf24; font-size: 0.78rem; font-weight: 700; padding: 0.3rem 0.65rem; border-radius: 6px;">
                            ⭐ 만족도 ${Number(p.rating_score || 5).toFixed(1)} / 5.0 (응답 ${p.response_count || 0}명)
                        </span>
                    ` : `
                        <span style="background: rgba(100, 116, 139, 0.2); color: #94a3b8; font-size: 0.78rem; padding: 0.3rem 0.65rem; border-radius: 6px;">
                            설문 대기 중
                        </span>
                    `}
                </div>
                <h3 class="pres-card-title">${escapeHtml(p.title)}</h3>
            </div>

            <div class="pres-card-actions">
                <button type="button" class="pres-icon-btn" onclick="copyPresentationMarkdown(${p.id})" title="마크다운 양식으로 클립보드 복사">
                    📋 포맷 복사
                </button>
                <button type="button" class="pres-icon-btn" onclick="editPresentation(${p.id})" title="발표 내용 수정">
                    ✏️ 수정
                </button>
                <button type="button" class="pres-icon-btn delete" onclick="deletePresentation(${p.id})" title="발표 삭제">
                    🗑️ 삭제
                </button>
            </div>
        </header>

        <!-- 본문 4대 포맷 섹션 -->
        <div class="pres-card-body">
            <!-- 1. 문제 정의 -->
            <section class="pres-section">
                <div class="pres-section-title problem">
                    <span>🚨 1. 문제 정의</span>
                </div>
                <div class="pres-section-content">${escapeHtml(p.problem_def)}</div>
                ${attachments.length > 0 ? `
                    <div style="margin-top: 0.5rem;">
                        <span style="font-size: 0.78rem; color: var(--pres-muted); display: block; margin-bottom: 0.35rem;">📷 현황 확인 캡처 / 증빙자료 (클릭하여 확대)</span>
                        <div class="pres-attachments-grid">
                            ${attachments.map(url => `
                                <img src="${escapeHtml(url)}" class="pres-attachment-thumb" onclick="openLightbox('${escapeHtml(url)}')" alt="현황 확인 캡처" />
                            `).join('')}
                        </div>
                    </div>
                ` : ''}
            </section>

            <!-- 2. 해결 노하우 -->
            <section class="pres-section">
                <div class="pres-section-title solution">
                    <span>💡 2. 해결 노하우</span>
                </div>
                <div class="pres-section-content">${escapeHtml(p.solution_knowhow)}</div>
            </section>

            <!-- 3. 개선 효과 -->
            <section class="pres-section">
                <div class="pres-section-title impact">
                    <span>📈 3. 개선 효과</span>
                </div>
                <div class="pres-section-content">${escapeHtml(p.improvement_effect)}</div>
            </section>

            <!-- 4. 공유 자산 -->
            <section class="pres-section">
                <div class="pres-section-title assets">
                    <span>🔗 4. 공유 자산</span>
                </div>
                <div class="pres-section-content">${escapeHtml(p.shared_assets || '(공유된 링크 또는 코드가 없습니다)')}</div>
                ${p.shared_assets ? `
                    <div style="margin-top: 0.4rem;">
                        <button type="button" class="pres-btn pres-btn-secondary" style="padding: 0.4rem 0.75rem; font-size: 0.8rem;" onclick="copyToClipboard('${escapeJsString(p.shared_assets)}')">
                            🔗 자산 내용 복사하기
                        </button>
                    </div>
                ` : ''}
            </section>

            <!-- 설문 조사 결과 섹션 (모든 사용자 열람 + 관리자 전용 수정 권한) -->
            <section class="pres-section full-width pres-survey-box">
                <div class="pres-survey-header">
                    <div class="pres-section-title survey" style="border-bottom: none; padding-bottom: 0;">
                        <span>📊 세션 피드백 & 설문 조사 결과</span>
                    </div>
                    <div>
                        ${STATE.isAdmin ? `
                            <button type="button" class="pres-btn pres-btn-admin" style="padding: 0.45rem 0.85rem; font-size: 0.82rem;" onclick="openSurveyModal(${p.id})">
                                📝 설문 결과 입력 / 수정 (관리자)
                            </button>
                        ` : `
                            <button type="button" class="pres-btn pres-btn-secondary" style="padding: 0.4rem 0.75rem; font-size: 0.8rem;" onclick="openAdminModal()">
                                🔒 관리자 인증 후 설문 수정
                            </button>
                        `}
                    </div>
                </div>

                ${hasSurvey ? `
                    <div class="pres-survey-stats">
                        <div class="pres-stat-card">
                            <div class="pres-stat-lbl">종합 만족도</div>
                            <div class="pres-stat-val">⭐ ${Number(p.rating_score || 5).toFixed(1)} / 5.0</div>
                        </div>
                        <div class="pres-stat-card">
                            <div class="pres-stat-lbl">업무 적용성</div>
                            <div class="pres-stat-val">🎯 ${Number(p.applicability_score || 5).toFixed(1)} / 5.0</div>
                        </div>
                        <div class="pres-stat-card">
                            <div class="pres-stat-lbl">참여 응답자</div>
                            <div class="pres-stat-val">👥 ${p.response_count || 0}명</div>
                        </div>
                        <div class="pres-stat-card">
                            <div class="pres-stat-lbl">긍정 응답률</div>
                            <div class="pres-stat-val">👍 ${Number(p.positive_rate || 100).toFixed(1)}%</div>
                        </div>
                    </div>

                    ${p.qualitative_feedback ? `
                        <div style="margin-bottom: 0.75rem;">
                            <span style="font-size: 0.8rem; font-weight: 700; color: #fbbf24; display: block; margin-bottom: 0.35rem;">💬 청중 정성 피드백 & 코멘트</span>
                            <div class="pres-survey-feedback">${escapeHtml(p.qualitative_feedback)}</div>
                        </div>
                    ` : ''}

                    ${p.admin_notes ? `
                        <div>
                            <span style="font-size: 0.8rem; font-weight: 700; color: #38bdf8; display: block; margin-bottom: 0.35rem;">📝 운영진/관리자 종합 평가</span>
                            <div class="pres-survey-feedback" style="background: rgba(14, 165, 233, 0.08); border-color: rgba(56, 189, 248, 0.3);">${escapeHtml(p.admin_notes)}</div>
                        </div>
                    ` : ''}
                ` : `
                    <div style="text-align: center; padding: 1.5rem; color: var(--pres-muted); font-size: 0.88rem;">
                        아직 등록된 설문 조사 결과가 없습니다.
                        ${STATE.isAdmin ? '상단의 [설문 결과 입력 / 수정] 버튼을 눌러 피드백을 등록하세요.' : '관리자가 세션 종료 후 설문 결과를 취합하여 등록할 예정입니다.'}
                    </div>
                `}
            </section>
        </div>
    </article>
    `;
}

// 모달 제어 함수들
window.openPresModal = function(defaultDate = '') {
    els.formPresId.value = '';
    els.modalTitle.textContent = '혁신 노하우 발표 등록';
    els.presForm.reset();
    currentEditingAttachments = [];
    renderExistingAttachments();

    if (defaultDate) {
        els.formDate.value = defaultDate;
    } else {
        // 내일 날짜 기본 세팅
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        els.formDate.value = tomorrow.toISOString().split('T')[0];
    }

    els.presModal.classList.add('active');
};

function closePresModal() {
    els.presModal.classList.remove('active');
}

window.openAdminModal = function() {
    els.adminPwInput.value = '';
    els.adminErrorMsg.style.display = 'none';
    els.adminModal.classList.add('active');
    setTimeout(() => els.adminPwInput.focus(), 100);
};

function closeAdminModal() {
    els.adminModal.classList.remove('active');
}

window.openSurveyModal = function(presId) {
    const item = STATE.presentations.find(p => p.id === presId);
    if (!item) return;

    els.surveyPresId.value = item.id;
    els.surveyModalTitle.textContent = `📊 [${item.presenter_name}] ${item.title} - 설문 결과 관리`;

    els.surveyRating.value = item.rating_score !== null && item.rating_score !== undefined ? item.rating_score : '5.0';
    els.surveyApplicability.value = item.applicability_score !== null && item.applicability_score !== undefined ? item.applicability_score : '5.0';
    els.surveyResponses.value = item.response_count !== null && item.response_count !== undefined ? item.response_count : '20';
    els.surveyPositiveRate.value = item.positive_rate !== null && item.positive_rate !== undefined ? item.positive_rate : '95.0';
    els.surveyFeedback.value = item.qualitative_feedback || '';
    els.surveyAdminNotes.value = item.admin_notes || '';

    els.surveyModal.classList.add('active');
};

function closeSurveyModal() {
    els.surveyModal.classList.remove('active');
}

window.editPresentation = function(id) {
    const item = STATE.presentations.find(p => p.id === id);
    if (!item) return;

    els.formPresId.value = item.id;
    els.modalTitle.textContent = '발표 내용 수정';
    els.formDate.value = item.event_date;
    els.formPresenter.value = item.presenter_name;
    els.formDept.value = item.department || '';
    els.formPresTitle.value = item.title;
    els.formProblem.value = item.problem_def;
    els.formSolution.value = item.solution_knowhow;
    els.formImpact.value = item.improvement_effect;
    els.formAssets.value = item.shared_assets || '';

    currentEditingAttachments = Array.isArray(item.problem_attachments) ? [...item.problem_attachments] : [];
    renderExistingAttachments();

    els.presModal.classList.add('active');
};

function renderExistingAttachments() {
    if (currentEditingAttachments.length === 0) {
        els.existingAttachmentsPreview.innerHTML = '';
        return;
    }
    els.existingAttachmentsPreview.innerHTML = currentEditingAttachments.map((url, idx) => `
        <div style="position: relative; display: inline-block;">
            <img src="${escapeHtml(url)}" style="width: 70px; height: 55px; border-radius: 6px; object-fit: cover;" />
            <button type="button" onclick="removeAttachment(${idx})" style="position: absolute; top: -5px; right: -5px; background: #ef4444; color: white; border: none; border-radius: 50%; width: 20px; height: 20px; font-size: 11px; cursor: pointer; display: flex; align-items: center; justify-content: center;">&times;</button>
        </div>
    `).join('');
}

window.removeAttachment = function(idx) {
    currentEditingAttachments.splice(idx, 1);
    renderExistingAttachments();
};

window.deletePresentation = async function(id) {
    if (!confirm('정말로 이 발표 내역을 삭제하시겠습니까?')) return;
    try {
        const res = await fetch(`/api/presentations/${id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error('삭제 실패');
        await fetchPresentations();
    } catch (err) {
        alert('발표 삭제 중 오류가 발생했습니다.');
    }
};

// 발표 등록 / 수정 제출 처리
async function handlePresFormSubmit() {
    const id = els.formPresId.value;
    const isEdit = Boolean(id);

    const formData = new FormData();
    formData.append('event_date', els.formDate.value);
    formData.append('presenter_name', els.formPresenter.value);
    formData.append('department', els.formDept.value);
    formData.append('title', els.formPresTitle.value);
    formData.append('problem_def', els.formProblem.value);
    formData.append('solution_knowhow', els.formSolution.value);
    formData.append('improvement_effect', els.formImpact.value);
    formData.append('shared_assets', els.formAssets.value);
    formData.append('existing_attachments', JSON.stringify(currentEditingAttachments));

    const files = els.formFiles.files;
    for (let i = 0; i < files.length; i++) {
        formData.append('attachments', files[i]);
    }

    try {
        const url = isEdit ? `/api/presentations/${id}` : '/api/presentations';
        const method = isEdit ? 'PUT' : 'POST';

        const res = await fetch(url, {
            method,
            body: formData
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || '저장에 실패했습니다.');
        }

        closePresModal();
        await fetchPresentations();
    } catch (err) {
        alert(`저장 중 오류: ${err.message}`);
    }
}

// 관리자 설문 저장 제출 처리
async function handleSurveyFormSubmit() {
    const id = els.surveyPresId.value;
    const payload = {
        admin_password: STATE.adminPassword || 'innovation2027',
        rating_score: els.surveyRating.value,
        applicability_score: els.surveyApplicability.value,
        response_count: els.surveyResponses.value,
        positive_rate: els.surveyPositiveRate.value,
        qualitative_feedback: els.surveyFeedback.value,
        admin_notes: els.surveyAdminNotes.value
    };

    try {
        const res = await fetch(`/api/presentations/${id}/survey`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-password': STATE.adminPassword || 'innovation2027'
            },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || '설문 저장 실패');
        }

        closeSurveyModal();
        await fetchPresentations();
    } catch (err) {
        alert(`설문 저장 중 오류: ${err.message}`);
    }
}

// 클립보드 복사 함수
window.copyToClipboard = function(text) {
    navigator.clipboard.writeText(text).then(() => {
        alert('클립보드에 복사되었습니다!');
    }).catch(() => {
        prompt('아래 내용을 복사하세요:', text);
    });
};

window.copyPresentationMarkdown = function(id) {
    const p = STATE.presentations.find(item => item.id === id);
    if (!p) return;

    const md = `
# [혁신 발표] ${p.title}
- **일시**: ${p.event_date}
- **발표자**: ${p.presenter_name} (${p.department || '팀'})

---

### 1. 🚨 문제 정의
${p.problem_def}

---

### 2. 💡 해결 노하우
${p.solution_knowhow}

---

### 3. 📈 개선 효과
${p.improvement_effect}

---

### 4. 🔗 공유 자산
${p.shared_assets || '(공유 링크 없음)'}

${p.survey_id ? `
---
### 📊 설문 조사 결과
- 종합 만족도: ⭐ ${p.rating_score} / 5.0
- 업무 적용성: 🎯 ${p.applicability_score} / 5.0
- 응답자 수: 👥 ${p.response_count}명 (긍정 응답률: ${p.positive_rate}%)
- 청중 피드백:
${p.qualitative_feedback || '(없음)'}
` : ''}
`.trim();

    copyToClipboard(md);
};

// 라이트박스 열기
window.openLightbox = function(url) {
    els.lightboxImg.src = url;
    els.imageLightbox.classList.add('active');
};

// 실시간 SSE 수신
function setupSSE() {
    try {
        const source = new EventSource('/api/events');
        source.addEventListener('presentations_updated', () => {
            fetchPresentations();
        });
    } catch (e) {
        console.warn('SSE not supported or failed to connect:', e);
    }
}

// 유틸리티 함수
function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function escapeJsString(str) {
    if (!str) return '';
    return String(str)
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '');
}
