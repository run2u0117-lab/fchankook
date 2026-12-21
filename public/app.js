const state = {
  schedules: [],
  venues: [],
  activeTab: 'schedules',
  scheduleFilter: 'all',
  selectedVenueId: null,
  selectedPhotoId: null,
  connectedClients: 1,
  profile: loadSessionProfile(),
  members: [],
  memberSearch: '',
  formation: {
    preset: '4-4-2',
    title: '11:11 경기 포메이션',
    slots: {},
    guests: [],
    positions: {},
    updated_by: '',
    updated_at: null
  },
  activeFormationSlotIndex: null,
  formationPlayerSearch: '',
  rankingSearch: '',
  orders: [],
  orderView: 'all',
  sseConnected: false,
  commentDrafts: {},
  cardViewMode: {},
  checkedDrafts: {},
  verifyTargetScheduleId: null,
  calendar: {
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    defaultStart: '18:00',
    defaultEnd: '20:00'
  },
  dashboardCalendar: {
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    selectedDate: null
  }
};

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// ===== 초기화 =====
document.addEventListener('DOMContentLoaded', async () => {
  bindStaticEvents();
  if (state.profile.employee_id && state.profile.name) {
    await enterPortalAfterLogin(state.profile);
  } else {
    showLoginScreen();
  }
});

function loadSessionProfile() {
  try {
    const raw = sessionStorage.getItem('fchankook_session');
    return raw ? JSON.parse(raw) : { employee_id: '', name: '', department: '' };
  } catch {
    return { employee_id: '', name: '', department: '' };
  }
}

function saveSessionProfile(member) {
  state.profile = {
    employee_id: String(member.employee_id || '').trim(),
    name: String(member.name || '').trim(),
    department: String(member.department || '').trim()
  };
  sessionStorage.setItem('fchankook_session', JSON.stringify(state.profile));
  renderProfileChip();
}

const SAVED_LOGIN_KEY = 'fchankook_saved_login';

function loadSavedLoginInfo() {
  try {
    const raw = localStorage.getItem(SAVED_LOGIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.employee_id || parsed.name)) {
      return {
        employee_id: String(parsed.employee_id || '').trim(),
        name: String(parsed.name || '').trim()
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveLoginInfoToDevice(empId, name, shouldRemember) {
  try {
    if (shouldRemember) {
      localStorage.setItem(
        SAVED_LOGIN_KEY,
        JSON.stringify({
          employee_id: String(empId || '').trim(),
          name: String(name || '').trim()
        })
      );
    } else {
      localStorage.removeItem(SAVED_LOGIN_KEY);
    }
  } catch {
    // 브라우저 저장소 제한 시 무시
  }
}

function applySavedLoginToForm() {
  const empInput = document.getElementById('loginEmpId');
  const nameInput = document.getElementById('loginName');
  const rememberChk = document.getElementById('loginRememberMe');
  const saved = loadSavedLoginInfo();
  if (saved) {
    if (empInput) empInput.value = saved.employee_id;
    if (nameInput) nameInput.value = saved.name;
    if (rememberChk) rememberChk.checked = true;
  }
}

function showLoginScreen() {
  document.getElementById('loginScreen').classList.remove('hidden');
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('loginErrorBox').classList.add('hidden');
  applySavedLoginToForm();
}

async function enterPortalAfterLogin(member) {
  saveSessionProfile(member);
  document.getElementById('loginScreen').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  await fetchFullState();
  if (!state.sseConnected) {
    connectSSE();
    state.sseConnected = true;
  }
}

function renderProfileChip() {
  const avatar = document.getElementById('profileAvatar');
  const nameEl = document.getElementById('profileNameLabel');
  const deptEl = document.getElementById('profileDeptLabel');

  if (state.profile.name) {
    avatar.textContent = state.profile.name.slice(0, 1);
    nameEl.textContent = `${state.profile.name} (${state.profile.employee_id})`;
    syncApplicantInputs();
    deptEl.textContent = state.profile.department || 'FC 한국 회원';
  } else {
    avatar.textContent = '?';
    nameEl.textContent = '-';
    deptEl.textContent = '-';
  }
}

// ===== 이벤트 바인딩 =====
function bindStaticEvents() {
  document.getElementById('loginForm').addEventListener('submit', handleLoginSubmit);
  document.getElementById('logoutBtn').addEventListener('click', handleLogout);
  document.getElementById('verifyEmpForm').addEventListener('submit', handleVerifyEmpSubmit);

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('brandHome').addEventListener('click', () => switchTab('schedules'));

  const rankingSearchEl = document.getElementById('rankingSearchInput');
  if (rankingSearchEl) {
    rankingSearchEl.addEventListener('input', (e) => {
      state.rankingSearch = e.target.value.trim().toLowerCase();
      renderRankingSection();
    });
  }

  document.getElementById('scheduleFilters').addEventListener('click', (e) => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    state.scheduleFilter = pill.dataset.filter;
    document.querySelectorAll('#scheduleFilters .pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    renderSchedulesSection();
  });

  document.getElementById('openNewScheduleBtn').addEventListener('click', () => openScheduleModal(null));
  document.getElementById('openNewVenueBtn').addEventListener('click', () => openVenueModal(null));
  document.getElementById('openNewMemberBtn')?.addEventListener('click', () => openMemberModal(null));
  document.getElementById('memberForm')?.addEventListener('submit', handleMemberSubmit);
  document.getElementById('memberSearchInput')?.addEventListener('input', (e) => {
    state.memberSearch = e.target.value || '';
    renderMembersSection();
  });

  bindFormationEvents();
  document.getElementById('toggleCalendarPickerBtn').addEventListener('click', toggleCalendarPicker);
  document.getElementById('addOptionRowBtn').addEventListener('click', () => appendOptionRow());

  document.getElementById('scheduleForm').addEventListener('submit', handleScheduleSubmit);
  document.getElementById('venueForm').addEventListener('submit', handleVenueSubmit);

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  bindOrdersEvents();
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.nav-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tab}`);
  });
  if (tab === 'venues') {
    renderVenuesSection();
  } else if (tab === 'orders') {
    renderOrdersSection();
  } else if (tab === 'ranking') {
    renderRankingSection();
  } else if (tab === 'members') {
    renderMembersSection();
  } else if (tab === 'formation') {
    renderFormationSection();
  } else {
    renderSchedulesSection();
  }
}

// ===== API & SSE 실시간 통신 =====
async function fetchFullState() {
  try {
    const res = await fetch('/api/state');
    if (!res.ok) throw new Error('상태 조회 실패');
    const data = await res.json();
    state.schedules = data.schedules || [];
    state.venues = data.venues || [];
    state.members = data.members || [];
      state.orders = data.orders || [];
    if (data.formation) {
      state.formation = {
        preset: data.formation.preset || '4-4-2',
        title: data.formation.title || '11:11 경기 포메이션',
        slots: data.formation.slots || {},
        guests: Array.isArray(data.formation.guests) ? data.formation.guests : [],
        positions: data.formation.positions && typeof data.formation.positions === 'object' ? data.formation.positions : {},
        updated_by: data.formation.updated_by || '',
        updated_at: data.formation.updated_at || null
      };
    }
    state.connectedClients = data.connectedClients || 1;
    ensureSelectedVenue();
    renderAll();
  } catch (err) {
    showToast('서버 데이터를 불러오지 못했습니다.', true);
  }
}

function connectSSE() {
  const badge = document.getElementById('liveBadge');
  const statusText = document.getElementById('liveStatusText');
  const countText = document.getElementById('liveClientCount');

  const source = new EventSource('/api/events');

  const updatePresence = (count) => {
    if (typeof count === 'number') {
      state.connectedClients = Math.max(1, count);
      countText.textContent = `${state.connectedClients}명 접속`;
    }
  };

  source.onopen = () => {
    badge.classList.remove('offline');
    statusText.textContent = 'LIVE 연결 중';
  };

  source.addEventListener('presence', (e) => {
    const payload = JSON.parse(e.data);
    updatePresence(payload.connectedClients);
  });

  source.addEventListener('vote_updated', async (e) => {
    const payload = JSON.parse(e.data);
    updatePresence(payload.connectedClients);
    pulseLiveBadge();
    await refreshSchedulesOnly();
    if (payload.memberName && payload.memberName !== state.profile.name) {
      const label = statusToKorean(payload.status);
      showToast(`${payload.memberName}님이 "${label}"으로 투표했습니다.`);
    }
  });

    source.addEventListener('orders_updated', async (e) => {
    const payload = JSON.parse(e.data);
    updatePresence(payload.connectedClients);
    pulseLiveBadge();
    try {
      const res = await fetch('/api/orders');
      if (res.ok) {
        state.orders = await res.json();
        renderOrdersSection();
      }
    } catch {}
  });

  source.addEventListener('schedules_updated', async (e) => {
    const payload = JSON.parse(e.data);
    updatePresence(payload.connectedClients);
    pulseLiveBadge();
    await refreshSchedulesOnly();
  });

  source.addEventListener('venues_updated', async (e) => {
    const payload = JSON.parse(e.data);
    updatePresence(payload.connectedClients);
    pulseLiveBadge();
    await fetchFullState();
  });

  source.addEventListener('members_updated', async (e) => {
    const payload = JSON.parse(e.data);
    updatePresence(payload.connectedClients);
    pulseLiveBadge();
    try {
      const res = await fetch('/api/members');
      if (res.ok) {
        state.members = await res.json();
        renderMembersSection();
        renderFormationSection();
      }
    } catch {}
  });

  source.addEventListener('formation_updated', async (e) => {
    const payload = JSON.parse(e.data);
    updatePresence(payload.connectedClients);
    pulseLiveBadge();
    try {
      const res = await fetch('/api/formation');
      if (res.ok) {
        const f = await res.json();
        state.formation = {
          preset: f.preset || '4-4-2',
          title: f.title || '11:11 경기 포메이션',
          slots: f.slots || {},
          guests: Array.isArray(f.guests) ? f.guests : [],
          positions: f.positions && typeof f.positions === 'object' ? f.positions : {},
          updated_by: f.updated_by || '',
          updated_at: f.updated_at || null
        };
        renderFormationSection();
      }
    } catch {}
  });

  source.onerror = () => {
    badge.classList.add('offline');
    statusText.textContent = '재연결 중...';
  };
}

function pulseLiveBadge() {
  const badge = document.getElementById('liveBadge');
  badge.classList.add('pulse');
  setTimeout(() => badge.classList.remove('pulse'), 700);
}

async function refreshSchedulesOnly() {
  const res = await fetch('/api/schedules');
  if (res.ok) {
    state.schedules = await res.json();
    renderSchedulesSection();
    if (state.activeTab === 'venues') renderVenuesSection();
  }
}

function ensureSelectedVenue() {
  if (state.venues.length === 0) {
    state.selectedVenueId = null;
    return;
  }
  const exists = state.venues.some((v) => v.id === state.selectedVenueId);
  if (!exists) {
    state.selectedVenueId = state.venues[0].id;
    state.selectedPhotoId = null;
  }
}

function renderAll() {
  renderSchedulesSection();
  renderVenuesSection();
  renderRankingSection();
  renderMembersSection();
  renderFormationSection();
  populateAvailableJerseySelect();
}

// ===== 11:11 포메이션 전술판 =====
const FORMATION_PRESETS = {
  '4-4-2': [
    { pos: 'GK', label: 'GK', x: 50, y: 90, isGk: true },
    { pos: 'LB', label: 'LB', x: 16, y: 72 },
    { pos: 'LCB', label: 'CB', x: 38, y: 75 },
    { pos: 'RCB', label: 'CB', x: 62, y: 75 },
    { pos: 'RB', label: 'RB', x: 84, y: 72 },
    { pos: 'LM', label: 'LM', x: 16, y: 46 },
    { pos: 'LCM', label: 'CM', x: 38, y: 49 },
    { pos: 'RCM', label: 'CM', x: 62, y: 49 },
    { pos: 'RM', label: 'RM', x: 84, y: 46 },
    { pos: 'LST', label: 'ST', x: 38, y: 20 },
    { pos: 'RST', label: 'ST', x: 62, y: 20 }
  ],
  '4-3-3': [
    { pos: 'GK', label: 'GK', x: 50, y: 90, isGk: true },
    { pos: 'LB', label: 'LB', x: 16, y: 73 },
    { pos: 'LCB', label: 'CB', x: 38, y: 76 },
    { pos: 'RCB', label: 'CB', x: 62, y: 76 },
    { pos: 'RB', label: 'RB', x: 84, y: 73 },
    { pos: 'CDM', label: 'CDM', x: 50, y: 56 },
    { pos: 'LCM', label: 'CM', x: 28, y: 45 },
    { pos: 'RCM', label: 'CM', x: 72, y: 45 },
    { pos: 'LW', label: 'LW', x: 18, y: 23 },
    { pos: 'ST', label: 'ST', x: 50, y: 17 },
    { pos: 'RW', label: 'RW', x: 82, y: 23 }
  ],
  '4-2-3-1': [
    { pos: 'GK', label: 'GK', x: 50, y: 90, isGk: true },
    { pos: 'LB', label: 'LB', x: 16, y: 74 },
    { pos: 'LCB', label: 'CB', x: 38, y: 77 },
    { pos: 'RCB', label: 'CB', x: 62, y: 77 },
    { pos: 'RB', label: 'RB', x: 84, y: 74 },
    { pos: 'LDM', label: 'CDM', x: 37, y: 57 },
    { pos: 'RDM', label: 'CDM', x: 63, y: 57 },
    { pos: 'LAM', label: 'LM', x: 18, y: 36 },
    { pos: 'CAM', label: 'CAM', x: 50, y: 36 },
    { pos: 'RAM', label: 'RM', x: 82, y: 36 },
    { pos: 'ST', label: 'ST', x: 50, y: 16 }
  ],
  '3-5-2': [
    { pos: 'GK', label: 'GK', x: 50, y: 90, isGk: true },
    { pos: 'LCB', label: 'CB', x: 25, y: 75 },
    { pos: 'CB', label: 'CB', x: 50, y: 77 },
    { pos: 'RCB', label: 'CB', x: 75, y: 75 },
    { pos: 'LWB', label: 'LWB', x: 14, y: 50 },
    { pos: 'LCM', label: 'CM', x: 34, y: 47 },
    { pos: 'CDM', label: 'CDM', x: 50, y: 57 },
    { pos: 'RCM', label: 'CM', x: 66, y: 47 },
    { pos: 'RWB', label: 'RWB', x: 86, y: 50 },
    { pos: 'LST', label: 'ST', x: 37, y: 20 },
    { pos: 'RST', label: 'ST', x: 63, y: 20 }
  ],
  '3-5-1-1': [
    { pos: 'GK', label: 'GK', x: 50, y: 90, isGk: true },
    { pos: 'LCB', label: 'CB', x: 25, y: 76 },
    { pos: 'CB', label: 'CB', x: 50, y: 78 },
    { pos: 'RCB', label: 'CB', x: 75, y: 76 },
    { pos: 'LWB', label: 'LWB', x: 14, y: 52 },
    { pos: 'LCM', label: 'CM', x: 34, y: 50 },
    { pos: 'CDM', label: 'CDM', x: 50, y: 59 },
    { pos: 'RCM', label: 'CM', x: 66, y: 50 },
    { pos: 'RWB', label: 'RWB', x: 86, y: 52 },
    { pos: 'CF', label: 'CF', x: 50, y: 31 },
    { pos: 'ST', label: 'ST', x: 50, y: 15 }
  ],
  '3-4-3': [
    { pos: 'GK', label: 'GK', x: 50, y: 90, isGk: true },
    { pos: 'LCB', label: 'CB', x: 25, y: 75 },
    { pos: 'CB', label: 'CB', x: 50, y: 77 },
    { pos: 'RCB', label: 'CB', x: 75, y: 75 },
    { pos: 'LM', label: 'LM', x: 16, y: 48 },
    { pos: 'LCM', label: 'CM', x: 39, y: 51 },
    { pos: 'RCM', label: 'CM', x: 61, y: 51 },
    { pos: 'RM', label: 'RM', x: 84, y: 48 },
    { pos: 'LW', label: 'LW', x: 20, y: 23 },
    { pos: 'ST', label: 'ST', x: 50, y: 17 },
    { pos: 'RW', label: 'RW', x: 80, y: 23 }
  ],
  '4-1-4-1': [
    { pos: 'GK', label: 'GK', x: 50, y: 90, isGk: true },
    { pos: 'LB', label: 'LB', x: 16, y: 74 },
    { pos: 'LCB', label: 'CB', x: 38, y: 77 },
    { pos: 'RCB', label: 'CB', x: 62, y: 77 },
    { pos: 'RB', label: 'RB', x: 84, y: 74 },
    { pos: 'CDM', label: 'CDM', x: 50, y: 59 },
    { pos: 'LM', label: 'LM', x: 15, y: 39 },
    { pos: 'LCM', label: 'CM', x: 38, y: 41 },
    { pos: 'RCM', label: 'CM', x: 62, y: 41 },
    { pos: 'RM', label: 'RM', x: 85, y: 39 },
    { pos: 'ST', label: 'ST', x: 50, y: 17 }
  ],
  '5-3-2': [
    { pos: 'GK', label: 'GK', x: 50, y: 90, isGk: true },
    { pos: 'LWB', label: 'LWB', x: 13, y: 67 },
    { pos: 'LCB', label: 'CB', x: 31, y: 75 },
    { pos: 'CB', label: 'CB', x: 50, y: 77 },
    { pos: 'RCB', label: 'CB', x: 69, y: 75 },
    { pos: 'RWB', label: 'RWB', x: 87, y: 67 },
    { pos: 'LCM', label: 'CM', x: 28, y: 47 },
    { pos: 'CM', label: 'CM', x: 50, y: 50 },
    { pos: 'RCM', label: 'CM', x: 72, y: 47 },
    { pos: 'LST', label: 'ST', x: 37, y: 20 },
    { pos: 'RST', label: 'ST', x: 63, y: 20 }
  ]
};

function bindFormationEvents() {
  const select = document.getElementById('formationPresetSelect');
  if (select) {
    select.addEventListener('change', () => {
      state.formation.preset = select.value;
      state.formation.positions = {};
      renderFormationSection();
    });
  }

  document.getElementById('formationPresetPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-formation-preset]');
    if (!btn) return;
    state.formation.preset = btn.dataset.formationPreset;
    state.formation.positions = {};
    renderFormationSection();
  });

  document.getElementById('saveFormationBtn')?.addEventListener('click', saveFormationToServer);

  document.getElementById('resetFormationBtn')?.addEventListener('click', () => {
    if (!confirm('현재 배치된 11명 선발 배정과 미세조정 위치를 모두 초기화할까요?')) return;
    state.formation.slots = {};
    state.formation.positions = {};
    renderFormationSection();
    showToast('포메이션 배정 및 위치가 초기화되었습니다. 저장 버튼을 눌러 반영하세요.');
  });

  document.getElementById('copyFormationTextBtn')?.addEventListener('click', copyFormationLineupText);

  document.getElementById('formationGuestForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('formationGuestNameInput');
    const raw = (input?.value || '').trim();
    const nextIdx = (state.formation.guests || []).length + 1;
    const guestName = raw || `용병${nextIdx}`;
    addFormationGuest(guestName);
    if (input) input.value = '';
  });

  document.getElementById('formationPlayerSearch')?.addEventListener('input', (e) => {
    state.formationPlayerSearch = e.target.value || '';
    renderFormationPickerList();
  });

  document.getElementById('formationQuickAddGuestBtn')?.addEventListener('click', () => {
    const nextIdx = (state.formation.guests || []).length + 1;
    const guestName = prompt('추가할 회원 외 인원(용병) 이름을 입력하세요:', `용병${nextIdx}`);
    if (!guestName || !guestName.trim()) return;
    const created = addFormationGuest(guestName.trim());
    if (created && state.activeFormationSlotIndex !== null) {
      assignPlayerToSlot(state.activeFormationSlotIndex, created);
      closeModal('formationPlayerModal');
    }
  });

  document.getElementById('formationClearSlotBtn')?.addEventListener('click', () => {
    if (state.activeFormationSlotIndex !== null) {
      delete state.formation.slots[String(state.activeFormationSlotIndex)];
      renderFormationSection();
      closeModal('formationPlayerModal');
    }
  });
}

function addFormationGuest(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  if (!Array.isArray(state.formation.guests)) state.formation.guests = [];
  const exists = state.formation.guests.find((g) => g.name === clean);
  if (exists) {
    showToast(`'${clean}'은(는) 이미 용병 목록에 있습니다.`);
    return exists;
  }
  const guest = {
    id: `guest-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: clean,
    isGuest: true,
    jersey_number: null
  };
  state.formation.guests.push(guest);
  renderFormationSection();
  renderFormationPickerList();
  showToast(`'${clean}'이(가) 추가되었습니다.`);
  return guest;
}

function removeFormationGuest(guestId) {
  state.formation.guests = (state.formation.guests || []).filter((g) => g.id !== guestId);
  for (const [k, v] of Object.entries(state.formation.slots || {})) {
    if (v && v.id === guestId) {
      delete state.formation.slots[k];
    }
  }
  renderFormationSection();
}

function assignPlayerToSlot(slotIdx, playerObj) {
  const slots = state.formation.slots || {};
  // 이미 다른 포지션에 배정되어 있으면 기존 포지션에서 이동
  for (const [k, v] of Object.entries(slots)) {
    if (v && v.id === playerObj.id && Number(k) !== Number(slotIdx)) {
      delete slots[k];
    }
  }
  slots[String(slotIdx)] = {
    id: playerObj.id,
    name: playerObj.name,
    jersey_number: playerObj.jersey_number ?? null,
    isGuest: Boolean(playerObj.isGuest)
  };
  state.formation.slots = slots;
  renderFormationSection();
}

function renderFormationSection() {
  const nodesLayer = document.getElementById('formationNodesLayer');
  if (!nodesLayer) return;

  const presetKey = FORMATION_PRESETS[state.formation.preset] ? state.formation.preset : '4-4-2';
  state.formation.preset = presetKey;
  const positions = FORMATION_PRESETS[presetKey];
  const slots = state.formation.slots || {};
  const customPositions = state.formation.positions || {};

  const select = document.getElementById('formationPresetSelect');
  if (select) select.value = presetKey;

  document.querySelectorAll('#formationPresetPills [data-formation-preset]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.formationPreset === presetKey);
  });

  const activeBadge = document.getElementById('formationActiveBadge');
  if (activeBadge) activeBadge.textContent = presetKey;

  let assignedCount = 0;
  nodesLayer.innerHTML = positions
    .map((p, idx) => {
      const assigned = slots[String(idx)];
      if (assigned) assignedCount += 1;
      const customPos = customPositions[String(idx)];
      const posX = customPos && typeof customPos.x === 'number' ? customPos.x : p.x;
      const posY = customPos && typeof customPos.y === 'number' ? customPos.y : p.y;
      const circleText = assigned
        ? (assigned.jersey_number !== null && assigned.jersey_number !== undefined && assigned.jersey_number !== ''
            ? String(assigned.jersey_number)
            : (assigned.isGuest ? '용' : assigned.name.slice(0, 1)))
        : '+';
      const classes = [
        'pitch-player-node',
        p.isGk ? 'is-gk' : '',
        assigned ? 'is-assigned' : '',
        assigned && assigned.isGuest ? 'is-guest' : ''
      ].filter(Boolean).join(' ');

      return `
        <button type="button" class="${classes}" style="left:${posX}%; top:${posY}%;" data-slot-idx="${idx}" title="${p.pos} 클릭: 선수 선택 / 드래그: 위치 이동">
          <span class="pitch-node-circle">${escapeHtml(circleText)}</span>
          <span class="pitch-node-pos">${escapeHtml(p.pos)}</span>
          <span class="pitch-node-name">${assigned ? escapeHtml(assigned.name) : '미배정'}</span>
        </button>
      `;
    })
    .join('');

  const pitchBoard = document.getElementById('formationPitchBoard');
  nodesLayer.querySelectorAll('[data-slot-idx]').forEach((btn) => {
    const slotIdx = Number(btn.dataset.slotIdx);
    let dragging = false;
    let hasMoved = false;
    let startX = 0;
    let startY = 0;
    let lastX = null;
    let lastY = null;

    const onPointerMove = (e) => {
      if (!dragging || !pitchBoard) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!hasMoved && Math.hypot(dx, dy) > 6) {
        hasMoved = true;
        btn.classList.add('is-dragging');
      }
      if (!hasMoved) return;
      if (e.cancelable) e.preventDefault();
      const rect = pitchBoard.getBoundingClientRect();
      const pctX = Math.max(6, Math.min(94, ((e.clientX - rect.left) / rect.width) * 100));
      const pctY = Math.max(6, Math.min(94, ((e.clientY - rect.top) / rect.height) * 100));
      lastX = Math.round(pctX * 10) / 10;
      lastY = Math.round(pctY * 10) / 10;
      btn.style.left = `${lastX}%`;
      btn.style.top = `${lastY}%`;
    };

    const onPointerUp = () => {
      if (!dragging) return;
      dragging = false;
      btn.classList.remove('is-dragging');
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);

      if (hasMoved && lastX !== null && lastY !== null) {
        if (!state.formation.positions || typeof state.formation.positions !== 'object') {
          state.formation.positions = {};
        }
        state.formation.positions[String(slotIdx)] = { x: lastX, y: lastY };
      } else {
        openFormationPlayerModal(slotIdx);
      }
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      hasMoved = false;
      startX = e.clientX;
      startY = e.clientY;
      lastX = null;
      lastY = null;
      window.addEventListener('pointermove', onPointerMove, { passive: false });
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    });

    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openFormationPlayerModal(slotIdx);
      }
    });
  });

  const countEl = document.getElementById('formationAssignedCount');
  if (countEl) countEl.textContent = `배정: ${assignedCount} / 11명`;

  const lineupBadge = document.getElementById('formationLineupBadge');
  if (lineupBadge) lineupBadge.textContent = `${assignedCount} / 11`;

  const savedMeta = document.getElementById('formationSavedMeta');
  if (savedMeta) {
    savedMeta.textContent = state.formation.updated_by
      ? `최근 저장: ${state.formation.updated_by} · 클릭: 선수 배정 / 드래그: 위치 이동`
      : '원 클릭: 선수 배정 · 드래그: 위치 미세조정';
  }

  // 용병 목록 렌더링
  const guestListEl = document.getElementById('formationGuestList');
  if (guestListEl) {
    const guests = state.formation.guests || [];
    guestListEl.innerHTML = guests.length === 0
      ? '<span class="voter-dept">등록된 회원 외 인원(용병)이 없습니다.</span>'
      : guests.map((g) => `
          <span class="guest-chip">
            <span>⚽ ${escapeHtml(g.name)}</span>
            <button type="button" class="guest-chip-del" data-del-guest="${escapeHtml(g.id)}" title="용병 삭제">✕</button>
          </span>
        `).join('');

    guestListEl.querySelectorAll('[data-del-guest]').forEach((btn) => {
      btn.addEventListener('click', () => removeFormationGuest(btn.dataset.delGuest));
    });
  }

  // 우측 포지션별 선발 명단 렌더링
  const lineupEl = document.getElementById('formationLineupList');
  if (lineupEl) {
    lineupEl.innerHTML = positions.map((p, idx) => {
      const assigned = slots[String(idx)];
      return `
        <div class="formation-lineup-row" data-lineup-slot="${idx}">
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="formation-lineup-pos ${p.isGk ? 'is-gk' : ''}">${escapeHtml(p.pos)}</span>
            ${assigned
              ? `<strong>${escapeHtml(assigned.name)}</strong>${assigned.jersey_number !== null && assigned.jersey_number !== undefined ? `<small class="voter-dept">#${assigned.jersey_number}</small>` : ''}${assigned.isGuest ? '<span class="badge badge-type" style="font-size:0.68rem;padding:1px 6px;">용병</span>' : ''}`
              : '<span class="voter-dept">클릭하여 배정</span>'}
          </div>
          <span class="voter-dept" style="font-size:0.76rem;">${assigned ? '변경 ›' : '+ 배정'}</span>
        </div>
      `;
    }).join('');

    lineupEl.querySelectorAll('[data-lineup-slot]').forEach((row) => {
      row.addEventListener('click', () => openFormationPlayerModal(Number(row.dataset.lineupSlot)));
    });
  }
}

function openFormationPlayerModal(slotIdx) {
  const positions = FORMATION_PRESETS[state.formation.preset] || FORMATION_PRESETS['4-4-2'];
  const posObj = positions[slotIdx];
  if (!posObj) return;

  state.activeFormationSlotIndex = slotIdx;
  state.formationPlayerSearch = '';
  const searchInput = document.getElementById('formationPlayerSearch');
  if (searchInput) searchInput.value = '';

  const currentAssigned = (state.formation.slots || {})[String(slotIdx)];
  document.getElementById('formationPickerTitle').textContent =
    `${posObj.pos} 포지션 선수 선택${currentAssigned ? ` (현재: ${currentAssigned.name})` : ''}`;

  const clearBtn = document.getElementById('formationClearSlotBtn');
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !currentAssigned);
  }

  renderFormationPickerList();
  document.getElementById('formationPlayerModal').classList.remove('hidden');
}

function renderFormationPickerList() {
  const listEl = document.getElementById('formationPickerList');
  if (!listEl) return;

  const q = (state.formationPlayerSearch || '').trim().toLowerCase();
  const positions = FORMATION_PRESETS[state.formation.preset] || FORMATION_PRESETS['4-4-2'];
  const slots = state.formation.slots || {};

  // 현재 어느 포지션에 배정되어 있는지 맵핑
  const assignedPosById = new Map();
  for (const [idxStr, pl] of Object.entries(slots)) {
    if (pl && pl.id) {
      const p = positions[Number(idxStr)];
      assignedPosById.set(pl.id, p ? p.pos : '배정됨');
    }
  }

  const memberPool = [...(state.members || [])]
    .sort((a, b) => {
      const aNum = a.jersey_number !== null && a.jersey_number !== undefined && a.jersey_number !== '' ? Number(a.jersey_number) : 9999;
      const bNum = b.jersey_number !== null && b.jersey_number !== undefined && b.jersey_number !== '' ? Number(b.jersey_number) : 9999;
      if (aNum !== bNum) return aNum - bNum;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
    })
    .map((m) => ({
      id: `member-${m.employee_id}`,
      name: m.name,
      employee_id: m.employee_id,
      jersey_number: m.jersey_number,
      isGuest: false
    }));

  const guestPool = (state.formation.guests || []).map((g) => ({
    id: g.id,
    name: g.name,
    employee_id: '',
    jersey_number: null,
    isGuest: true
  }));

  const combined = [...guestPool, ...memberPool].filter((p) => {
    if (!q) return true;
    return (
      String(p.name || '').toLowerCase().includes(q) ||
      String(p.jersey_number ?? '').includes(q) ||
      String(p.employee_id || '').toLowerCase().includes(q) ||
      (p.isGuest && '용병'.includes(q))
    );
  });

  if (combined.length === 0) {
    listEl.innerHTML = '<div class="empty-state" style="padding:24px;"><p>일치하는 회원이 없습니다. 상단 [+ 용병 추가]를 이용해 보세요.</p></div>';
    return;
  }

  listEl.innerHTML = combined.map((p) => {
    const curPos = assignedPosById.get(p.id);
    return `
      <button type="button" class="formation-picker-item ${curPos ? 'is-selected' : ''}" data-pick-player="${escapeHtml(p.id)}">
        <div class="formation-picker-left">
          ${p.isGuest
            ? '<span class="size-badge">용병</span>'
            : (p.jersey_number !== null && p.jersey_number !== undefined
                ? `<span class="jersey-badge">${escapeHtml(String(p.jersey_number))}</span>`
                : '<span class="jersey-badge">-</span>')}
          <div>
            <strong>${escapeHtml(p.name)}</strong>
            ${p.employee_id ? `<div class="voter-dept">${escapeHtml(p.employee_id)}</div>` : '<div class="voter-dept">회원 외 추가 인원</div>'}
          </div>
        </div>
        <div>
          ${curPos ? `<span class="badge badge-confirmed">${escapeHtml(curPos)} 배정됨</span>` : '<span class="voter-dept">선택 ›</span>'}
        </div>
      </button>
    `;
  }).join('');

  listEl.querySelectorAll('[data-pick-player]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const picked = combined.find((p) => p.id === btn.dataset.pickPlayer);
      if (picked && state.activeFormationSlotIndex !== null) {
        assignPlayerToSlot(state.activeFormationSlotIndex, picked);
        closeModal('formationPlayerModal');
      }
    });
  });
}

async function saveFormationToServer() {
  const btn = document.getElementById('saveFormationBtn');
  if (btn) btn.disabled = true;
  try {
    const res = await fetch('/api/formation', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preset: state.formation.preset,
        title: state.formation.title || '11:11 경기 포메이션',
        slots: state.formation.slots || {},
        guests: state.formation.guests || [],
        positions: state.formation.positions || {},
        updated_by: state.profile.name || '회원'
      })
    });
    if (!res.ok) throw new Error('저장 실패');
    const saved = await res.json();
    state.formation = saved;
    renderFormationSection();
    showToast(`⚽ [${saved.preset}] 포메이션이 저장되어 모든 회원에게 공유되었습니다!`);
  } catch (_err) {
    showToast('포메이션 저장 중 오류가 발생했습니다.', true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function copyFormationLineupText() {
  const presetKey = state.formation.preset || '4-4-2';
  const positions = FORMATION_PRESETS[presetKey] || FORMATION_PRESETS['4-4-2'];
  const slots = state.formation.slots || {};
  const lines = [`⚽ FC 한국 11:11 라인업 (${presetKey})`];
  positions.forEach((p, idx) => {
    const assigned = slots[String(idx)];
    const nameStr = assigned
      ? `${assigned.name}${assigned.jersey_number !== null && assigned.jersey_number !== undefined ? `(#${assigned.jersey_number})` : assigned.isGuest ? '(용병)' : ''}`
      : '미배정';
    lines.push(`- ${p.pos}: ${nameStr}`);
  });
  const text = lines.join('\n');
  try {
    await navigator.clipboard.writeText(text);
    showToast('라인업 텍스트가 복사되었습니다! 카톡방에 바로 붙여넣으세요.');
  } catch (_err) {
    showToast('복사에 실패했습니다.', true);
  }
}

function populateAvailableJerseySelect() {
  const select = document.getElementById('orderJerseySelect');
  if (!select) return;

  const prevVal = select.value;
  const takenSet = new Set(
    (state.members || [])
      .map((m) => Number(m.jersey_number))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 99)
  );

  const available = [];
  for (let num = 1; num <= 99; num++) {
    if (!takenSet.has(num)) {
      available.push(num);
    }
  }

  const hintEl = document.getElementById('availableJerseyHint');
  if (hintEl) {
    hintEl.textContent = `(${available.length}개 가능)`;
  }

  select.innerHTML = [
    '<option value="">-- 선택 안 함 --</option>',
    ...available.map((num) => `<option value="${num}">${num}번</option>`)
  ].join('');

  if (prevVal && available.includes(Number(prevVal))) {
    select.value = prevVal;
  }
}

// ===== 회원 정보 (등번호 / 성명 / 사번 / 사이즈) =====
function renderMembersSection() {
  const summaryEl = document.getElementById('membersSummaryGrid');
  const tableEl = document.getElementById('membersTableContainer');
  if (!summaryEl || !tableEl) return;

  const allMembers = [...(state.members || [])].sort((a, b) => {
    const aNum = a.jersey_number !== null && a.jersey_number !== undefined && a.jersey_number !== '' ? Number(a.jersey_number) : 99999;
    const bNum = b.jersey_number !== null && b.jersey_number !== undefined && b.jersey_number !== '' ? Number(b.jersey_number) : 99999;
    if (aNum !== bNum) return aNum - bNum;
    return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
  });

  const q = (state.memberSearch || '').trim().toLowerCase();
  const filtered = q
    ? allMembers.filter((m) =>
        String(m.name || '').toLowerCase().includes(q) ||
        String(m.employee_id || '').toLowerCase().includes(q) ||
        String(m.jersey_number ?? '').includes(q) ||
        String(m.uniform_size || '').toLowerCase().includes(q) ||
        String(m.shoe_size || '').toLowerCase().includes(q)
      )
    : allMembers;

  const assignedCount = allMembers.filter((m) => m.jersey_number !== null && m.jersey_number !== undefined && m.jersey_number !== '').length;
  const sizeCounts = {};
  for (const m of allMembers) {
    if (m.uniform_size) {
      sizeCounts[m.uniform_size] = (sizeCounts[m.uniform_size] || 0) + 1;
    }
  }
  const topSizeEntry = Object.entries(sizeCounts).sort((a, b) => b[1] - a[1])[0];
  const myInfo = allMembers.find(
    (m) => state.profile.employee_id && String(m.employee_id) === String(state.profile.employee_id)
  );

  summaryEl.innerHTML = `
    <div class="ranking-summary-item">
      <div class="stat-label">총 등록 회원</div>
      <div class="stat-val">${allMembers.length}<span>명</span></div>
    </div>
    <div class="ranking-summary-item">
      <div class="stat-label">등번호 배정</div>
      <div class="stat-val">${assignedCount}<span>명</span></div>
    </div>
    <div class="ranking-summary-item">
      <div class="stat-label">최다 상의 사이즈</div>
      <div class="stat-val">${topSizeEntry ? `${escapeHtml(topSizeEntry[0])}<span> (${topSizeEntry[1]}명)</span>` : '-'}</div>
    </div>
    <div class="ranking-summary-item">
      <div class="stat-label">내 등번호 / 상의·신발</div>
      <div class="stat-val">${myInfo ? `#${myInfo.jersey_number ?? '-'}<span> / ${escapeHtml(myInfo.uniform_size || '-')} · ${escapeHtml(myInfo.shoe_size || '-')}</span>` : '<span>미등록</span>'}</div>
    </div>
  `;

  if (filtered.length === 0) {
    tableEl.innerHTML = `
      <div class="empty-state">
        <p>${q ? `'${escapeHtml(q)}'에 해당하는 회원이 없습니다.` : '등록된 회원 정보가 없습니다.'}</p>
      </div>
    `;
    return;
  }

  tableEl.innerHTML = `
    <div class="ranking-table-card">
      <table class="ranking-table members-table">
        <thead>
          <tr>
            <th style="width:90px;text-align:center;">등번호</th>
            <th>성명</th>
            <th>사번</th>
            <th style="width:110px;text-align:center;">상의 사이즈</th>
            <th style="width:115px;text-align:center;">신발 사이즈</th>
            <th style="width:120px;text-align:right;">관리</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map((m) => {
            const isMe = state.profile.employee_id && String(m.employee_id) === String(state.profile.employee_id);
            const hasNum = m.jersey_number !== null && m.jersey_number !== undefined && m.jersey_number !== '';
            return `
              <tr class="${isMe ? 'is-current-user' : ''}">
                <td style="text-align:center;">
                  ${hasNum ? `<span class="jersey-badge">${escapeHtml(String(m.jersey_number))}</span>` : '<span class="voter-dept">-</span>'}
                </td>
                <td>
                  <strong>${escapeHtml(m.name)}</strong>
                  ${isMe ? '<span class="badge badge-confirmed" style="margin-left:6px;font-size:0.7rem;padding:1px 7px;">나</span>' : ''}
                </td>
                <td><code class="emp-id-code">${escapeHtml(m.employee_id)}</code></td>
                <td style="text-align:center;">
                  ${m.uniform_size ? `<span class="size-badge">${escapeHtml(m.uniform_size)}</span>` : '<span class="voter-dept">-</span>'}
                </td>
                <td style="text-align:center;">
                  ${m.shoe_size ? `<span class="size-badge">${escapeHtml(m.shoe_size)}</span>` : '<span class="voter-dept">-</span>'}
                </td>
                <td style="text-align:right;white-space:nowrap;">
                  <button type="button" class="btn btn-xs btn-outline" data-edit-member="${escapeHtml(m.employee_id)}">수정</button>
                  <button type="button" class="btn btn-xs btn-ghost" data-del-member="${escapeHtml(m.employee_id)}">삭제</button>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  tableEl.querySelectorAll('[data-edit-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = state.members.find((m) => String(m.employee_id) === btn.dataset.editMember);
      if (target) openMemberModal(target);
    });
  });

  tableEl.querySelectorAll('[data-del-member]').forEach((btn) => {
    btn.addEventListener('click', () => deleteMemberItem(btn.dataset.delMember));
  });
}

function openMemberModal(member) {
  const isEdit = Boolean(member);
  document.getElementById('memberModalTitle').textContent = isEdit ? '회원 정보 수정' : '새 회원 등록';
  document.getElementById('memberSubmitBtn').textContent = isEdit ? '수정 저장' : '회원 추가';
  document.getElementById('memberEditOriginalEmpId').value = isEdit ? member.employee_id : '';
  document.getElementById('mJersey').value = isEdit && member.jersey_number !== null && member.jersey_number !== undefined ? member.jersey_number : '';
  document.getElementById('mName').value = isEdit ? member.name || '' : '';
  const empInput = document.getElementById('mEmpId');
  empInput.value = isEdit ? member.employee_id || '' : '';
  empInput.readOnly = isEdit;
  document.getElementById('mSize').value = isEdit ? member.uniform_size || '' : '';
  const shoeEl = document.getElementById('mShoeSize');
  if (shoeEl) shoeEl.value = isEdit ? member.shoe_size || '' : '';
  document.getElementById('memberModal').classList.remove('hidden');
}

async function handleMemberSubmit(e) {
  e.preventDefault();
  const originalEmpId = document.getElementById('memberEditOriginalEmpId').value.trim();
  const jerseyVal = document.getElementById('mJersey').value.trim();
  const name = document.getElementById('mName').value.trim();
  const employee_id = document.getElementById('mEmpId').value.trim();
  const uniform_size = document.getElementById('mSize').value.trim();
  const shoe_size = document.getElementById('mShoeSize')?.value.trim() || '';

  if (!employee_id || !name) {
    showToast('사번과 성명을 모두 입력해 주세요.', true);
    return;
  }

  const url = originalEmpId ? `/api/members/${encodeURIComponent(originalEmpId)}` : '/api/members';
  const method = originalEmpId ? 'PUT' : 'POST';

  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      employee_id,
      name,
      jersey_number: jerseyVal !== '' ? Number(jerseyVal) : null,
      uniform_size,
      shoe_size
    })
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showToast(err.error || '회원 정보 저장에 실패했습니다.', true);
    return;
  }

  const data = await res.json();
  state.members = data.members || [];
  renderMembersSection();
  populateAvailableJerseySelect();
  closeModal('memberModal');
  showToast(originalEmpId ? `${name}님 정보가 수정되었습니다.` : `${name}님이 회원 명부에 추가되었습니다.`);
}

async function deleteMemberItem(employeeId) {
  const target = state.members.find((m) => String(m.employee_id) === String(employeeId));
  const label = target ? `${target.name}(${target.employee_id})` : employeeId;
  if (!confirm(`${label} 회원을 명부에서 삭제하시겠습니까?`)) return;

  const res = await fetch(`/api/members/${encodeURIComponent(employeeId)}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showToast(err.error || '회원 삭제에 실패했습니다.', true);
    return;
  }
  const data = await res.json();
  state.members = data.members || [];
  renderMembersSection();
  populateAvailableJerseySelect();
  showToast(`${label} 회원이 삭제되었습니다.`);
}

// ===== 일정 투표 & 실시간 현황 렌더링 =====
function renderSchedulesSection() {
  renderMonthlyCalendarDashboard();
  renderStatsGrid();

  const listEl = document.getElementById('schedulesList');
  const filtered = state.schedules.filter((s) =>
    state.scheduleFilter === 'all' ? true : s.status === state.scheduleFilter
  );

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <p>해당 조건에 맞는 일정이 없습니다.</p>
        <button type="button" class="btn btn-primary" onclick="openScheduleModal()">+ 새 일정 투표 만들기</button>
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered.map(renderScheduleCard).join('');
  bindScheduleCardEvents(listEl);
}

function getParticipationStats() {
  const confirmedSchedules = state.schedules.filter((s) => s.status === 'confirmed');
  const totalConfirmed = confirmedSchedules.length;

  const memberMap = new Map();

  for (const m of state.members || []) {
    const key = String(m.employee_id || m.name).trim();
    if (!key) continue;
    memberMap.set(key, {
      employee_id: String(m.employee_id || '').trim(),
      name: String(m.name || '').trim(),
      department: String(m.department || '').trim(),
      confirmedParticipationCount: 0,
      confirmedMatchAttendedCount: 0,
      participatedSchedules: []
    });
  }

  for (const sched of confirmedSchedules) {
    const participantsInSched = new Map();

    const confirmedIds = getConfirmedOptionIds(sched);
    for (const opt of sched.options || []) {
      const isConfirmedOpt = confirmedIds.includes(opt.id);
      for (const vote of opt.votes || []) {
        if (vote.status !== 'attending') continue;
        const empId = String(vote.employee_id || '').trim();
        const name = String(vote.member_name || '').trim();
        const key = empId || name;
        if (!key) continue;

        if (!participantsInSched.has(key)) {
          participantsInSched.set(key, {
            employee_id: empId,
            name,
            department: String(vote.department || '').trim(),
            votedConfirmedOpt: false
          });
        }
        const part = participantsInSched.get(key);
        if (isConfirmedOpt) {
          part.votedConfirmedOpt = true;
        }
      }
    }

    for (const [key, part] of participantsInSched.entries()) {
      if (!memberMap.has(key)) {
        memberMap.set(key, {
          employee_id: part.employee_id,
          name: part.name,
          department: part.department,
          confirmedParticipationCount: 0,
          confirmedMatchAttendedCount: 0,
          participatedSchedules: []
        });
      }
      const m = memberMap.get(key);
      m.confirmedParticipationCount += 1;
      if (part.votedConfirmedOpt) {
        m.confirmedMatchAttendedCount += 1;
      }
      m.participatedSchedules.push({
        id: sched.id,
        title: sched.title,
        confirmedOptionId: sched.confirmed_option_id,
        votedConfirmedOpt: part.votedConfirmedOpt,
        venue_name: sched.venue_name
      });
    }
  }

  const list = Array.from(memberMap.values()).map((m) => {
    const rate = totalConfirmed > 0 ? Math.round((m.confirmedParticipationCount / totalConfirmed) * 100) : 0;
    return {
      ...m,
      rate
    };
  });

  list.sort((a, b) => {
    if (b.confirmedParticipationCount !== a.confirmedParticipationCount) {
      return b.confirmedParticipationCount - a.confirmedParticipationCount;
    }
    return a.name.localeCompare(b.name, 'ko');
  });

  let currentRank = 1;
  for (let i = 0; i < list.length; i++) {
    if (i > 0 && list[i].confirmedParticipationCount < list[i - 1].confirmedParticipationCount) {
      currentRank = i + 1;
    }
    list[i].rank = currentRank;
  }

  const confirmedVoterCount = list.filter((m) => m.confirmedParticipationCount > 0).length;
  const totalParticipations = list.reduce((sum, m) => sum + m.confirmedParticipationCount, 0);

  return {
    totalConfirmed,
    confirmedVoterCount,
    totalParticipations,
    rankings: list
  };
}

function renderMonthlyCalendarDashboard() {
  const container = document.getElementById('monthlyCalendarDashboard');
  if (!container) return;

  const { year, month, selectedDate } = state.dashboardCalendar;
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  // 모든 투표(진행 중 포함)에서 확정된 일정 옵션 수집
  const eventsByDate = new Map();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  const monthEvents = [];

  for (const sched of state.schedules) {
    const confirmedIds = getConfirmedOptionIds(sched);
    if (confirmedIds.length === 0) continue;

    for (const opt of sched.options || []) {
      if (!confirmedIds.includes(opt.id)) continue;
      const attendingVotes = (opt.votes || []).filter((v) => v.status === 'attending');
      const item = {
        scheduleId: sched.id,
        title: sched.title,
        status: sched.status,
        venueName: sched.venue_name || '',
        dateStr: opt.event_date,
        startTime: opt.start_time,
        endTime: opt.end_time,
        label: opt.label || '',
        attendingCount: attendingVotes.length,
        attendingNames: attendingVotes.map((v) => v.member_name)
      };

      if (!eventsByDate.has(opt.event_date)) {
        eventsByDate.set(opt.event_date, []);
      }
      eventsByDate.get(opt.event_date).push(item);

      if (opt.event_date && opt.event_date.startsWith(monthPrefix)) {
        monthEvents.push(item);
      }
    }
  }

  monthEvents.sort((a, b) => `${a.dateStr} ${a.startTime}`.localeCompare(`${b.dateStr} ${b.startTime}`));

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  let cellsHtml = '';
  for (let i = 0; i < firstDay; i++) {
    cellsHtml += '<div class="mcal-cell mcal-empty"></div>';
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dow = new Date(year, month, day).getDay();
    const dowClass = dow === 0 ? 'sun' : dow === 6 ? 'sat' : '';
    const isToday = dateStr === todayStr;
    const dayEvents = eventsByDate.get(dateStr) || [];
    const hasConfirmed = dayEvents.length > 0;
    const isSelected = selectedDate === dateStr;
    const totalAttOnDay = dayEvents.reduce((sum, ev) => sum + ev.attendingCount, 0);

    const pillsHtml = dayEvents
      .map((ev) => {
        const previewNames =
          ev.attendingNames.length > 0
            ? ev.attendingNames.length <= 2
              ? ev.attendingNames.join(', ')
              : `${ev.attendingNames.slice(0, 2).join(', ')} 외 ${ev.attendingNames.length - 2}`
            : '참여 대기';
        return `
          <div class="mcal-event-pill" title="${escapeHtml(ev.title)} (${escapeHtml(ev.startTime)}~${escapeHtml(ev.endTime)}) · 참여 ${ev.attendingCount}명">
            <div class="mcal-event-top">
              <span class="mcal-event-time">${escapeHtml(ev.startTime)}</span>
              <span class="mcal-event-count">👥 ${ev.attendingCount}명</span>
            </div>
            <div class="mcal-event-title">${escapeHtml(ev.title)}</div>
            <div class="mcal-event-members">${escapeHtml(previewNames)}</div>
          </div>
        `;
      })
      .join('');

    cellsHtml += `
      <div class="mcal-cell ${dowClass} ${isToday ? 'is-today' : ''} ${hasConfirmed ? 'has-confirmed' : ''} ${isSelected ? 'is-selected' : ''}"
           ${hasConfirmed ? `data-mcal-date="${dateStr}" role="button" tabindex="0"` : ''}>
        <div class="mcal-day-head">
          <span class="mcal-day-num">${day}</span>
          ${hasConfirmed ? `<span class="mcal-mobile-badge">✓ ${totalAttOnDay}명</span>` : ''}
        </div>
        ${hasConfirmed ? `<div class="mcal-events-wrap">${pillsHtml}</div>` : ''}
      </div>
    `;
  }

  const activeList = selectedDate
    ? monthEvents.filter((ev) => ev.dateStr === selectedDate)
    : monthEvents;

  const summaryListHtml =
    activeList.length === 0
      ? `<div class="mcal-empty-note">${year}년 ${month + 1}월에 확정된 일정이 없습니다. 투표 카드의 <strong>[일정 확정]</strong> 버튼으로 일정을 확정하면 달력에 표시됩니다.</div>`
      : `
        <div class="mcal-summary-list">
          ${activeList
            .map((ev) => {
              const parts = parseDateParts(ev.dateStr);
              const memberChips =
                ev.attendingNames.length > 0
                  ? ev.attendingNames.map((n) => `<span class="mcal-member-chip">${escapeHtml(n)}</span>`).join('')
                  : '<span class="voter-dept">아직 참석 투표한 인원이 없습니다.</span>';
              return `
                <div class="mcal-summary-item">
                  <div class="mcal-summary-head">
                    <div class="mcal-summary-date">
                      <span class="mcal-summary-date-badge">${parts.month}/${parts.day}(${parts.weekday})</span>
                      <strong>${escapeHtml(ev.startTime)} ~ ${escapeHtml(ev.endTime)}</strong>
                      <span class="mcal-summary-title">${escapeHtml(ev.title)}</span>
                      ${ev.venueName ? `<span class="mcal-summary-venue">📍 ${escapeHtml(ev.venueName)}</span>` : ''}
                    </div>
                    <div class="mcal-summary-right">
                      <span class="badge ${ev.status === 'open' ? 'badge-open' : 'badge-confirmed'}">${ev.status === 'open' ? '투표중 확정' : '최종 확정'}</span>
                      <span class="mcal-att-total">참여 ${ev.attendingCount}명</span>
                    </div>
                  </div>
                  <div class="mcal-summary-members">
                    <span class="mcal-members-label">참여 인원:</span>
                    ${memberChips}
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  container.innerHTML = `
    <div class="mcal-card">
      <div class="mcal-header">
        <div class="mcal-title-wrap">
          <span class="mcal-icon">📅</span>
          <div>
            <h2 class="mcal-title">월간 확정 일정 대시보드</h2>
            <p class="mcal-sub">투표 진행 중 또는 최종 확정된 일정과 참여 인원을 한눈에 확인하세요.</p>
          </div>
          <span class="mcal-month-badge">${month + 1}월 확정 ${monthEvents.length}건</span>
        </div>
        <div class="mcal-nav">
          <button type="button" class="icon-btn" id="mcalPrevBtn" title="이전 달">‹</button>
          <strong class="mcal-month-label">${year}년 ${month + 1}월</strong>
          <button type="button" class="icon-btn" id="mcalNextBtn" title="다음 달">›</button>
          <button type="button" class="btn btn-sm btn-outline" id="mcalTodayBtn">오늘</button>
        </div>
      </div>

      <div class="mcal-weekdays">
        <span class="sun">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span class="sat">토</span>
      </div>
      <div class="mcal-grid">
        ${cellsHtml}
      </div>

      <div class="mcal-summary-section">
        <div class="mcal-summary-bar">
          <strong>${selectedDate ? `📌 ${formatShortDate(selectedDate)} 확정 일정 및 참여 인원` : `📌 ${year}년 ${month + 1}월 확정 일정 및 참여 인원 (${monthEvents.length}건)`}</strong>
          ${selectedDate ? '<button type="button" class="btn btn-sm btn-ghost" id="mcalClearDateBtn">이번 달 전체 보기</button>' : ''}
        </div>
        ${summaryListHtml}
      </div>
    </div>
  `;

  container.querySelector('#mcalPrevBtn').addEventListener('click', () => {
    if (state.dashboardCalendar.month === 0) {
      state.dashboardCalendar.year -= 1;
      state.dashboardCalendar.month = 11;
    } else {
      state.dashboardCalendar.month -= 1;
    }
    state.dashboardCalendar.selectedDate = null;
    renderMonthlyCalendarDashboard();
  });

  container.querySelector('#mcalNextBtn').addEventListener('click', () => {
    if (state.dashboardCalendar.month === 11) {
      state.dashboardCalendar.year += 1;
      state.dashboardCalendar.month = 0;
    } else {
      state.dashboardCalendar.month += 1;
    }
    state.dashboardCalendar.selectedDate = null;
    renderMonthlyCalendarDashboard();
  });

  container.querySelector('#mcalTodayBtn').addEventListener('click', () => {
    const now = new Date();
    state.dashboardCalendar.year = now.getFullYear();
    state.dashboardCalendar.month = now.getMonth();
    state.dashboardCalendar.selectedDate = null;
    renderMonthlyCalendarDashboard();
  });

  const clearBtn = container.querySelector('#mcalClearDateBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      state.dashboardCalendar.selectedDate = null;
      renderMonthlyCalendarDashboard();
    });
  }

  container.querySelectorAll('[data-mcal-date]').forEach((cell) => {
    cell.addEventListener('click', () => {
      const clicked = cell.dataset.mcalDate;
      state.dashboardCalendar.selectedDate =
        state.dashboardCalendar.selectedDate === clicked ? null : clicked;
      renderMonthlyCalendarDashboard();
    });
  });
}

function renderStatsGrid() {
  const openSchedules = state.schedules.filter((s) => s.status === 'open');
  const confirmedSchedules = state.schedules.filter((s) => s.status === 'confirmed');
  const stats = getParticipationStats();

  let topOption = null;
  let topScheduleTitle = '';

  for (const s of state.schedules) {
    for (const opt of s.options || []) {
      if (s.status === 'open' && (!topOption || opt.counts.attending > topOption.counts.attending)) {
        topOption = opt;
        topScheduleTitle = s.title;
      }
    }
  }

  const topText = topOption
    ? `${formatShortDate(topOption.event_date)} (${topOption.counts.attending}명 참석)`
    : '집계 대기 중';

  document.getElementById('statsGrid').innerHTML = `
    <div class="stat-card">
      <div class="stat-label">진행 중인 일정 투표</div>
      <div class="stat-value">${openSchedules.length}건</div>
      <div class="stat-sub">실시간 투표 참여 가능</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">확정된 모임/경기</div>
      <div class="stat-value">${confirmedSchedules.length}건</div>
      <div class="stat-sub">장소 및 시간 확정 완료</div>
    </div>
    <div class="stat-card" id="statCardVoters" style="cursor: pointer;" title="클릭하여 회원별 누적 실적 보기">
      <div class="stat-label">참여 누적 회원</div>
      <div class="stat-value">${stats.confirmedVoterCount}명</div>
      <div class="stat-sub">확정 일정 투표 기준 (총 ${stats.totalParticipations}회) →</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">최다 참석 예정 일정</div>
      <div class="stat-value" style="font-size:1.2rem;">${escapeHtml(topText)}</div>
      <div class="stat-sub">${escapeHtml(topScheduleTitle || '투표 진행 전')}</div>
    </div>
  `;

  document.getElementById('statCardVoters')?.addEventListener('click', () => switchTab('ranking'));
  renderRankingPreview(stats);
}

function renderRankingPreview(stats) {
  const container = document.getElementById('rankingPreviewBox');
  if (!container) return;

  if (stats.totalConfirmed === 0) {
    container.innerHTML = `
      <div class="ranking-preview-card">
        <div class="ranking-preview-left">
          <span class="ranking-preview-icon">🏆</span>
          <div>
            <div class="ranking-preview-title">회원별 참여 누적 실적 (확정 일정 투표 기준)</div>
            <div class="ranking-preview-desc">현재 확정된 일정이 없습니다. 투표 후 일정이 확정되면 참여 실적이 실시간 집계됩니다.</div>
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-outline" onclick="switchTab('ranking')">전체 실적 탭 보기</button>
      </div>
    `;
    return;
  }

  const topMembers = stats.rankings.filter((m) => m.confirmedParticipationCount > 0).slice(0, 4);

  container.innerHTML = `
    <div class="ranking-preview-card">
      <div class="ranking-preview-left">
        <span class="ranking-preview-icon">🏆</span>
        <div>
          <div class="ranking-preview-title">확정 일정 투표 참여 랭킹 TOP</div>
          <div class="ranking-preview-top-list">
            ${topMembers.length === 0 ? '<span class="voter-dept">참여 실적 집계 중...</span>' : topMembers.map((m) => `
              <span class="ranking-pill rank-${m.rank <= 3 ? m.rank : 'other'}">
                ${m.rank === 1 ? '🥇' : m.rank === 2 ? '🥈' : m.rank === 3 ? '🥉' : `${m.rank}위`}
                <strong>${escapeHtml(m.name)}</strong>
                <span>${m.confirmedParticipationCount}회</span>
              </span>
            `).join('')}
          </div>
        </div>
      </div>
      <button type="button" class="btn btn-sm btn-primary" onclick="switchTab('ranking')">전체 회원 실적 상세 보기 →</button>
    </div>
  `;
}

function renderRankingSection() {
  const container = document.getElementById('rankingFullContainer');
  if (!container) return;

  const stats = getParticipationStats();
  const query = (state.rankingSearch || '').toLowerCase();

  const filtered = stats.rankings.filter((m) => {
    if (!query) return true;
    return (
      (m.name && m.name.toLowerCase().includes(query)) ||
      (m.employee_id && m.employee_id.toLowerCase().includes(query)) ||
      (m.department && m.department.toLowerCase().includes(query))
    );
  });

  const avgRate = stats.totalConfirmed > 0 && stats.rankings.length > 0
    ? Math.round(stats.rankings.reduce((sum, m) => sum + m.rate, 0) / stats.rankings.length)
    : 0;

  const summaryHtml = `
    <div class="ranking-summary-grid">
      <div class="ranking-summary-item">
        <div class="stat-label">확정 일정 (경기/모임)</div>
        <div class="stat-value">${stats.totalConfirmed}건</div>
        <div class="stat-sub">실적 집계 기준 대상</div>
      </div>
      <div class="ranking-summary-item">
        <div class="stat-label">참여 실적 보유 회원</div>
        <div class="stat-value">${stats.confirmedVoterCount}명</div>
        <div class="stat-sub">확정 투표 참여 회원 수</div>
      </div>
      <div class="ranking-summary-item">
        <div class="stat-label">총 누적 참여 건수</div>
        <div class="stat-value">${stats.totalParticipations}회</div>
        <div class="stat-sub">확정 모임 총 투표 누적</div>
      </div>
      <div class="ranking-summary-item">
        <div class="stat-label">회원 평균 참여율</div>
        <div class="stat-value">${avgRate}%</div>
        <div class="stat-sub">확정 모임 대비 참여율</div>
      </div>
    </div>
  `;

  if (stats.totalConfirmed === 0) {
    container.innerHTML = `
      ${summaryHtml}
      <div class="empty-state">
        <p>📌 아직 확정된 일정이 없습니다.</p>
        <span class="voter-dept">일정 투표가 마감되어 [일정 확정]이 완료되면, 해당 투표에 참여한 회원들의 실적이 자동으로 누적 집계됩니다.</span>
        <button type="button" class="btn btn-primary" style="margin-top:16px;" onclick="switchTab('schedules')">🗳️ 일정 투표 현황 보기</button>
      </div>
    `;
    return;
  }

  let tableRows = '';
  if (filtered.length === 0) {
    tableRows = `
      <tr>
        <td colspan="4" style="text-align:center; padding: 36px;" class="voter-dept">
          검색 결과에 해당하는 회원이 없습니다.
        </td>
      </tr>
    `;
  } else {
    tableRows = filtered.map((m) => {
      const isMe = Boolean(
        (state.profile.employee_id && m.employee_id === state.profile.employee_id) ||
        (state.profile.name && m.name === state.profile.name)
      );

      const rankBadge =
        m.confirmedParticipationCount === 0
          ? '<span class="rank-badge">-</span>'
          : m.rank === 1
          ? '<span class="rank-badge top-1">🥇</span>'
          : m.rank === 2
          ? '<span class="rank-badge top-2">🥈</span>'
          : m.rank === 3
          ? '<span class="rank-badge top-3">🥉</span>'
          : `<span class="rank-badge">${m.rank}</span>`;

      const historyPills = m.participatedSchedules && m.participatedSchedules.length > 0
        ? m.participatedSchedules.map((s) => `
            <span class="history-tag ${s.votedConfirmedOpt ? 'attended-final' : ''}" title="${escapeHtml(s.title)}${s.votedConfirmedOpt ? ' (확정 일자 참석)' : ''}">
              ${escapeHtml(s.title)}${s.votedConfirmedOpt ? ' ✓' : ''}
            </span>
          `).join('')
        : '<span class="voter-dept">참여 내역 없음</span>';

      return `
        <tr class="${isMe ? 'is-current-user' : ''}">
          <td style="width: 70px; text-align: center;">
            ${rankBadge}
          </td>
          <td>
            <div class="member-info-cell">
              <div class="member-info-avatar">${escapeHtml(m.name.slice(0, 1))}</div>
              <div>
                <div class="member-info-name">
                  <span>${escapeHtml(m.name)}</span>
                  ${m.employee_id ? `<span class="voter-dept">(${escapeHtml(m.employee_id)})</span>` : ''}
                  ${isMe ? '<span class="badge badge-open">나</span>' : ''}
                </div>
                <div class="member-info-dept">${escapeHtml(m.department || 'FC 한국 회원')}</div>
              </div>
            </div>
          </td>
          <td style="width: 220px;">
            <div class="participation-count-box">
              <div style="display:flex; justify-content:space-between; align-items:baseline;">
                <span class="participation-count-num">${m.confirmedParticipationCount}회</span>
                <span class="voter-dept">${m.rate}% (${m.confirmedParticipationCount}/${stats.totalConfirmed})</span>
              </div>
              <div class="participation-progress-bar">
                <div class="participation-progress-fill" style="width: ${Math.min(100, m.rate)}%;"></div>
              </div>
            </div>
          </td>
          <td>
            <div class="history-tags">
              ${historyPills}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  container.innerHTML = `
    ${summaryHtml}
    <div class="ranking-table-card">
      <table class="ranking-table">
        <thead>
          <tr>
            <th style="width: 70px; text-align: center;">순위</th>
            <th>회원 정보</th>
            <th style="width: 220px;">누적 참여 실적 (참여율)</th>
            <th>참여한 확정 일정 이력</th>
          </tr>
        </thead>
        <tbody>
          ${tableRows}
        </tbody>
      </table>
    </div>
  `;
}

function isMyVoteRecord(vote) {
  if (!vote) return false;
  if (state.profile.employee_id && vote.employee_id) {
    return vote.employee_id === state.profile.employee_id;
  }
  return Boolean(state.profile.name && vote.member_name === state.profile.name);
}

function getScheduleViewMode(schedule) {
  if (schedule.status !== 'open') return 'result';
  if (state.cardViewMode[schedule.id]) return state.cardViewMode[schedule.id];
  if (state.profile.employee_id && hasMemberVotedOnSchedule(schedule)) {
    return 'result';
  }
  return 'vote';
}

function getConfirmedOptionIds(schedule) {
  if (!schedule) return [];
  if (Array.isArray(schedule.confirmed_option_ids) && schedule.confirmed_option_ids.length > 0) {
    return schedule.confirmed_option_ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0);
  }
  if (schedule.confirmed_option_id) {
    return [Number(schedule.confirmed_option_id)];
  }
  return [];
}

function getSortedScheduleOptions(schedule) {
  const options = Array.isArray(schedule.options) ? [...schedule.options] : [];
  const confirmedIds = getConfirmedOptionIds(schedule);
  return options.sort((a, b) => {
    const aConf = confirmedIds.includes(a.id) ? 1 : 0;
    const bConf = confirmedIds.includes(b.id) ? 1 : 0;
    if (bConf !== aConf) return bConf - aConf;
    if (aConf && bConf) {
      return `${a.event_date} ${a.start_time}`.localeCompare(`${b.event_date} ${b.start_time}`);
    }
    const aVotes = (a.counts && typeof a.counts.attending === 'number')
      ? a.counts.attending
      : (a.votes || []).filter((v) => v.status === 'attending').length;
    const bVotes = (b.counts && typeof b.counts.attending === 'number')
      ? b.counts.attending
      : (b.votes || []).filter((v) => v.status === 'attending').length;
    if (bVotes !== aVotes) return bVotes - aVotes;
    return `${a.event_date} ${a.start_time}`.localeCompare(`${b.event_date} ${b.start_time}`);
  });
}

function hasMemberVotedOnSchedule(schedule) {
  return (schedule.options || []).some((opt) =>
    (opt.votes || []).some((v) => v.status === 'attending' && isMyVoteRecord(v))
  );
}

function getMemberCheckedSet(schedule) {
  if (state.checkedDrafts[schedule.id]) {
    return state.checkedDrafts[schedule.id];
  }
  const set = new Set();
  for (const opt of schedule.options || []) {
    if ((opt.votes || []).some((v) => v.status === 'attending' && isMyVoteRecord(v))) {
      set.add(opt.id);
    }
  }
  state.checkedDrafts[schedule.id] = set;
  return set;
}

function getScheduleCommentDraft(schedule) {
  if (state.commentDrafts[schedule.id] !== undefined) {
    return state.commentDrafts[schedule.id];
  }
  for (const opt of schedule.options || []) {
    const found = (opt.votes || []).find((v) => isMyVoteRecord(v));
    if (found && found.comment) {
      state.commentDrafts[schedule.id] = found.comment;
      return found.comment;
    }
  }
  state.commentDrafts[schedule.id] = '';
  return '';
}

function renderScheduleCard(schedule) {
  const mode = getScheduleViewMode(schedule);
  const confirmedIds = getConfirmedOptionIds(schedule);
  const statusBadge =
    schedule.status === 'open'
      ? `<span class="badge badge-open">● 투표중</span>${
          confirmedIds.length > 0
            ? ` <span class="badge badge-confirmed">✓ ${confirmedIds.length}개 일정 확정</span>`
            : ''
        }`
      : schedule.status === 'confirmed'
      ? `<span class="badge badge-confirmed">✓ 일정 확정 (${confirmedIds.length}개) · 투표 종료</span>`
      : '<span class="badge badge-closed">투표 종료</span>';

  const venueButton = schedule.venue_id
    ? `<button type="button" class="venue-link-btn" data-go-venue="${schedule.venue_id}">
         📍 ${escapeHtml(schedule.venue_name || '활동 장소 보기')}
       </button>`
    : `<span class="voter-dept">장소 미지정</span>`;

  const actionButtons =
    schedule.status === 'open'
      ? `<button type="button" class="btn btn-sm btn-outline" data-edit-schedule="${schedule.id}">투표 수정</button>
         <button type="button" class="btn btn-sm btn-primary" data-confirm-schedule="${schedule.id}">${confirmedIds.length > 0 ? `확정 관리 (${confirmedIds.length})` : '일정 확정'}</button>
         <button type="button" class="btn btn-sm btn-outline" data-close-schedule="${schedule.id}">투표 종료</button>`
      : `<button type="button" class="btn btn-sm btn-outline" data-confirm-schedule="${schedule.id}">확정 관리</button>
         <button type="button" class="btn btn-sm btn-outline" data-reopen-schedule="${schedule.id}">다시 열기</button>`;

  return `
    <article class="schedule-card ${schedule.status}" data-schedule-card="${schedule.id}">
      <div class="schedule-card-head">
        <div>
          <div class="badges-row">
            ${statusBadge}
            <span class="badge badge-type">${escapeHtml(schedule.activity_type)}</span>
          </div>
          <h2 class="schedule-title">${escapeHtml(schedule.title)}</h2>
          ${schedule.description ? `<p class="schedule-desc">${escapeHtml(schedule.description)}</p>` : ''}
          <div class="schedule-meta-row">
            ${venueButton}
            <span>👤 작성: ${escapeHtml(schedule.created_by || '운영진')}</span>
            <span>👥 참여 인원: <strong>${schedule.participant_count}명</strong></span>
            ${schedule.deadline ? `<span>⏰ 마감: ${escapeHtml(schedule.deadline)}</span>` : ''}
          </div>
        </div>
        <div class="schedule-head-actions">
          ${actionButtons}
          <button type="button" class="btn btn-sm btn-danger-ghost" data-delete-schedule="${schedule.id}">삭제</button>
        </div>
      </div>

      <div class="options-list">
        ${mode === 'vote' ? renderChecklistVoteBody(schedule) : renderLiveResultBody(schedule)}
      </div>
    </article>
  `;
}

function renderChecklistVoteBody(schedule) {
  const checkedSet = getMemberCheckedSet(schedule);
  const alreadyVoted = hasMemberVotedOnSchedule(schedule);
  const commentVal = getScheduleCommentDraft(schedule);

  return `
    <div class="auth-voter-banner">
      <div>
        <span>로그인 참여자: </span>
        <strong>${escapeHtml(state.profile.name)}</strong>
        <span>(사번: ${escapeHtml(state.profile.employee_id)}${state.profile.department ? ` · ${escapeHtml(state.profile.department)}` : ''})</span>
      </div>
      <span class="voter-dept">입력된 사번과 이름으로 투표가 기록됩니다</span>
    </div>

    <div>
      <div class="vote-step-label">
        <span>참석 가능한 일정을 모두 체크해 주세요</span>
        <span class="voter-dept" id="checkedCountLabel-${schedule.id}">${checkedSet.size}개 선택됨</span>
      </div>
      <div class="checklist-options">
        ${getSortedScheduleOptions(schedule).map((opt) => {
          const isChecked = checkedSet.has(opt.id);
          const isConfirmedOpt = getConfirmedOptionIds(schedule).includes(opt.id);
          const dateParts = parseDateParts(opt.event_date);
          const attCount = (opt.counts && typeof opt.counts.attending === 'number') ? opt.counts.attending : 0;
          return `
            <label class="check-option-card ${isChecked ? 'checked' : ''}" data-check-card="${schedule.id}:${opt.id}">
              <div class="check-option-left">
                <input type="checkbox" class="check-box-input" data-check-opt="${schedule.id}:${opt.id}" ${isChecked ? 'checked' : ''} />
                <div class="date-calendar-pill">
                  <span class="month">${dateParts.month}월</span>
                  <span class="day">${dateParts.day}(${dateParts.weekday})</span>
                </div>
                <div>
                  <div class="option-time-title">
                    <span>${escapeHtml(opt.start_time)} ~ ${escapeHtml(opt.end_time)}</span>
                    ${isConfirmedOpt ? '<span class="badge badge-confirmed" style="font-size:0.7rem;padding:1px 7px;">✓ 확정</span>' : ''}
                    ${opt.label ? `<span class="option-label-chip">${escapeHtml(opt.label)}</span>` : ''}
                  </div>
                  <div class="voter-dept">${escapeHtml(opt.event_date)}${attCount > 0 ? ` · 현재 ${attCount}명 투표` : ''}</div>
                </div>
              </div>
              <div class="check-option-right">
                <span class="check-status-pill">${isChecked ? '✓ 참석 가능' : '선택 안 함'}</span>
              </div>
            </label>
          `;
        }).join('')}
      </div>
    </div>

    <div>
      <input type="text" class="poll-comment-input" data-poll-comment="${schedule.id}"
        value="${escapeHtml(commentVal)}"
        placeholder="한마디 메모 (선택: 예. 공 챙겨갈게요 / 10분 늦을 수 있어요)" maxlength="80" />
    </div>

    <div class="vote-submit-bar">
      <button type="button" class="btn btn-outline btn-sm" data-show-result="${schedule.id}">
        📊 현재 결과 미리보기 (${schedule.participant_count}명 참여 중)
      </button>
      <div class="vote-submit-actions">
        ${alreadyVoted ? `<button type="button" class="btn btn-ghost btn-sm" data-cancel-schedule-vote="${schedule.id}">내 투표 취소</button>` : ''}
        <button type="button" class="btn btn-primary" data-submit-poll="${schedule.id}">
          ✓ 투표 완료하고 실시간 결과 보기
        </button>
      </div>
    </div>
  `;
}

function renderLiveResultBody(schedule) {
  const sortedOptions = getSortedScheduleOptions(schedule);
  const maxAttending = Math.max(0, ...sortedOptions.map((o) => o.counts.attending));
  const totalParticipants = schedule.participant_count || 0;
  const alreadyVoted = hasMemberVotedOnSchedule(schedule);

  return `
    <div class="result-mode-bar">
      <div class="live-result-meta">
        <span class="live-result-pill">● 실시간 결과 현황</span>
        <span>총 <strong>${totalParticipants}명</strong> 투표 완료 · ${schedule.status === 'confirmed' ? '확정 일정 상단 표시' : '최다 득표순 자동 정렬'}</span>
      </div>
      ${schedule.status === 'open' ? `
        <div class="result-mode-actions">
          ${alreadyVoted
            ? `<button type="button" class="btn btn-sm btn-outline" data-edit-my-vote="${schedule.id}">✎ 내 투표 수정 (사번 확인)</button>`
            : `<button type="button" class="btn btn-sm btn-primary" data-back-to-vote="${schedule.id}">✓ 투표 참여하기</button>`}
        </div>
      ` : ''}
    </div>

    ${sortedOptions.map((opt) => renderOptionResultRow(schedule, opt, maxAttending, totalParticipants)).join('')}
  `;
}

function renderOptionResultRow(schedule, opt, maxAttending, totalParticipants) {
  const attendingVotes = (opt.votes || []).filter((v) => v.status === 'attending');
  const attCount = attendingVotes.length;
  const pctBase = totalParticipants > 0 ? totalParticipants : attCount;
  const attPct = pctBase > 0 ? Math.min(100, Math.round((attCount / pctBase) * 100)) : 0;

  const confirmedIds = getConfirmedOptionIds(schedule);
  const isConfirmed = confirmedIds.includes(opt.id);
  const isLeading = schedule.status === 'open' && maxAttending > 0 && attCount === maxAttending;
  const iVotedHere = attendingVotes.some((v) => isMyVoteRecord(v));

  const dateParts = parseDateParts(opt.event_date);

  return `
    <div class="option-row ${isConfirmed ? 'is-confirmed' : isLeading ? 'is-leading' : ''}">
      <div class="option-top">
        <div class="option-date-block">
          <div class="date-calendar-pill">
            <span class="month">${dateParts.month}월</span>
            <span class="day">${dateParts.day}(${dateParts.weekday})</span>
          </div>
          <div>
            <div class="option-time-title">
              <span>${escapeHtml(opt.start_time)} ~ ${escapeHtml(opt.end_time)}</span>
              ${opt.label ? `<span class="option-label-chip">${escapeHtml(opt.label)}</span>` : ''}
              ${isConfirmed ? `<span class="confirmed-tag">✓ 최종 확정</span>` : ''}
              ${isLeading ? `<span class="leading-tag">★ 최다 득표</span>` : ''}
              ${iVotedHere ? `<span class="badge badge-open">✓ 내 선택</span>` : ''}
            </div>
            <div class="voter-dept">${escapeHtml(opt.event_date)}</div>
          </div>
        </div>
        <div class="counts-inline">
          <span class="c-att">참석 가능 ${attCount}명 (${attPct}%)</span>
        </div>
      </div>

      <div class="progress-wrap">
        <div class="stacked-bar" aria-label="참석 가능 인원 비율">
          <div class="bar-seg bar-att" style="width:${attPct}%"></div>
        </div>
      </div>

      <div class="voters-area">
        <div class="voters-chips">
          ${attendingVotes.length === 0
            ? '<span class="voter-dept">아직 참석 가능한 회원이 없습니다.</span>'
            : attendingVotes.map((v) => renderVoterChip(v)).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderVoterChip(v) {
  const isMe = isMyVoteRecord(v);
  return `
    <span class="voter-chip attending ${isMe ? 'is-me' : ''}" title="${v.employee_id ? `사번: ${escapeHtml(v.employee_id)}` : ''}">
      <strong>✓ ${escapeHtml(v.member_name)}</strong>
      ${v.department ? `<span class="voter-dept">${escapeHtml(v.department)}</span>` : ''}
      ${v.comment ? `<span class="voter-comment">"${escapeHtml(v.comment)}"</span>` : ''}
    </span>
  `;
}

function bindScheduleCardEvents(root) {
  root.querySelectorAll('[data-go-venue]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedVenueId = Number(btn.dataset.goVenue);
      state.selectedPhotoId = null;
      switchTab('venues');
    });
  });

  root.querySelectorAll('[data-poll-comment]').forEach((input) => {
    input.addEventListener('input', () => {
      state.commentDrafts[Number(input.dataset.pollComment)] = input.value;
    });
  });

  root.querySelectorAll('[data-check-opt]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const [sidStr, oidStr] = cb.dataset.checkOpt.split(':');
      const sid = Number(sidStr);
      const oid = Number(oidStr);
      const schedule = state.schedules.find((s) => s.id === sid);
      const set = getMemberCheckedSet(schedule);
      if (cb.checked) {
        set.add(oid);
      } else {
        set.delete(oid);
      }
      const card = cb.closest('[data-check-card]');
      if (card) {
        card.classList.toggle('checked', cb.checked);
        const pill = card.querySelector('.check-status-pill');
        if (pill) pill.textContent = cb.checked ? '✓ 참석 가능' : '선택 안 함';
      }
      const countEl = document.getElementById(`checkedCountLabel-${sid}`);
      if (countEl) countEl.textContent = `${set.size}개 선택됨`;
    });
  });

  root.querySelectorAll('[data-submit-poll]').forEach((btn) => {
    btn.addEventListener('click', () => submitPollBatch(Number(btn.dataset.submitPoll)));
  });

  root.querySelectorAll('[data-show-result]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cardViewMode[Number(btn.dataset.showResult)] = 'result';
      renderSchedulesSection();
    });
  });

  root.querySelectorAll('[data-back-to-vote]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = Number(btn.dataset.backToVote);
      delete state.checkedDrafts[sid];
      state.cardViewMode[sid] = 'vote';
      renderSchedulesSection();
    });
  });

  root.querySelectorAll('[data-edit-my-vote]').forEach((btn) => {
    btn.addEventListener('click', () => openVerifyEmpModal(Number(btn.dataset.editMyVote)));
  });

  root.querySelectorAll('[data-cancel-schedule-vote]').forEach((btn) => {
    btn.addEventListener('click', () => cancelScheduleVote(Number(btn.dataset.cancelScheduleVote)));
  });

  root.querySelectorAll('[data-edit-schedule]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = Number(btn.dataset.editSchedule);
      const schedule = state.schedules.find((s) => s.id === sid);
      if (schedule) openScheduleModal(schedule);
    });
  });

  root.querySelectorAll('[data-confirm-schedule]').forEach((btn) => {
    btn.addEventListener('click', () => openConfirmModal(Number(btn.dataset.confirmSchedule)));
  });

  root.querySelectorAll('[data-close-schedule]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = Number(btn.dataset.closeSchedule);
      const schedule = state.schedules.find((s) => s.id === sid);
      if (!schedule) return;
      if (!confirm('이 투표를 종료하시겠습니까? 종료 후에는 회원이 새로 투표하거나 수정할 수 없습니다.')) return;
      const confirmedIds = getConfirmedOptionIds(schedule);
      if (confirmedIds.length > 0) {
        changeScheduleStatus(sid, 'confirmed', confirmedIds, '투표가 종료되었습니다. (확정 일정 유지)');
      } else {
        changeScheduleStatus(sid, 'closed', [], '투표가 종료되었습니다.');
      }
    });
  });

  root.querySelectorAll('[data-reopen-schedule]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = Number(btn.dataset.reopenSchedule);
      changeScheduleStatus(sid, 'open', undefined, '투표가 다시 열렸습니다.');
    });
  });

  root.querySelectorAll('[data-delete-schedule]').forEach((btn) => {
    btn.addEventListener('click', () => deleteSchedule(Number(btn.dataset.deleteSchedule)));
  });
}

async function submitPollBatch(scheduleId) {
  const schedule = state.schedules.find((s) => s.id === scheduleId);
  if (!schedule) return;

  if (!state.profile.employee_id || !state.profile.name) {
    showLoginScreen();
    return;
  }

  const checkedSet = getMemberCheckedSet(schedule);
  const optionIds = Array.from(checkedSet);
  if (optionIds.length === 0) {
    showToast('참석 가능한 일정을 1개 이상 체크해 주세요.', true);
    return;
  }

  const comment = (state.commentDrafts[scheduleId] || '').trim();

  const res = await fetch(`/api/schedules/${scheduleId}/vote-batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      employee_id: state.profile.employee_id,
      member_name: state.profile.name,
      department: state.profile.department,
      option_ids: optionIds,
      comment
    })
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showToast(err.error || '투표 저장에 실패했습니다.', true);
    return;
  }

  const data = await res.json();
  state.schedules = data.schedules;
  delete state.checkedDrafts[scheduleId];
  delete state.commentDrafts[scheduleId];
  state.cardViewMode[scheduleId] = 'result';
  renderSchedulesSection();
  showToast(`${state.profile.name}님의 투표가 저장되었습니다! 실시간 결과를 확인하세요.`);
}

async function cancelScheduleVote(scheduleId) {
  if (!state.profile.employee_id || !state.profile.name) return;

  const res = await fetch(`/api/schedules/${scheduleId}/vote-batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      employee_id: state.profile.employee_id,
      member_name: state.profile.name,
      department: state.profile.department,
      option_ids: [],
      comment: ''
    })
  });
  if (res.ok) {
    const data = await res.json();
    state.schedules = data.schedules;
    delete state.checkedDrafts[scheduleId];
    delete state.commentDrafts[scheduleId];
    state.cardViewMode[scheduleId] = 'result';
    renderSchedulesSection();
    showToast('투표가 취소되었습니다.');
  }
}

async function changeScheduleStatus(scheduleId, status, confirmedOptionIds, customToast = '') {
  const payload = { status };
  let ids = [];
  if (confirmedOptionIds !== undefined) {
    ids = Array.isArray(confirmedOptionIds)
      ? confirmedOptionIds.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 3)
      : confirmedOptionIds
        ? [Number(confirmedOptionIds)]
        : [];
    payload.confirmed_option_id = ids[0] || null;
    payload.confirmed_option_ids = ids;
  }

  const res = await fetch(`/api/schedules/${scheduleId}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    const data = await res.json();
    state.schedules = data.schedules;
    renderSchedulesSection();
    closeModal('confirmModal');
    if (customToast) {
      showToast(customToast);
    } else if (status === 'open' && confirmedOptionIds !== undefined) {
      showToast(ids.length > 0 ? `${ids.length}개 일정이 확정되었습니다! (투표는 계속 진행 중)` : '일정 확정이 해제되었습니다.');
    } else if (status === 'confirmed') {
      showToast(ids.length > 1 ? `${ids.length}개 일정이 확정되고 투표가 종료되었습니다!` : '일정이 확정되고 투표가 종료되었습니다!');
    } else if (status === 'closed') {
      showToast('투표가 종료되었습니다.');
    } else {
      showToast('투표가 다시 열렸습니다.');
    }
  } else {
    const err = await res.json().catch(() => ({}));
    showToast(err.error || '상태 변경에 실패했습니다.', true);
  }
}

async function deleteSchedule(scheduleId) {
  if (!confirm('이 일정 투표와 모든 투표 내역을 삭제할까요?')) return;
  const res = await fetch(`/api/schedules/${scheduleId}`, { method: 'DELETE' });
  if (res.ok) {
    const data = await res.json();
    state.schedules = data.schedules;
    renderSchedulesSection();
    showToast('일정이 삭제되었습니다.');
  }
}

// ===== 활동 장소 안내 렌더링 =====
function renderVenuesSection() {
  ensureSelectedVenue();
  const selectorEl = document.getElementById('venueSelectorGrid');
  const detailEl = document.getElementById('venueDetailContainer');

  if (state.venues.length === 0) {
    selectorEl.innerHTML = '';
    detailEl.innerHTML = `
      <div class="empty-state">
        <p>아직 등록된 활동 장소가 없습니다.</p>
        <button type="button" class="btn btn-primary" onclick="openVenueModal(null)">+ 첫 활동 장소 등록하기</button>
      </div>
    `;
    return;
  }

  selectorEl.innerHTML = state.venues.map((v) => {
    const cover = v.photos[0]?.image_url || '/assets/venue-pangyo-field.svg';
    return `
      <div class="venue-mini-card ${v.id === state.selectedVenueId ? 'active' : ''}" data-select-venue="${v.id}">
        <div class="venue-mini-thumb">
          <img src="${escapeHtml(cover)}" alt="${escapeHtml(v.name)}" />
          <span class="venue-mini-cat">${escapeHtml(v.category)}</span>
        </div>
        <div class="venue-mini-body">
          <h3>${escapeHtml(v.name)}</h3>
          <p>📍 ${escapeHtml(v.address)}</p>
        </div>
      </div>
    `;
  }).join('');

  selectorEl.querySelectorAll('[data-select-venue]').forEach((card) => {
    card.addEventListener('click', () => {
      state.selectedVenueId = Number(card.dataset.selectVenue);
      state.selectedPhotoId = null;
      renderVenuesSection();
    });
  });

  const venue = state.venues.find((v) => v.id === state.selectedVenueId);
  if (!venue) return;

  const photos = venue.photos || [];
  let activePhoto = photos.find((p) => p.id === state.selectedPhotoId) || photos[0] || {
    id: null,
    image_url: '/assets/venue-pangyo-field.svg',
    caption: `${venue.name} 기본 이미지`
  };

  const naverMapUrl = `https://map.naver.com/p/search/${encodeURIComponent(venue.address)}`;
  const kakaoMapUrl = `https://map.kakao.com/link/search/${encodeURIComponent(venue.address)}`;
  const linkedSchedules = state.schedules.filter((s) => s.venue_id === venue.id);

  detailEl.innerHTML = `
    <div class="venue-detail-card">
      <div class="venue-detail-grid">
        <!-- 좌측: 사진 갤러리 & 업로드 -->
        <div class="venue-gallery-col">
          <div class="main-photo-frame" id="mainPhotoFrame">
            <img src="${escapeHtml(activePhoto.image_url)}" alt="${escapeHtml(activePhoto.caption || venue.name)}" />
            <div class="main-photo-caption">
              <span>${escapeHtml(activePhoto.caption || venue.name)}</span>
              <span>🔍 클릭하여 크게 보기</span>
            </div>
          </div>

          <div class="thumb-strip">
            ${photos.map((p) => `
              <div class="thumb-item ${p.id === activePhoto.id ? 'active' : ''}" data-select-photo="${p.id}">
                <img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.caption || '장소 사진')}" />
                ${p.is_cover ? '<span class="cover-pill">대표</span>' : ''}
                <div class="thumb-actions">
                  ${!p.is_cover ? `<button type="button" class="thumb-mini-btn" data-set-cover="${venue.id}:${p.id}" title="대표 사진 지정">대표</button>` : ''}
                  <button type="button" class="thumb-mini-btn del" data-del-photo="${p.id}" title="사진 삭제">삭제</button>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="upload-box" id="photoUploadBox">
            <strong style="font-size:0.86rem;">📸 장소 사진 추가 업로드 (구장 전경 · 주차장 · 입구 등)</strong>
            <div class="upload-row">
              <input type="text" id="photoCaptionInput" placeholder="사진 설명 입력 (예: 정문 출입구 안내)" maxlength="80" />
              <input type="file" id="photoFileInput" accept="image/*" multiple style="display:none;" />
              <button type="button" class="btn btn-sm btn-primary" id="pickPhotoBtn">사진 선택 및 업로드</button>
            </div>
            <span class="voter-dept">또는 이 영역으로 이미지 파일을 드래그해서 놓으세요 (JPG, PNG, WEBP / 최대 8MB)</span>
          </div>
        </div>

        <!-- 우측: 주소, 찾아오는 길, 시설 및 안내 -->
        <div class="venue-info-col">
          <div class="venue-info-top">
            <div>
              <span class="badge badge-open">${escapeHtml(venue.category)}</span>
              <h2>${escapeHtml(venue.name)}</h2>
              ${venue.summary ? `<p class="venue-summary">${escapeHtml(venue.summary)}</p>` : ''}
            </div>
            <div class="schedule-head-actions">
              <button type="button" class="btn btn-sm btn-outline" id="editVenueBtn">수정</button>
              <button type="button" class="btn btn-sm btn-danger-ghost" id="deleteVenueBtn">삭제</button>
            </div>
          </div>

          <div class="address-card">
            <div class="address-main">📍 ${escapeHtml(venue.address)}</div>
            ${venue.detail_address ? `<div class="address-detail">${escapeHtml(venue.detail_address)}</div>` : ''}
            <div class="address-actions">
              <button type="button" class="btn btn-sm btn-outline" id="copyAddressBtn">📋 주소 복사</button>
              <a class="btn btn-sm btn-outline" href="${naverMapUrl}" target="_blank" rel="noopener noreferrer">네이버 지도 ↗</a>
              <a class="btn btn-sm btn-outline" href="${kakaoMapUrl}" target="_blank" rel="noopener noreferrer">카카오맵 ↗</a>
            </div>
          </div>

          ${venue.facilities && venue.facilities.length > 0 ? `
            <div class="info-block">
              <h4>시설 및 편의 정보</h4>
              <div class="facility-tags">
                ${venue.facilities.map((f) => `<span class="facility-tag">✓ ${escapeHtml(f)}</span>`).join('')}
              </div>
            </div>
          ` : ''}

          ${venue.description ? `
            <div class="info-block">
              <h4>장소 상세 설명</h4>
              <p>${escapeHtml(venue.description)}</p>
            </div>
          ` : ''}

          <div class="two-col-info">
            <div class="sub-info-box info-block">
              <h4>🚇 대중교통 안내</h4>
              <p>${escapeHtml(venue.transit_info || '등록된 대중교통 안내가 없습니다.')}</p>
            </div>
            <div class="sub-info-box info-block">
              <h4>🅿️ 주차 안내</h4>
              <p>${escapeHtml(venue.parking_info || '등록된 주차 안내가 없습니다.')}</p>
            </div>
          </div>

          ${venue.notice ? `
            <div class="notice-box">
              <strong>⚠️ 준비물 및 이용 수칙</strong>
              ${escapeHtml(venue.notice)}
            </div>
          ` : ''}

          ${venue.contact ? `
            <div class="info-block">
              <h4>📞 문의처</h4>
              <p>${escapeHtml(venue.contact)}</p>
            </div>
          ` : ''}

          <div class="linked-schedules-box info-block">
            <h4>📅 이 장소에서 진행되는 일정 (${linkedSchedules.length}건)</h4>
            ${linkedSchedules.length === 0
              ? '<p class="voter-dept">현재 연결된 일정이 없습니다.</p>'
              : linkedSchedules.map((ls) => `
                  <div class="linked-item" data-jump-schedule="${ls.id}">
                    <span><strong>${escapeHtml(ls.title)}</strong> (${ls.participant_count}명 참여)</span>
                    <span class="badge ${ls.status === 'open' ? 'badge-open' : ls.status === 'confirmed' ? 'badge-confirmed' : 'badge-closed'}">
                      ${ls.status === 'open' ? '투표중 →' : ls.status === 'confirmed' ? '확정됨 →' : '마감'}
                    </span>
                  </div>
                `).join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  bindVenueDetailEvents(venue, activePhoto);
}

function bindVenueDetailEvents(venue, activePhoto) {
  document.getElementById('mainPhotoFrame').addEventListener('click', () => {
    document.getElementById('lightboxImg').src = activePhoto.image_url;
    document.getElementById('lightboxCaption').textContent = activePhoto.caption || venue.name;
    document.getElementById('lightboxModal').classList.remove('hidden');
  });

  document.querySelectorAll('[data-select-photo]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      state.selectedPhotoId = Number(el.dataset.selectPhoto);
      renderVenuesSection();
    });
  });

  document.querySelectorAll('[data-set-cover]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const [venueId, photoId] = btn.dataset.setCover.split(':');
      const res = await fetch(`/api/venues/${venueId}/photos/${photoId}/cover`, { method: 'PATCH' });
      if (res.ok) {
        const data = await res.json();
        state.venues = data.venues;
        renderVenuesSection();
        showToast('대표 사진이 변경되었습니다.');
      }
    });
  });

  document.querySelectorAll('[data-del-photo]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm('이 사진을 삭제하시겠습니까?')) return;
      const res = await fetch(`/api/venues/photos/${btn.dataset.delPhoto}`, { method: 'DELETE' });
      if (res.ok) {
        const data = await res.json();
        state.venues = data.venues;
        state.selectedPhotoId = null;
        renderVenuesSection();
        showToast('사진이 삭제되었습니다.');
      }
    });
  });

  const fileInput = document.getElementById('photoFileInput');
  const uploadBox = document.getElementById('photoUploadBox');
  document.getElementById('pickPhotoBtn').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) uploadVenuePhotos(venue.id, fileInput.files);
  });

  uploadBox.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadBox.classList.add('dragover');
  });
  uploadBox.addEventListener('dragleave', () => uploadBox.classList.remove('dragover'));
  uploadBox.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadBox.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) uploadVenuePhotos(venue.id, e.dataTransfer.files);
  });

  document.getElementById('copyAddressBtn').addEventListener('click', async () => {
    const fullAddr = venue.detail_address ? `${venue.address} (${venue.detail_address})` : venue.address;
    try {
      await navigator.clipboard.writeText(fullAddr);
      showToast('주소가 클립보드에 복사되었습니다.');
    } catch {
      showToast(fullAddr);
    }
  });

  document.getElementById('editVenueBtn').addEventListener('click', () => openVenueModal(venue));
  document.getElementById('deleteVenueBtn').addEventListener('click', () => deleteVenue(venue.id));

  document.querySelectorAll('[data-jump-schedule]').forEach((item) => {
    item.addEventListener('click', () => switchTab('schedules'));
  });
}

async function compressImageFile(file, maxDim = 1200, quality = 0.82) {
  if (!file || !file.type || !file.type.startsWith('image/') || file.type === 'image/gif') {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const baseName = (file.name || 'photo').replace(/\.[^.]+$/, '');
          resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

async function uploadVenuePhotos(venueId, files) {
  const pickBtn = document.getElementById('pickPhotoBtn');
  const origBtnText = pickBtn ? pickBtn.textContent : '';
  if (pickBtn) {
    pickBtn.disabled = true;
    pickBtn.textContent = '사진 압축 및 업로드 중...';
  }

  try {
    const formData = new FormData();
    for (const file of files) {
      const compressed = await compressImageFile(file, 1200, 0.82);
      formData.append('photos', compressed);
    }
    const caption = document.getElementById('photoCaptionInput')?.value || '';
    formData.append('caption', caption);

    const res = await fetch(`/api/venues/${venueId}/photos`, {
      method: 'POST',
      body: formData
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showToast(err.error || '사진 업로드 실패', true);
      return;
    }
    const data = await res.json();
    state.venues = data.venues;
    state.selectedPhotoId = data.added?.[0]?.id || null;
    renderVenuesSection();
    showToast(`${files.length}장의 사진이 영구 저장되었습니다.`);
  } catch (err) {
    showToast('사진 업로드 중 오류가 발생했습니다.', true);
  } finally {
    if (pickBtn) {
      pickBtn.disabled = false;
      pickBtn.textContent = origBtnText || '사진 선택 및 업로드';
    }
  }
}

async function deleteVenue(venueId) {
  if (!confirm('이 활동 장소와 등록된 사진을 삭제할까요?')) return;
  const res = await fetch(`/api/venues/${venueId}`, { method: 'DELETE' });
  if (res.ok) {
    const data = await res.json();
    state.venues = data.venues;
    state.schedules = data.schedules;
    state.selectedVenueId = null;
    renderAll();
    showToast('활동 장소가 삭제되었습니다.');
  }
}

// ===== 로그인 & 사번 재확인 모달 =====
async function handleLoginSubmit(e) {
  e.preventDefault();
  const empId = document.getElementById('loginEmpId').value.trim();
  const name = document.getElementById('loginName').value.trim();
  const deptEl = document.getElementById('loginDept'); const dept = deptEl ? deptEl.value.trim() : '';
  const errBox = document.getElementById('loginErrorBox');

  errBox.classList.add('hidden');
  if (!empId || !name) {
    errBox.textContent = '사번과 이름을 모두 입력해 주세요.';
    errBox.classList.remove('hidden');
    return;
  }

  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ employee_id: empId, name, department: dept })
  });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    errBox.textContent = data.error || '로그인에 실패했습니다.';
    errBox.classList.remove('hidden');
    return;
  }

  const rememberChk = document.getElementById('loginRememberMe');
  saveLoginInfoToDevice(data.member.employee_id, data.member.name, Boolean(rememberChk && rememberChk.checked));

  state.cardViewMode = {};
  state.checkedDrafts = {};
  state.commentDrafts = {};
  await enterPortalAfterLogin(data.member);
  showToast(`${data.member.name}님(${data.member.employee_id})으로 입장했습니다.`);
}

function handleLogout() {
  sessionStorage.removeItem('fchankook_session');
  state.profile = { employee_id: '', name: '', department: '' };
  state.cardViewMode = {};
  state.checkedDrafts = {};
  state.commentDrafts = {};
  document.getElementById('loginForm').reset();
  showLoginScreen();
  showToast('로그아웃되었습니다. 다시 로그인해 주세요.');
}

function openVerifyEmpModal(scheduleId) {
  state.verifyTargetScheduleId = scheduleId;
  document.getElementById('verifyEmpPrompt').textContent =
    `${state.profile.name}님의 투표를 수정하려면 로그인한 사번을 다시 입력해 주세요. (오입력·중복 방지)`;
  document.getElementById('verifyEmpIdInput').value = '';
  document.getElementById('verifyEmpError').classList.add('hidden');
  document.getElementById('verifyEmpModal').classList.remove('hidden');
  setTimeout(() => document.getElementById('verifyEmpIdInput').focus(), 50);
}

function handleVerifyEmpSubmit(e) {
  e.preventDefault();
  const inputEmpId = document.getElementById('verifyEmpIdInput').value.trim();
  const errBox = document.getElementById('verifyEmpError');

  if (!inputEmpId || inputEmpId !== state.profile.employee_id) {
    errBox.textContent = '입력하신 사번이 로그인된 사번과 일치하지 않습니다. 다시 확인해 주세요.';
    errBox.classList.remove('hidden');
    document.getElementById('verifyEmpIdInput').focus();
    return;
  }

  const sid = state.verifyTargetScheduleId;
  state.verifyTargetScheduleId = null;
  delete state.checkedDrafts[sid];
  delete state.commentDrafts[sid];
  state.cardViewMode[sid] = 'vote';
  closeModal('verifyEmpModal');
  renderSchedulesSection();
  showToast('사번 확인 완료! 일정을 수정한 뒤 저장해 주세요.');
}

function openScheduleModal(schedule = null) {
  const isEdit = Boolean(schedule && schedule.id);
  const modalTitle = document.getElementById('scheduleModalTitle');
  const submitBtn = document.getElementById('schedSubmitBtn');
  const editIdInput = document.getElementById('schedEditId');

  if (modalTitle) modalTitle.textContent = isEdit ? '일정 투표 수정' : '새 일정 투표 만들기';
  if (submitBtn) submitBtn.textContent = isEdit ? '수정 완료' : '투표 오픈하기';

  const venueSelect = document.getElementById('schedVenue');
  venueSelect.innerHTML =
    `<option value="">장소 추후 결정</option>` +
    state.venues.map((v) => `<option value="${v.id}">${escapeHtml(v.name)}</option>`).join('');

  document.getElementById('scheduleForm').reset();
  if (editIdInput) editIdInput.value = isEdit ? schedule.id : '';

  const rowsWrap = document.getElementById('optionRowsContainer');
  rowsWrap.innerHTML = '';

  const today = new Date();
  state.calendar.year = today.getFullYear();
  state.calendar.month = today.getMonth();
  document.getElementById('inlineCalendarPicker').classList.add('hidden');
  renderInlineCalendar();

  if (isEdit) {
    document.getElementById('schedTitle').value = schedule.title || '';
    document.getElementById('schedType').value = schedule.activity_type || '정기 모임';
    document.getElementById('schedVenue').value = schedule.venue_id || '';
    document.getElementById('schedDeadline').value = schedule.deadline || '';
    document.getElementById('schedDesc').value = schedule.description || '';

    if (schedule.options && schedule.options.length > 0) {
      schedule.options.forEach((opt) => {
        appendOptionRow(opt.event_date, opt.start_time, opt.end_time, opt.label || '', opt.id);
      });
    } else {
      appendOptionRow();
    }
  } else {
    const d1 = formatDateOffset(today, 3);
    const d2 = formatDateOffset(today, 6);
    appendOptionRow(d1, '18:00', '20:00', '평일 저녁 매치');
    appendOptionRow(d2, '18:00', '20:00', '평일 저녁 매치');
  }

  document.getElementById('scheduleModal').classList.remove('hidden');
}

function toggleCalendarPicker() {
  const picker = document.getElementById('inlineCalendarPicker');
  const isHidden = picker.classList.toggle('hidden');
  if (!isHidden) {
    renderInlineCalendar();
  }
}

function renderInlineCalendar() {
  const picker = document.getElementById('inlineCalendarPicker');
  if (!picker) return;

  const { year, month, defaultStart, defaultEnd } = state.calendar;
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const selectedDates = new Set(
    Array.from(document.querySelectorAll('#optionRowsContainer .opt-date'))
      .map((el) => el.value)
      .filter(Boolean)
  );

  let dayCells = '';
  for (let i = 0; i < firstDay; i++) {
    dayCells += '<div class="calendar-day-empty"></div>';
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dow = new Date(year, month, day).getDay();
    const dowClass = dow === 0 ? 'sun' : dow === 6 ? 'sat' : '';
    const todayClass = dateStr === todayStr ? 'today' : '';
    const addedClass = selectedDates.has(dateStr) ? 'added' : '';
    dayCells += `
      <button type="button" class="calendar-day-btn ${dowClass} ${todayClass} ${addedClass}" data-cal-date="${dateStr}">
        ${day}
      </button>
    `;
  }

  picker.innerHTML = `
    <div class="calendar-picker-top">
      <div class="calendar-nav">
        <button type="button" class="icon-btn" id="calPrevMonthBtn" title="이전 달">‹</button>
        <strong>${year}년 ${month + 1}월</strong>
        <button type="button" class="icon-btn" id="calNextMonthBtn" title="다음 달">›</button>
      </div>
      <div class="calendar-defaults">
        <span>기본 시간:</span>
        <input type="time" id="calDefaultStart" value="${escapeHtml(defaultStart)}" />
        <span>~</span>
        <input type="time" id="calDefaultEnd" value="${escapeHtml(defaultEnd)}" />
      </div>
    </div>
    <div class="calendar-weekdays">
      <span class="sun">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span class="sat">토</span>
    </div>
    <div class="calendar-days-grid">
      ${dayCells}
    </div>
    <div class="calendar-hint">💡 원하는 날짜를 클릭하거나 드래그(밀기)하면 아래 후보 목록에 자동으로 추가됩니다.</div>
  `;

  picker.querySelector('#calPrevMonthBtn').addEventListener('click', () => {
    if (state.calendar.month === 0) {
      state.calendar.year -= 1;
      state.calendar.month = 11;
    } else {
      state.calendar.month -= 1;
    }
    renderInlineCalendar();
  });

  picker.querySelector('#calNextMonthBtn').addEventListener('click', () => {
    if (state.calendar.month === 11) {
      state.calendar.year += 1;
      state.calendar.month = 0;
    } else {
      state.calendar.month += 1;
    }
    renderInlineCalendar();
  });

  picker.querySelector('#calDefaultStart').addEventListener('change', (e) => {
    state.calendar.defaultStart = e.target.value || '18:00';
  });
  picker.querySelector('#calDefaultEnd').addEventListener('change', (e) => {
    state.calendar.defaultEnd = e.target.value || '20:00';
  });

  // 클릭 및 드래그(PC 마우스 + 모바일 터치)로 날짜 후보 추가
  const daysGrid = picker.querySelector('.calendar-days-grid');
  const dayButtons = Array.from(picker.querySelectorAll('[data-cal-date]'));
  let dragStartDate = null;
  let dragEndDate = null;
  let isDragging = false;

  const getRangeDates = (startStr, endStr) => {
    const minStr = startStr <= endStr ? startStr : endStr;
    const maxStr = startStr <= endStr ? endStr : startStr;
    return dayButtons
      .map((b) => b.dataset.calDate)
      .filter((d) => d >= minStr && d <= maxStr);
  };

  const updateDragHighlight = () => {
    if (!isDragging || !dragStartDate || !dragEndDate) {
      dayButtons.forEach((b) => b.classList.remove('drag-selecting'));
      return;
    }
    const minStr = dragStartDate <= dragEndDate ? dragStartDate : dragEndDate;
    const maxStr = dragStartDate <= dragEndDate ? dragEndDate : dragStartDate;
    dayButtons.forEach((b) => {
      const d = b.dataset.calDate;
      b.classList.toggle('drag-selecting', d >= minStr && d <= maxStr);
    });
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;
    if (e.cancelable) e.preventDefault();
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const btn = target ? target.closest('[data-cal-date]') : null;
    if (btn && daysGrid.contains(btn) && btn.dataset.calDate !== dragEndDate) {
      dragEndDate = btn.dataset.calDate;
      updateDragHighlight();
    }
  };

  const finishDrag = (applySelection) => {
    if (!isDragging) return;
    const startStr = dragStartDate;
    const endStr = dragEndDate;
    isDragging = false;
    dragStartDate = null;
    dragEndDate = null;
    daysGrid.classList.remove('is-dragging');
    updateDragHighlight();
    window.removeEventListener('pointermove', handlePointerMove);
    window.removeEventListener('pointerup', handlePointerUp);
    window.removeEventListener('pointercancel', handlePointerCancel);

    if (applySelection && startStr && endStr) {
      const dates = getRangeDates(startStr, endStr);
      addDateOptionsFromCalendar(dates);
    }
  };

  const handlePointerUp = () => finishDrag(true);
  const handlePointerCancel = () => finishDrag(false);

  dayButtons.forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      isDragging = true;
      dragStartDate = btn.dataset.calDate;
      dragEndDate = btn.dataset.calDate;
      daysGrid.classList.add('is-dragging');
      updateDragHighlight();
      window.addEventListener('pointermove', handlePointerMove, { passive: false });
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerCancel);
    });

    // 키보드 접근성 유지 (Enter/Space)
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        addDateOptionsFromCalendar([btn.dataset.calDate]);
      }
    });
  });
}

function addDateOptionsFromCalendar(dateList) {
  const dates = Array.isArray(dateList) ? dateList : [dateList];
  if (!dates.length) return;

  const startTime = state.calendar.defaultStart || '18:00';
  const endTime = state.calendar.defaultEnd || '20:00';
  const addedDates = [];

  for (const dateStr of dates) {
    const rows = Array.from(document.querySelectorAll('#optionRowsContainer .option-input-row'));
    const isDuplicate = rows.some(
      (r) =>
        r.querySelector('.opt-date').value === dateStr &&
        r.querySelector('.opt-start').value === startTime &&
        r.querySelector('.opt-end').value === endTime
    );
    if (isDuplicate) continue;

    const parsed = parseDateParts(dateStr);
    const label = `${parsed.weekday}요일 ${startTime >= '18:00' ? '야간' : startTime < '12:00' ? '오전' : '오후'}`;

    const emptyRow = rows.find((r) => !r.querySelector('.opt-date').value);
    if (emptyRow) {
      emptyRow.querySelector('.opt-date').value = dateStr;
      emptyRow.querySelector('.opt-start').value = startTime;
      emptyRow.querySelector('.opt-end').value = endTime;
      if (!emptyRow.querySelector('.opt-label').value) {
        emptyRow.querySelector('.opt-label').value = label;
      }
    } else {
      appendOptionRow(dateStr, startTime, endTime, label, null, true);
    }
    addedDates.push(dateStr);
  }

  renderInlineCalendar();

  if (addedDates.length === 0) {
    if (dates.length === 1) {
      showToast(`${formatShortDate(dates[0])} ${startTime}~${endTime} 후보는 이미 추가되어 있습니다.`);
    } else {
      showToast('선택한 날짜는 이미 모두 추가되어 있습니다.');
    }
  } else if (addedDates.length === 1) {
    showToast(`${formatShortDate(addedDates[0])} 후보가 추가되었습니다.`);
  } else {
    showToast(
      `${formatShortDate(addedDates[0])} ~ ${formatShortDate(addedDates[addedDates.length - 1])} (${addedDates.length}건) 후보가 추가되었습니다.`
    );
  }
}

function appendOptionRow(dateVal = '', startVal = '18:00', endVal = '20:00', labelVal = '', optId = null, skipCalendarRender = false) {
  const rowsWrap = document.getElementById('optionRowsContainer');
  const row = document.createElement('div');
  row.className = 'option-input-row';
  if (optId) {
    row.dataset.optId = String(optId);
  }
  row.innerHTML = `
    <input type="date" class="opt-date" value="${escapeHtml(dateVal)}" required />
    <input type="time" class="opt-start" value="${escapeHtml(startVal)}" required />
    <input type="time" class="opt-end" value="${escapeHtml(endVal)}" required />
    <input type="text" class="opt-label" value="${escapeHtml(labelVal)}" placeholder="메모 (예: 야간)" />
    <button type="button" class="icon-btn" title="삭제">✕</button>
  `;
  row.querySelector('.opt-date').addEventListener('change', () => {
    if (!document.getElementById('inlineCalendarPicker').classList.contains('hidden')) {
      renderInlineCalendar();
    }
  });
  row.querySelector('button').addEventListener('click', () => {
    if (rowsWrap.children.length > 1) {
      row.remove();
      if (!document.getElementById('inlineCalendarPicker').classList.contains('hidden')) {
        renderInlineCalendar();
      }
    }
  });
  rowsWrap.appendChild(row);
  if (!skipCalendarRender && !document.getElementById('inlineCalendarPicker').classList.contains('hidden')) {
    renderInlineCalendar();
  }
}

async function handleScheduleSubmit(e) {
  e.preventDefault();
  const editId = document.getElementById('schedEditId')?.value;
  const isEdit = Boolean(editId);

  const options = Array.from(document.querySelectorAll('#optionRowsContainer .option-input-row')).map((row) => ({
    id: row.dataset.optId ? Number(row.dataset.optId) : undefined,
    event_date: row.querySelector('.opt-date').value,
    start_time: row.querySelector('.opt-start').value,
    end_time: row.querySelector('.opt-end').value,
    label: row.querySelector('.opt-label').value
  }));

  const payload = {
    title: document.getElementById('schedTitle').value,
    activity_type: document.getElementById('schedType').value,
    venue_id: document.getElementById('schedVenue').value || null,
    deadline: document.getElementById('schedDeadline').value,
    description: document.getElementById('schedDesc').value,
    created_by: state.profile.name ? `${state.profile.name}${state.profile.department ? ` (${state.profile.department})` : ''}` : '운영진',
    options
  };

  const url = isEdit ? `/api/schedules/${editId}` : '/api/schedules';
  const method = isEdit ? 'PUT' : 'POST';

  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showToast(err.error || (isEdit ? '일정 수정에 실패했습니다.' : '일정 생성 실패'), true);
    return;
  }

  const data = await res.json();
  state.schedules = data.schedules;
  closeModal('scheduleModal');
  renderSchedulesSection();
  showToast(isEdit ? '일정 투표가 수정되었습니다!' : '새 일정 투표가 등록되었습니다!');
}

function openVenueModal(venue) {
  document.getElementById('venueModalTitle').textContent = venue ? '활동 장소 정보 수정' : '새 활동 장소 등록';
  document.getElementById('venueEditId').value = venue ? venue.id : '';
  document.getElementById('vName').value = venue?.name || '';
  document.getElementById('vCategory').value = venue?.category || '야외 풋살장';
  document.getElementById('vAddress').value = venue?.address || '';
  document.getElementById('vDetailAddress').value = venue?.detail_address || '';
  document.getElementById('vSummary').value = venue?.summary || '';
  document.getElementById('vDescription').value = venue?.description || '';
  document.getElementById('vTransit').value = venue?.transit_info || '';
  document.getElementById('vParking').value = venue?.parking_info || '';
  document.getElementById('vFacilities').value = Array.isArray(venue?.facilities) ? venue.facilities.join(', ') : '';
  document.getElementById('vNotice').value = venue?.notice || '';
  document.getElementById('vContact').value = venue?.contact || '';
  document.getElementById('venueModal').classList.remove('hidden');
}

async function handleVenueSubmit(e) {
  e.preventDefault();
  const editId = document.getElementById('venueEditId').value;
  const facilities = document.getElementById('vFacilities').value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const payload = {
    name: document.getElementById('vName').value,
    category: document.getElementById('vCategory').value,
    address: document.getElementById('vAddress').value,
    detail_address: document.getElementById('vDetailAddress').value,
    summary: document.getElementById('vSummary').value,
    description: document.getElementById('vDescription').value,
    transit_info: document.getElementById('vTransit').value,
    parking_info: document.getElementById('vParking').value,
    facilities,
    notice: document.getElementById('vNotice').value,
    contact: document.getElementById('vContact').value
  };

  const url = editId ? `/api/venues/${editId}` : '/api/venues';
  const method = editId ? 'PUT' : 'POST';
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showToast(err.error || '장소 저장 실패', true);
    return;
  }

  const data = await res.json();
  state.venues = data.venues;
  state.selectedVenueId = data.venue.id;
  state.selectedPhotoId = null;
  closeModal('venueModal');
  renderVenuesSection();
  showToast(editId ? '활동 장소 정보가 수정되었습니다.' : '새 활동 장소가 등록되었습니다. 사진을 업로드해 보세요!');
}

function openConfirmModal(scheduleId) {
  const schedule = state.schedules.find((s) => s.id === scheduleId);
  if (!schedule) return;

  const MAX_CONFIRM = 3;
  const initialConfirmed = getConfirmedOptionIds(schedule).slice(0, MAX_CONFIRM);
  const selectedIds = new Set(initialConfirmed);
  const sortedOpts = getSortedScheduleOptions(schedule);
  const isOpen = schedule.status === 'open';

  const body = document.getElementById('confirmModalBody');
  const renderConfirmBody = () => {
    body.innerHTML = `
      <p class="help-text">
        <strong>${escapeHtml(schedule.title)}</strong>의 확정 일시를 선택해 주세요.
        <span style="color:var(--primary);font-weight:700;">(최대 ${MAX_CONFIRM}개 선택 가능 · 현재 ${selectedIds.size}/${MAX_CONFIRM}개)</span>
      </p>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
        ${sortedOpts.map((opt) => {
          const isPicked = selectedIds.has(opt.id);
          return `
            <button type="button" class="btn ${isPicked ? 'btn-primary' : 'btn-outline'}" style="justify-content:space-between;width:100%;" data-toggle-confirm="${opt.id}">
              <span>${isPicked ? '✓ ' : ''}${escapeHtml(formatShortDate(opt.event_date))} ${escapeHtml(opt.start_time)}~${escapeHtml(opt.end_time)}${opt.label ? ` (${escapeHtml(opt.label)})` : ''}</span>
              <strong style="color:${isPicked ? '#ffffff' : 'var(--primary)'};">참석 ${opt.counts.attending}명</strong>
            </button>
          `;
        }).join('')}
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${isOpen ? `
          <button type="button" class="btn btn-primary" style="width:100%;" id="submitConfirmKeepOpenBtn" ${selectedIds.size === 0 && initialConfirmed.length === 0 ? 'disabled' : ''}>
            ${selectedIds.size > 0 ? `✓ 일정 확정 저장 (${selectedIds.size}개 · 투표 계속 진행)` : '일정 확정 모두 해제 (투표 계속 진행)'}
          </button>
          <button type="button" class="btn btn-outline" style="width:100%;" id="submitConfirmAndCloseBtn" ${selectedIds.size === 0 ? 'disabled' : ''}>
            ✓ 선택한 일정 확정 후 투표 종료 (${selectedIds.size}개)
          </button>
        ` : `
          <button type="button" class="btn btn-primary" style="width:100%;" id="submitConfirmAndCloseBtn" ${selectedIds.size === 0 ? 'disabled' : ''}>
            ✓ 확정 일정 저장 (${selectedIds.size}개)
          </button>
        `}
      </div>
    `;

    body.querySelectorAll('[data-toggle-confirm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const optId = Number(btn.dataset.toggleConfirm);
        if (selectedIds.has(optId)) {
          selectedIds.delete(optId);
        } else {
          if (selectedIds.size >= MAX_CONFIRM) {
            showToast(`일정 확정은 최대 ${MAX_CONFIRM}개까지 선택할 수 있습니다.`, true);
            return;
          }
          selectedIds.add(optId);
        }
        renderConfirmBody();
      });
    });

    const keepOpenBtn = body.querySelector('#submitConfirmKeepOpenBtn');
    if (keepOpenBtn) {
      keepOpenBtn.addEventListener('click', () => {
        changeScheduleStatus(scheduleId, 'open', Array.from(selectedIds));
      });
    }

    const confirmCloseBtn = body.querySelector('#submitConfirmAndCloseBtn');
    if (confirmCloseBtn) {
      confirmCloseBtn.addEventListener('click', () => {
        if (selectedIds.size === 0) {
          showToast('확정할 일정을 최소 1개 이상 선택해 주세요.', true);
          return;
        }
        changeScheduleStatus(scheduleId, 'confirmed', Array.from(selectedIds));
      });
    }
  };

  renderConfirmBody();
  document.getElementById('confirmModal').classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

// ===== 유틸리티 =====
function parseDateParts(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return {
    month: m || 1,
    day: d || 1,
    weekday: WEEKDAYS[dt.getDay()] || ''
  };
}

function formatShortDate(dateStr) {
  const p = parseDateParts(dateStr);
  return `${p.month}/${p.day}(${p.weekday})`;
}

function formatDateOffset(base, days) {
  const dt = new Date(base);
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function statusToKorean(status) {
  if (status === 'attending') return '참석';
  if (status === 'maybe') return '미정';
  if (status === 'absent') return '불참';
  return '투표 취소';
}

function escapeHtml(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}


function showToast(msg, isError = false) {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = 'toast' + (isError ? ' error' : '');
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3200);
}

// ===== 용품 구입 (Orders) 관련 로직 =====
function syncApplicantInputs() {
  const nameInput = document.getElementById('orderApplicantName');
  const idInput = document.getElementById('orderApplicantId');
  if (nameInput) nameInput.value = state.profile.name || '';
  if (idInput) idInput.value = state.profile.employee_id || '';
}

function bindOrdersEvents() {
  // 1. 유니폼 뷰 탭 전환 (디자인 vs 사이즈표)
  let activeUniformView = 'design';
  const updateUniformView = (view) => {
    activeUniformView = view;
    document.querySelectorAll('.uniform-tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.uniformView === view);
    });
    const designPanel = document.getElementById('uniformDesignView');
    const sizePanel = document.getElementById('uniformSizeView');
    if (designPanel && sizePanel) {
      designPanel.classList.toggle('hidden', view !== 'design');
      sizePanel.classList.toggle('hidden', view !== 'size');
    }
  };

  document.querySelectorAll('.uniform-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => updateUniformView(btn.dataset.uniformView));
  });

  // 유니폼 크게보기 모달
  const openUniformPreview = () => {
    const img = document.getElementById('lightboxImg');
    const cap = document.getElementById('lightboxCaption');
    const modal = document.getElementById('lightboxModal');
    if (img && modal) {
      if (activeUniformView === 'size') {
        img.src = '/assets/uniform_size_chart.png';
        if (cap) cap.textContent = '📏 FC HANKOOK 공식 유니폼 상의 실측 사이즈표 (단위: cm)';
      } else {
        img.src = '/assets/uniform_sample.png?v=2';
        if (cap) cap.textContent = '👕 FC HANKOOK 공식 어센틱 유니폼 (마킹: 비고란 기재)';
      }
      modal.classList.remove('hidden');
    }
  };
  window.openUniformPreviewModal = openUniformPreview;

  // 실측 사이즈표 바로보기
  const openSizeChartDirect = () => {
    updateUniformView('size');
    const img = document.getElementById('lightboxImg');
    const cap = document.getElementById('lightboxCaption');
    const modal = document.getElementById('lightboxModal');
    if (img && modal) {
      img.src = '/assets/uniform_size_chart.png';
      if (cap) cap.textContent = '📏 FC HANKOOK 공식 유니폼 상의 실측 사이즈표 (단위: cm)';
      modal.classList.remove('hidden');
    }
  };
  window.openSizeChartModal = openSizeChartDirect;

  document.getElementById('openUniformZoomBtn')?.addEventListener('click', openUniformPreview);
  document.getElementById('uniformImgContainer')?.addEventListener('click', openUniformPreview);
  document.getElementById('uniformSizeImgContainer')?.addEventListener('click', openUniformPreview);
  document.getElementById('openSizeChartLink')?.addEventListener('click', openSizeChartDirect);
  document.getElementById('copyUniformAccountBtn')?.addEventListener('click', async () => {
    const accountText = '국민은행 592202-01-794326 김형석';
    try {
      await navigator.clipboard.writeText(accountText);
      showToast('입금 계좌가 복사되었습니다.');
    } catch (_err) {
      showToast(accountText);
    }
  });

  // 2. 사이즈 셀렉트 변경 시 기타 입력창 토글
  const sizeSelect = document.getElementById('orderSizeSelect');
  const customGroup = document.getElementById('orderCustomSizeGroup');
  const customInput = document.getElementById('orderCustomSizeInput');

  if (sizeSelect) {
    sizeSelect.addEventListener('change', () => {
      if (sizeSelect.value === '기타') {
        customGroup?.classList.remove('hidden');
        customInput?.focus();
      } else {
        customGroup?.classList.add('hidden');
        if (customInput) customInput.value = '';
      }
    });
  }

  // 3. 아이템 유형 라디오 변경 시 시각 효과 및 유니폼 미리보기 토글
  document.querySelectorAll('input[name="orderItemType"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      document.querySelectorAll('.item-type-pill').forEach((pill) => {
        const r = pill.querySelector('input[type="radio"]');
        pill.classList.toggle('active', r && r.checked);
      });
      const previewBox = document.getElementById('uniformPreviewBox');
      if (previewBox) {
        const isUniform = document.querySelector('input[name="orderItemType"]:checked')?.value === '유니폼 구입';
        previewBox.classList.toggle('hidden', !isUniform);
      }
    });
  });

  // 4. 내 신청 / 전체 내역 필터 전환
  document.getElementById('ordersFilterToggle')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-order-view]');
    if (!btn) return;
    document.querySelectorAll('[data-order-view]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.orderView = btn.dataset.orderView;
    renderOrdersSection();
  });

  // 5. 주문 폼 제출
  document.getElementById('orderForm')?.addEventListener('submit', handleOrderSubmit);
  document.getElementById('orderEditForm')?.addEventListener('submit', handleOrderEditSubmit);
  document.getElementById('exportOrdersExcelBtn')?.addEventListener('click', exportOrdersToExcel);
}

function exportOrdersToExcel() {
  const orders = state.orders || [];
  const isMine = state.orderView === 'mine';
  const targetOrders = isMine
    ? orders.filter((o) => String(o.employee_id) === String(state.profile.employee_id))
    : orders;

  if (targetOrders.length === 0) {
    showToast('다운로드할 신청 내역이 없습니다.', true);
    return;
  }

  const escapeCsv = (val) => {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = ['번호', '신청 항목', '수량', '사이즈', '신청자', '사번', '유니폼 마킹 / 옵션', '상태'];
  const rows = targetOrders.map((o, idx) => [
    idx + 1,
    o.item_type || '',
    o.quantity || 1,
    o.size || '',
    o.name || '',
    o.employee_id || '',
    o.notes || '',
    o.status === '수령완료' ? '수령완료' : '신청접수'
  ]);

  const csvContent =
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');

  const now = new Date();
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const fileName = isMine
    ? `FC한국_내용품신청현황_${ymd}.csv`
    : `FC한국_용품신청현황_${ymd}.csv`;

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showToast(`📥 ${fileName} (${targetOrders.length}건) 다운로드가 시작되었습니다.`);
}

async function handleOrderSubmit(e) {
  e.preventDefault();
  const itemTypeEl = document.querySelector('input[name="orderItemType"]:checked');
  const itemType = itemTypeEl ? itemTypeEl.value : '';
  const quantity = parseInt(document.getElementById('orderQuantity').value, 10);
  const sizeSelect = document.getElementById('orderSizeSelect').value;
  const sleeveSelect = document.getElementById('orderSleeveSelect')?.value || '';
  const jerseySelect = document.getElementById('orderJerseySelect')?.value || '';
  const customSize = document.getElementById('orderCustomSizeInput')?.value.trim() || '';
  const name = state.profile.name || document.getElementById('orderApplicantName').value.trim();
  const employeeId = state.profile.employee_id || document.getElementById('orderApplicantId').value.trim();
  const rawNotes = document.getElementById('orderNotesInput')?.value.trim() || '';
  const metaParts = [];
  if (sleeveSelect) metaParts.push(`[${sleeveSelect}]`);
  if (jerseySelect) metaParts.push(`[등번호: ${jerseySelect}번]`);
  if (rawNotes) metaParts.push(rawNotes);
  const notes = metaParts.join(' ');

  if (!itemType) {
    showToast('신청 아이템 유형을 선택해 주세요.', true);
    return;
  }
  if (isNaN(quantity) || quantity < 1) {
    showToast('수량을 1개 이상 입력해 주세요.', true);
    return;
  }
  if (!sizeSelect) {
    showToast('사이즈를 선택해 주세요.', true);
    document.getElementById('orderSizeSelect').focus();
    return;
  }
  let finalSize = sizeSelect;
  if (sizeSelect === '기타') {
    if (!customSize) {
      showToast('기타 사이즈 규격을 직접 입력해 주세요.', true);
      document.getElementById('orderCustomSizeInput')?.focus();
      return;
    }
    finalSize = '기타 (' + customSize + ')';
  }
  if (!name || !employeeId) {
    showToast('신청자 정보(이름, 사번)가 필요합니다. 다시 로그인해 주세요.', true);
    return;
  }

  const submitBtn = document.getElementById('orderSubmitBtn');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        item_type: itemType,
        quantity,
        size: finalSize,
        name,
        employee_id: employeeId,
        notes
      })
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || '신청 접수에 실패했습니다.');
    }

    showToast('🛍️ [' + itemType + '] 신청이 성공적으로 접수되었습니다!');

    // 폼 입력 리셋 (이름, 사번은 유지)
    document.getElementById('orderQuantity').value = '1';
    document.getElementById('orderSizeSelect').value = '';
    if (document.getElementById('orderSleeveSelect')) document.getElementById('orderSleeveSelect').value = '';
    if (document.getElementById('orderJerseySelect')) document.getElementById('orderJerseySelect').value = '';
    document.getElementById('orderCustomSizeGroup')?.classList.add('hidden');
    if (document.getElementById('orderCustomSizeInput')) document.getElementById('orderCustomSizeInput').value = '';
    if (document.getElementById('orderNotesInput')) document.getElementById('orderNotesInput').value = '';
    syncApplicantInputs();

    // 상태 재조회
    const ordersRes = await fetch('/api/orders');
    if (ordersRes.ok) {
      state.orders = await ordersRes.json();
      renderOrdersSection();
    }
  } catch (err) {
    showToast(err.message, true);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

function renderOrdersSection() {
  syncApplicantInputs();
  populateAvailableJerseySelect();
  const orders = state.orders || [];

  // 1. KPI 지표 렌더링
  const kpiContainer = document.getElementById('ordersKpiGrid');
  if (kpiContainer) {
    const totalCount = orders.length;
    const uniformCount = orders.filter((o) => o.item_type === '유니폼 구입').length;
    const vipCount = orders.filter((o) => o.item_type === '우수회원 신청').length;
    const gearCount = orders.filter((o) => o.item_type === '축구 용품 신청').length;

    kpiContainer.innerHTML = [
      '<div class="order-kpi-card">',
      '  <div class="order-kpi-header"><span>총 신청 접수</span><span>📦</span></div>',
      '  <div class="order-kpi-value">' + totalCount + '건</div>',
      '</div>',
      '<div class="order-kpi-card">',
      '  <div class="order-kpi-header"><span>유니폼 구입</span><span>👕</span></div>',
      '  <div class="order-kpi-value">' + uniformCount + '건</div>',
      '</div>',
      '<div class="order-kpi-card">',
      '  <div class="order-kpi-header"><span>우수회원 신청</span><span>⭐</span></div>',
      '  <div class="order-kpi-value">' + vipCount + '건</div>',
      '</div>',
      '<div class="order-kpi-card">',
      '  <div class="order-kpi-header"><span>축구 용품</span><span>⚽</span></div>',
      '  <div class="order-kpi-value">' + gearCount + '건</div>',
      '</div>'
    ].join('');
  }

  // 2. 목록 필터링
  const isMine = state.orderView === 'mine';
  const filteredOrders = isMine
    ? orders.filter((o) => String(o.employee_id) === String(state.profile.employee_id))
    : orders;

  const countBadge = document.getElementById('ordersCountBadge');
  if (countBadge) {
    countBadge.textContent = filteredOrders.length + '건';
  }

  const wrapper = document.getElementById('ordersTableWrapper');
  if (!wrapper) return;

  if (filteredOrders.length === 0) {
    wrapper.innerHTML = [
      '<div class="empty-state" style="padding: 40px 16px;">',
      '  <span class="empty-icon">🛍️</span>',
      '  <p>' + (isMine ? '내가 신청한 용품 내역이 없습니다.' : '아직 접수된 용품 신청 내역이 없습니다.') + '</p>',
      '  <span class="voter-dept">좌측의 신청서를 작성하여 필요한 용품 및 유니폼을 신청해 보세요.</span>',
      '</div>'
    ].join('');
    return;
  }

  const rows = filteredOrders.map((order) => {
    const isMyOrder = String(order.employee_id) === String(state.profile.employee_id);
    let typeBadgeClass = 'order-badge-uniform';
    let typeIcon = '👕';
    let typeBadgeAttrs = 'onclick="openUniformPreviewModal()" title="유니폼 디자인 미리보기 (클릭)"';
    if (order.item_type === '우수회원 신청') {
      typeBadgeClass = 'order-badge-vip';
      typeIcon = '⭐';
      typeBadgeAttrs = '';
    } else if (order.item_type === '축구 용품 신청') {
      typeBadgeClass = 'order-badge-gear';
      typeIcon = '⚽';
      typeBadgeAttrs = '';
    }

    const notesHtml = order.notes
      ? ('<span class="order-notes-highlight">' + escapeHtml(order.notes) + '</span>')
      : '<span style="color:var(--text-light);">-</span>';

    const safeItemType = escapeHtml(order.item_type).replace(/'/g, "\'");
    const currentStatus = order.status === '수령완료' ? '수령완료' : '신청접수';
    const statusSelectHtml =
      '<select class="order-status-select ' + (currentStatus === '수령완료' ? 'is-completed' : 'is-received') + '" onchange="handleChangeOrderStatus(' + order.id + ', this.value)" title="신청 상태 변경">' +
      '  <option value="신청접수"' + (currentStatus === '신청접수' ? ' selected' : '') + '>신청접수</option>' +
      '  <option value="수령완료"' + (currentStatus === '수령완료' ? ' selected' : '') + '>수령완료</option>' +
      '</select>';
    const editBtnHtml =
      '<button type="button" class="btn btn-xs btn-outline" onclick="openOrderEditModal(' + order.id + ')">수정</button>';
    const deleteBtnHtml =
      '<button type="button" class="btn btn-xs btn-outline" style="color:var(--danger); border-color:var(--danger);" onclick="handleDeleteOrder(' + order.id + ', \'' + safeItemType + '\')">삭제</button>';
    const manageHtml = '<div class="order-status-actions">' + editBtnHtml + deleteBtnHtml + '</div>';

    return [
      '<tr>',
      '  <td><span class="badge ' + typeBadgeClass + '" ' + typeBadgeAttrs + '>' + typeIcon + ' ' + escapeHtml(order.item_type) + (order.item_type === '유니폼 구입' ? ' 🔍' : '') + '</span></td>',
      '  <td><strong>' + order.quantity + '개</strong></td>',
      '  <td><span class="order-size-badge" onclick="openSizeChartModal()" style="cursor:pointer;" title="실측 사이즈표 보기">' + escapeHtml(order.size) + '</span></td>',
      '  <td><strong>' + escapeHtml(order.name) + '</strong> <small class="voter-dept">(' + escapeHtml(order.employee_id) + ')' + (isMyOrder ? ' [나]' : '') + '</small></td>',
      '  <td class="order-notes-cell">' + notesHtml + '</td>',
      '  <td style="text-align:center;">' + statusSelectHtml + '</td>',
      '  <td class="order-action-cell">' + manageHtml + '</td>',
      '</tr>'
    ].join('');
  }).join('');

  wrapper.innerHTML = [
    '<table class="orders-table">',
    '  <thead>',
    '    <tr>',
    '      <th>신청 항목</th>',
    '      <th>수량</th>',
    '      <th>사이즈</th>',
    '      <th>신청자</th>',
    '      <th>유니폼 마킹 / 옵션</th>',
    '      <th style="text-align:center;">상태</th>',
    '      <th style="text-align:right;">관리</th>',
    '    </tr>',
    '  </thead>',
    '  <tbody>',
    rows,
    '  </tbody>',
    '</table>'
  ].join('');
}

window.handleChangeOrderStatus = async function(id, status) {
  try {
    const res = await fetch('/api/orders/' + id + '/status', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || '상태 변경에 실패했습니다.');
    }
    const ordersRes = await fetch('/api/orders');
    if (ordersRes.ok) {
      state.orders = await ordersRes.json();
      renderOrdersSection();
    }
    showToast('상태가 [' + status + '](으)로 변경되었습니다.');
  } catch (err) {
    showToast(err.message, true);
    renderOrdersSection();
  }
};

window.openOrderEditModal = function(id) {
  const order = (state.orders || []).find((o) => Number(o.id) === Number(id));
  if (!order) return;
  document.getElementById('editOrderId').value = order.id;
  document.getElementById('editOrderItemType').value = order.item_type || '유니폼 구입';
  document.getElementById('editOrderQuantity').value = order.quantity || 1;
  document.getElementById('editOrderSize').value = order.size || '';
  document.getElementById('editOrderStatus').value = order.status === '수령완료' ? '수령완료' : '신청접수';
  document.getElementById('editOrderNotes').value = order.notes || '';
  document.getElementById('orderEditModal').classList.remove('hidden');
};

async function handleOrderEditSubmit(e) {
  e.preventDefault();
  const id = Number(document.getElementById('editOrderId').value);
  const item_type = document.getElementById('editOrderItemType').value;
  const quantity = parseInt(document.getElementById('editOrderQuantity').value, 10);
  const size = document.getElementById('editOrderSize').value.trim();
  const status = document.getElementById('editOrderStatus').value;
  const notes = document.getElementById('editOrderNotes').value.trim();

  if (!id || !size || isNaN(quantity) || quantity < 1) {
    showToast('수량과 사이즈를 올바르게 입력해 주세요.', true);
    return;
  }

  try {
    const res = await fetch('/api/orders/' + id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_type, quantity, size, status, notes })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || '신청 내역 수정에 실패했습니다.');
    }
    const ordersRes = await fetch('/api/orders');
    if (ordersRes.ok) {
      state.orders = await ordersRes.json();
      renderOrdersSection();
    }
    closeModal('orderEditModal');
    showToast('신청 내역이 수정되었습니다.');
  } catch (err) {
    showToast(err.message, true);
  }
}

window.handleDeleteOrder = async function(id, itemType) {
  if (!confirm('[' + itemType + '] 신청 내역을 삭제하시겠습니까?')) return;
  try {
    const res = await fetch('/api/orders/' + id, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || '신청 내역 삭제에 실패했습니다.');
    }
    const ordersRes = await fetch('/api/orders');
    if (ordersRes.ok) {
      state.orders = await ordersRes.json();
      renderOrdersSection();
    }
    showToast('신청 내역이 삭제되었습니다.');
  } catch (err) {
    showToast(err.message, true);
  }
};

window.handleCancelOrder = async function(id, itemType) {
  if (!confirm('[' + itemType + '] 신청을 취소하시겠습니까?')) return;
  try {
    const res = await fetch('/api/orders/' + id, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employee_id: state.profile.employee_id })
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || '신청 취소에 실패했습니다.');
    }
    showToast('용품 신청이 정상적으로 취소되었습니다.');
    const ordersRes = await fetch('/api/orders');
    if (ordersRes.ok) {
      state.orders = await ordersRes.json();
      renderOrdersSection();
    }
  } catch (err) {
    showToast(err.message, true);
  }
};
