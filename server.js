const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3100;

// 업로드 폴더 생성 (Vercel 서버리스 환경에서는 /tmp/uploads 사용)
const uploadDir = process.env.VERCEL ? path.join('/tmp', 'uploads') : path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
    try {
        fs.mkdirSync(uploadDir, { recursive: true });
    } catch (e) {}
}

// CORS 및 JSON 파싱
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(200);
    next();
});
app.use(express.json({ limit: '2mb' }));

// 서버리스 요청 시 API 호출에 대해서만 DB 초기화 자동 보장 미들웨어
let dbInitialized = false;
app.use('/api', async (req, res, next) => {
    if (!dbInitialized) {
        try {
            await db.initDatabase();
            dbInitialized = true;
        } catch (err) {
            console.error('[FATAL] 데이터베이스 초기화 실패:', err);
            return res.status(503).json({
                error: '데이터베이스 연결 실패. Vercel 환경 변수(DATABASE_URL) 설정을 확인해 주세요.',
                details: err.message
            });
        }
    }
    next();
});

// 카카오톡/문자 등 모바일 공유 시 절대 URL 기반 OG 썸네일 태그 주입
const indexHtmlPath = path.join(__dirname, 'public', 'index.html');
function sendIndexWithAbsoluteOg(req, res) {
    try {
        const rawProto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
        const host = (req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
        let html = fs.readFileSync(indexHtmlPath, 'utf8');
        if (host) {
            const origin = `${rawProto}://${host}`;
            html = html
                .replace(/content="\/og-thumbnail\.jpg"/g, `content="${origin}/og-thumbnail.jpg"`)
                .replace(/property="og:url" content="\/"/g, `property="og:url" content="${origin}/"`);
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);
    } catch (err) {
        res.sendFile(indexHtmlPath);
    }
}

app.get(['/', '/index.html'], sendIndexWithAbsoluteOg);

// 정적 파일 서빙
app.use('/uploads', express.static(uploadDir));
app.use(express.static(path.join(__dirname, 'public')));

// Multer 이미지 업로드 설정
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        const safeExt = ALLOWED_EXT.has(ext) ? ext : '.png';
        cb(null, `venue-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${safeExt}`);
    }
});

const upload = multer({
    storage,
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (ALLOWED_MIME.has(file.mimetype) && ALLOWED_EXT.has(ext)) {
            cb(null, true);
        } else {
            cb(new Error('이미지 파일(JPG, PNG, WEBP, GIF)만 업로드할 수 있습니다.'));
        }
    },
    limits: { fileSize: 8 * 1024 * 1024 }
});

// 활동 장소 사진 영구 저장용 메모리 업로더 (Vercel 서버리스 /tmp 휘발 방지 → DB Data URL 저장)
const venuePhotoUpload = multer({
    storage: multer.memoryStorage(),
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (ALLOWED_MIME.has(file.mimetype) || (file.mimetype && file.mimetype.startsWith('image/') && ALLOWED_EXT.has(ext))) {
            cb(null, true);
        } else {
            cb(new Error('이미지 파일(JPG, PNG, WEBP, GIF)만 업로드할 수 있습니다.'));
        }
    },
    limits: { fileSize: 8 * 1024 * 1024 }
});

// ===== SSE 실시간 브로드캐스트 관리 =====
const sseClients = new Set();

function broadcastEvent(eventType, payload = {}) {
    const data = JSON.stringify({
        type: eventType,
        connectedClients: sseClients.size,
        timestamp: new Date().toISOString(),
        ...payload
    });
    for (const res of sseClients) {
        res.write(`event: ${eventType}\ndata: ${data}\n\n`);
    }
}

app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    sseClients.add(res);
    broadcastEvent('presence', { message: 'connected' });

    const heartbeat = setInterval(() => {
        res.write(': ping\n\n');
    }, 25000);

    req.on('close', () => {
        clearInterval(heartbeat);
        sseClients.delete(res);
        broadcastEvent('presence', { message: 'disconnected' });
    });
});

// ===== 전체 상태 조회 =====
app.get('/api/state', async (_req, res) => {
    try {
        const [schedules, venues, members, orders, formation] = await Promise.all([
            db.getAllSchedules(),
            db.getAllVenues(),
            db.getAllMembers(),
            db.getAllOrders(),
            db.getFormationState()
        ]);
        res.json({
            schedules,
            venues,
            members,
            orders,
            formation,
            connectedClients: sseClients.size,
            serverTime: new Date().toISOString()
        });
    } catch (err) {
        console.error('[ERROR] /api/state:', err);
        res.status(500).json({ error: '데이터 조회 중 오류가 발생했습니다.' });
    }
});

// ===== 일정 & 투표 API =====
app.get('/api/schedules', async (_req, res) => {
    try {
        const schedules = await db.getAllSchedules();
        res.json(schedules);
    } catch (err) {
        res.status(500).json({ error: '일정 목록을 불러오지 못했습니다.' });
    }
});

app.post('/api/schedules', async (req, res) => {
    try {
        const { title, activity_type, description, venue_id, deadline, created_by, options } = req.body;
        if (!title || !title.trim()) {
            return res.status(400).json({ error: '일정 제목을 입력해 주세요.' });
        }
        const validOptions = Array.isArray(options)
            ? options.filter((o) => o && o.event_date && o.start_time && o.end_time)
            : [];
        if (validOptions.length === 0) {
            return res.status(400).json({ error: '최소 1개 이상의 날짜/시간 후보를 추가해 주세요.' });
        }

        const scheduleId = await db.createSchedule({
            title: title.trim(),
            activity_type,
            description,
            venue_id: venue_id ? Number(venue_id) : null,
            deadline,
            created_by,
            options: validOptions
        });

        const schedules = await db.getAllSchedules();
        broadcastEvent('schedules_updated', { action: 'created', scheduleId });
        res.status(201).json({ scheduleId, schedules });
    } catch (err) {
        console.error('[ERROR] POST /api/schedules:', err);
        res.status(500).json({ error: '일정 생성에 실패했습니다.' });
    }
});

app.put('/api/schedules/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const { title, activity_type, description, venue_id, deadline, options } = req.body;
        if (!title || !title.trim()) {
            return res.status(400).json({ error: '일정 제목을 입력해 주세요.' });
        }
        const validOptions = Array.isArray(options)
            ? options.filter((o) => o && o.event_date && o.start_time && o.end_time)
            : [];
        if (validOptions.length === 0) {
            return res.status(400).json({ error: '최소 1개 이상의 날짜/시간 정보를 추가해 주세요.' });
        }

        await db.updateSchedule(id, {
            title: title.trim(),
            activity_type,
            description,
            venue_id: venue_id ? Number(venue_id) : null,
            deadline,
            options: validOptions
        });

        const schedules = await db.getAllSchedules();
        broadcastEvent('schedules_updated', { action: 'updated', scheduleId: id });
        res.json({ scheduleId: id, schedules });
    } catch (err) {
        console.error('[ERROR] PUT /api/schedules/:id:', err);
        res.status(500).json({ error: '일정 수정에 실패했습니다.' });
    }
});

app.patch('/api/schedules/:id/status', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const { status, confirmed_option_id, confirmed_option_ids } = req.body;
        if (!['open', 'confirmed', 'closed'].includes(status)) {
            return res.status(400).json({ error: '유효하지 않은 상태 값입니다.' });
        }

        const hasExplicitIds = confirmed_option_ids !== undefined || confirmed_option_id !== undefined;
        let ids;
        if (hasExplicitIds) {
            ids = [];
            if (Array.isArray(confirmed_option_ids)) {
                ids = Array.from(
                    new Set(confirmed_option_ids.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))
                );
            } else if (confirmed_option_id) {
                const single = Number(confirmed_option_id);
                if (Number.isInteger(single) && single > 0) ids = [single];
            }

            if (ids.length > 3) {
                return res.status(400).json({ error: '일정 확정은 최대 3개까지 선택할 수 있습니다.' });
            }
            if (status === 'confirmed' && ids.length === 0) {
                return res.status(400).json({ error: '확정할 일정을 최소 1개 이상 선택해 주세요.' });
            }
        }

        await db.updateScheduleStatus(id, status, ids);
        const schedules = await db.getAllSchedules();
        broadcastEvent('schedules_updated', { action: 'status_changed', scheduleId: id, status });
        res.json({ schedules });
    } catch (err) {
        res.status(500).json({ error: '일정 상태 변경에 실패했습니다.' });
    }
});

app.delete('/api/schedules/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        await db.deleteSchedule(id);
        const schedules = await db.getAllSchedules();
        broadcastEvent('schedules_updated', { action: 'deleted', scheduleId: id });
        res.json({ schedules });
    } catch (err) {
        res.status(500).json({ error: '일정 삭제에 실패했습니다.' });
    }
});

// ===== 회원 목록 API =====
app.get('/api/members', async (_req, res) => {
    try {
        const members = await db.getAllMembers();
        res.json(members);
    } catch (err) {
        console.error('[ERROR] GET /api/members:', err);
        res.status(500).json({ error: '회원 목록을 불러오지 못했습니다.' });
    }
});

app.post('/api/members', async (req, res) => {
    try {
        const { employee_id, name, jersey_number, uniform_size, shoe_size, department } = req.body;
        if (!employee_id || !String(employee_id).trim() || !name || !String(name).trim()) {
            return res.status(400).json({ error: '사번과 성명을 모두 입력해 주세요.' });
        }
        const member = await db.upsertMemberInfo({ employee_id, name, jersey_number, uniform_size, shoe_size, department });
        const members = await db.getAllMembers();
        broadcastEvent('members_updated', { action: 'upserted', employee_id: member.employee_id });
        res.status(201).json({ member, members });
    } catch (err) {
        console.error('[ERROR] POST /api/members:', err);
        res.status(500).json({ error: '회원 정보 저장 중 오류가 발생했습니다.' });
    }
});

app.put('/api/members/:employeeId', async (req, res) => {
    try {
        const employee_id = String(req.params.employeeId || '').trim();
        const { name, jersey_number, uniform_size, shoe_size, department } = req.body;
        if (!employee_id || !name || !String(name).trim()) {
            return res.status(400).json({ error: '사번과 성명을 모두 입력해 주세요.' });
        }
        const member = await db.upsertMemberInfo({ employee_id, name, jersey_number, uniform_size, shoe_size, department });
        const members = await db.getAllMembers();
        broadcastEvent('members_updated', { action: 'updated', employee_id });
        res.json({ member, members });
    } catch (err) {
        console.error('[ERROR] PUT /api/members/:employeeId:', err);
        res.status(500).json({ error: '회원 정보 수정 중 오류가 발생했습니다.' });
    }
});

app.delete('/api/members/:employeeId', async (req, res) => {
    try {
        const employeeId = String(req.params.employeeId || '').trim();
        if (!employeeId) return res.status(400).json({ error: '유효한 사번이 아닙니다.' });
        await db.deleteMemberInfo(employeeId);
        const members = await db.getAllMembers();
        broadcastEvent('members_updated', { action: 'deleted', employee_id: employeeId });
        res.json({ members });
    } catch (err) {
        console.error('[ERROR] DELETE /api/members/:employeeId:', err);
        res.status(500).json({ error: '회원 정보 삭제 중 오류가 발생했습니다.' });
    }
});

// ===== 로그인 (사번 + 이름 확인) API =====
app.post('/api/auth/login', async (req, res) => {
    try {
        const { employee_id, name, department } = req.body;
        if (!employee_id || !String(employee_id).trim() || !name || !String(name).trim()) {
            return res.status(400).json({ error: '사번과 이름을 모두 입력해 주세요.' });
        }
        const member = await db.loginMember({ employee_id, name, department });
        res.json({ member });
    } catch (err) {
        if (err.statusCode === 409) {
            return res.status(409).json({ error: err.message });
        }
        console.error('[ERROR] POST /api/auth/login:', err);
        res.status(500).json({ error: '로그인 처리 중 오류가 발생했습니다.' });
    }
});

app.post('/api/schedules/:id/vote-batch', async (req, res) => {
    try {
        const scheduleId = Number(req.params.id);
        const { employee_id, member_name, department, option_ids, comment } = req.body;
        if (!scheduleId || !employee_id || !String(employee_id).trim() || !member_name || !String(member_name).trim()) {
            return res.status(400).json({ error: '로그인된 사번과 이름 정보가 필요합니다.' });
        }
        if (!Array.isArray(option_ids)) {
            return res.status(400).json({ error: '선택한 일정 형식이 올바르지 않습니다.' });
        }

        // 사번과 이름이 등록 정보와 일치하는지 서버에서도 재검증
        const member = await db.loginMember({ employee_id, name: member_name, department });

        await db.replaceMemberScheduleVotes(scheduleId, {
            employeeId: member.employee_id,
            memberName: member.name,
            department: member.department,
            optionIds: option_ids,
            comment
        });
        const schedules = await db.getAllSchedules();
        broadcastEvent('vote_updated', {
            scheduleId,
            employeeId: member.employee_id,
            memberName: member.name,
            status: option_ids.length > 0 ? 'attending' : 'cancelled'
        });
        res.json({ schedules });
    } catch (err) {
        if (err.statusCode === 409) {
            return res.status(409).json({ error: err.message });
        }
        console.error('[ERROR] POST /api/schedules/:id/vote-batch:', err);
        res.status(500).json({ error: '투표 저장에 실패했습니다.' });
    }
});

app.post('/api/votes', async (req, res) => {
    try {
        const { schedule_id, option_id, member_name, department, status, comment } = req.body;
        if (!schedule_id || !option_id || !member_name || !member_name.trim()) {
            return res.status(400).json({ error: '회원 이름과 투표 대상 일정을 확인해 주세요.' });
        }
        if (!['attending', 'maybe', 'absent'].includes(status)) {
            return res.status(400).json({ error: '유효하지 않은 투표 상태입니다.' });
        }

        await db.upsertVote({
            schedule_id: Number(schedule_id),
            option_id: Number(option_id),
            member_name,
            department,
            status,
            comment
        });

        const schedules = await db.getAllSchedules();
        broadcastEvent('vote_updated', {
            scheduleId: Number(schedule_id),
            optionId: Number(option_id),
            memberName: member_name.trim(),
            status
        });
        res.json({ schedules });
    } catch (err) {
        console.error('[ERROR] POST /api/votes:', err);
        res.status(500).json({ error: '투표 저장에 실패했습니다.' });
    }
});

app.delete('/api/votes', async (req, res) => {
    try {
        const { option_id, member_name } = req.body;
        if (!option_id || !member_name || !member_name.trim()) {
            return res.status(400).json({ error: '취소할 투표 정보가 부족합니다.' });
        }
        await db.deleteVote(Number(option_id), member_name);
        const schedules = await db.getAllSchedules();
        broadcastEvent('vote_updated', {
            optionId: Number(option_id),
            memberName: member_name.trim(),
            status: 'cancelled'
        });
        res.json({ schedules });
    } catch (err) {
        res.status(500).json({ error: '투표 취소에 실패했습니다.' });
    }
});

// ===== 활동 장소 & 사진 API =====
app.get('/api/venues', async (_req, res) => {
    try {
        const venues = await db.getAllVenues();
        res.json(venues);
    } catch (err) {
        res.status(500).json({ error: '활동 장소 목록을 불러오지 못했습니다.' });
    }
});

app.get('/api/venues/:id', async (req, res) => {
    try {
        const venue = await db.getVenueById(Number(req.params.id));
        if (!venue) return res.status(404).json({ error: '활동 장소를 찾을 수 없습니다.' });
        res.json(venue);
    } catch (err) {
        res.status(500).json({ error: '활동 장소 정보를 불러오지 못했습니다.' });
    }
});

app.post('/api/venues', async (req, res) => {
    try {
        const data = req.body;
        if (!data.name || !data.name.trim() || !data.address || !data.address.trim()) {
            return res.status(400).json({ error: '장소 이름과 주소는 필수 항목입니다.' });
        }
        const venue = await db.createVenue(data);
        const venues = await db.getAllVenues();
        broadcastEvent('venues_updated', { action: 'created', venueId: venue.id });
        res.status(201).json({ venue, venues });
    } catch (err) {
        console.error('[ERROR] POST /api/venues:', err);
        res.status(500).json({ error: '활동 장소 등록에 실패했습니다.' });
    }
});

app.put('/api/venues/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const data = req.body;
        if (!data.name || !data.name.trim() || !data.address || !data.address.trim()) {
            return res.status(400).json({ error: '장소 이름과 주소는 필수 항목입니다.' });
        }
        const venue = await db.updateVenue(id, data);
        const venues = await db.getAllVenues();
        broadcastEvent('venues_updated', { action: 'updated', venueId: id });
        res.json({ venue, venues });
    } catch (err) {
        res.status(500).json({ error: '활동 장소 수정에 실패했습니다.' });
    }
});

app.delete('/api/venues/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const existing = await db.getVenueById(id);
        if (existing) {
            for (const photo of existing.photos) {
                removeLocalUploadIfOwned(photo.image_url);
            }
        }
        await db.deleteVenue(id);
        const [venues, schedules] = await Promise.all([db.getAllVenues(), db.getAllSchedules()]);
        broadcastEvent('venues_updated', { action: 'deleted', venueId: id });
        res.json({ venues, schedules });
    } catch (err) {
        res.status(500).json({ error: '활동 장소 삭제에 실패했습니다.' });
    }
});

app.post('/api/venues/:id/photos', venuePhotoUpload.array('photos', 10), async (req, res) => {
    try {
        const venueId = Number(req.params.id);
        const venue = await db.getVenueById(venueId);
        if (!venue) {
            return res.status(404).json({ error: '활동 장소를 찾을 수 없습니다.' });
        }
        const files = req.files || [];
        if (files.length === 0) {
            return res.status(400).json({ error: '업로드할 이미지 파일을 선택해 주세요.' });
        }

        const caption = (req.body.caption || '').trim();
        const isCover = req.body.is_cover === 'true' || req.body.is_cover === '1';

        const added = [];
        for (let i = 0; i < files.length; i++) {
            const mime = ALLOWED_MIME.has(files[i].mimetype) ? files[i].mimetype : 'image/jpeg';
            const dataUrl = `data:${mime};base64,${files[i].buffer.toString('base64')}`;
            const photo = await db.addVenuePhoto(venueId, dataUrl, caption, isCover && i === 0 ? 1 : 0);
            added.push(photo);
        }

        const venues = await db.getAllVenues();
        broadcastEvent('venues_updated', { action: 'photo_added', venueId });
        res.status(201).json({ added, venues });
    } catch (err) {
        console.error('[ERROR] POST /api/venues/:id/photos:', err);
        res.status(500).json({ error: '사진 업로드에 실패했습니다.' });
    }
});

app.patch('/api/venues/:venueId/photos/:photoId/cover', async (req, res) => {
    try {
        const venueId = Number(req.params.venueId);
        const photoId = Number(req.params.photoId);
        await db.setCoverPhoto(venueId, photoId);
        const venues = await db.getAllVenues();
        broadcastEvent('venues_updated', { action: 'cover_updated', venueId });
        res.json({ venues });
    } catch (err) {
        res.status(500).json({ error: '대표 사진 설정에 실패했습니다.' });
    }
});

app.delete('/api/venues/photos/:photoId', async (req, res) => {
    try {
        const photoId = Number(req.params.photoId);
        const removed = await db.deleteVenuePhoto(photoId);
        if (removed) {
            removeLocalUploadIfOwned(removed.image_url);
        }
        const venues = await db.getAllVenues();
        broadcastEvent('venues_updated', { action: 'photo_deleted', photoId });
        res.json({ venues });
    } catch (err) {
        res.status(500).json({ error: '사진 삭제에 실패했습니다.' });
    }
});

function removeLocalUploadIfOwned(imageUrl) {
    if (!imageUrl || !imageUrl.startsWith('/uploads/')) return;
    const filename = path.basename(imageUrl);
    const fullPath = path.join(uploadDir, filename);
    if (fs.existsSync(fullPath)) {
        fs.unlink(fullPath, (err) => {
            if (err) console.warn('[WARN] 업로드 파일 삭제 실패:', err.message);
        });
    }
}


// ===== 용품 신청 (Orders) API =====
app.get('/api/orders', async (_req, res) => {
    try {
        const orders = await db.getAllOrders();
        res.json(orders);
    } catch (err) {
        console.error('[ERROR] GET /api/orders:', err);
        res.status(500).json({ error: '용품 신청 목록을 불러오지 못했습니다.' });
    }
});

app.post('/api/orders', async (req, res) => {
    try {
        const { item_type, quantity, size, name, employee_id, notes } = req.body || {};
        const validItemTypes = ['유니폼 구입', '우수회원 신청', '축구 용품 신청'];
        if (!item_type || !validItemTypes.includes(String(item_type).trim())) {
            return res.status(400).json({ error: '신청 아이템 유형(유니폼 구입, 우수회원 신청, 축구 용품 신청)을 올바르게 선택해 주세요.' });
        }
        const qty = parseInt(quantity, 10);
        if (isNaN(qty) || qty < 1) {
            return res.status(400).json({ error: '수량은 1개 이상 입력해 주세요.' });
        }
        if (!size || !String(size).trim()) {
            return res.status(400).json({ error: '사이즈를 선택하거나 입력해 주세요.' });
        }
        if (!name || !String(name).trim()) {
            return res.status(400).json({ error: '신청자 이름이 필요합니다.' });
        }
        if (!employee_id || !String(employee_id).trim()) {
            return res.status(400).json({ error: '신청자 사번이 필요합니다.' });
        }

        const newOrder = await db.createOrder({
            item_type: String(item_type).trim(),
            quantity: qty,
            size: String(size).trim(),
            name: String(name).trim(),
            employee_id: String(employee_id).trim(),
            notes: String(notes || '').trim()
        });

        broadcastEvent('orders_updated', { action: 'create', order: newOrder });
        res.status(201).json(newOrder);
    } catch (err) {
        console.error('[ERROR] POST /api/orders:', err);
        res.status(500).json({ error: '용품 신청 등록 중 오류가 발생했습니다.' });
        }
    });

app.put('/api/orders/:id', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const { item_type, quantity, size, notes, status } = req.body || {};
        const validItemTypes = ['유니폼 구입', '우수회원 신청', '축구 용품 신청'];
        const validStatuses = ['신청접수', '수령완료'];
        if (isNaN(id)) {
            return res.status(400).json({ error: '유효한 신청 ID가 아닙니다.' });
        }
        if (!item_type || !validItemTypes.includes(String(item_type).trim())) {
            return res.status(400).json({ error: '신청 항목을 올바르게 선택해 주세요.' });
        }
        const qty = parseInt(quantity, 10);
        if (isNaN(qty) || qty < 1) {
            return res.status(400).json({ error: '수량은 1개 이상 입력해 주세요.' });
        }
        if (!size || !String(size).trim()) {
            return res.status(400).json({ error: '사이즈를 입력해 주세요.' });
        }
        const nextStatus = validStatuses.includes(String(status || '').trim()) ? String(status).trim() : '신청접수';

        const updated = await db.updateOrder(id, {
            item_type: String(item_type).trim(),
            quantity: qty,
            size: String(size).trim(),
            notes: notes ? String(notes).trim() : '',
            status: nextStatus
        });
        if (!updated) {
            return res.status(404).json({ error: '해당 신청 내역을 찾을 수 없습니다.' });
        }
        broadcastEvent('orders_updated', { action: 'update', id });
        res.json({ order: updated });
    } catch (err) {
        console.error('[ERROR] PUT /api/orders/:id:', err);
        res.status(500).json({ error: '신청 내역 수정 중 오류가 발생했습니다.' });
    }
});

app.patch('/api/orders/:id/status', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const status = String((req.body && req.body.status) || '').trim();
        const validStatuses = ['신청접수', '수령완료'];
        if (isNaN(id) || !validStatuses.includes(status)) {
            return res.status(400).json({ error: '유효하지 않은 상태 값입니다. (신청접수, 수령완료)' });
        }
        const updated = await db.updateOrderStatus(id, status);
        if (!updated) {
            return res.status(404).json({ error: '해당 신청 내역을 찾을 수 없습니다.' });
        }
        broadcastEvent('orders_updated', { action: 'status', id, status });
        res.json({ order: updated });
    } catch (err) {
        console.error('[ERROR] PATCH /api/orders/:id/status:', err);
        res.status(500).json({ error: '상태 변경 중 오류가 발생했습니다.' });
    }
});

app.delete('/api/orders/:id', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const { employee_id } = req.body || {};
        if (isNaN(id)) {
            return res.status(400).json({ error: '유효한 신청 ID가 아닙니다.' });
        }
        const result = await db.deleteOrder(id, employee_id);
        if (result.changes === 0) {
            return res.status(404).json({ error: '해당 신청 내역을 찾을 수 없거나 취소 권한이 없습니다.' });
        }
        broadcastEvent('orders_updated', { action: 'delete', id });
        res.json({ success: true, message: '신청이 정상적으로 취소되었습니다.' });
    } catch (err) {
        console.error('[ERROR] DELETE /api/orders/:id:', err);
        res.status(500).json({ error: '신청 취소 중 오류가 발생했습니다.' });
    }
});

// ===== 11:11 포메이션 API =====
app.get('/api/formation', async (_req, res) => {
    try {
        const formation = await db.getFormationState();
        res.json(formation);
    } catch (err) {
        console.error('[ERROR] GET /api/formation:', err);
        res.status(500).json({ error: '포메이션 정보를 불러오지 못했습니다.' });
    }
});

app.put('/api/formation', async (req, res) => {
    try {
        const { preset, title, slots, guests, positions, updated_by } = req.body || {};
        const formation = await db.saveFormationState({ preset, title, slots, guests, positions, updated_by });
        broadcastEvent('formation_updated', { preset: formation.preset, updated_by: formation.updated_by });
        res.json(formation);
    } catch (err) {
        console.error('[ERROR] PUT /api/formation:', err);
        res.status(500).json({ error: '포메이션 저장 중 오류가 발생했습니다.' });
    }
});

// ===== 혁신 발표 & 관리자 설문 API =====
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'innovation2027';

// 관리자 비밀번호 검증
app.post('/api/admin/verify', (req, res) => {
    const { password } = req.body || {};
    if (password === ADMIN_PASSWORD) {
        return res.json({ success: true, message: '관리자 인증이 완료되었습니다.' });
    }
    return res.status(401).json({ error: '관리자 비밀번호가 일치하지 않습니다.' });
});

// 발표 목록 조회
app.get('/api/presentations', async (req, res) => {
    try {
        const presentations = await db.getAllPresentations();
        res.json(presentations);
    } catch (err) {
        console.error('[ERROR] GET /api/presentations:', err);
        res.status(500).json({ error: '발표 목록을 불러오는 중 오류가 발생했습니다.' });
    }
});

// 발표 단건 조회
app.get('/api/presentations/:id', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) return res.status(400).json({ error: '유효한 발표 ID가 아닙니다.' });
        const presentation = await db.getPresentationById(id);
        if (!presentation) return res.status(404).json({ error: '해당 발표를 찾을 수 없습니다.' });
        res.json(presentation);
    } catch (err) {
        console.error('[ERROR] GET /api/presentations/:id:', err);
        res.status(500).json({ error: '발표 상세 정보를 불러오는 중 오류가 발생했습니다.' });
    }
});

// 발표 등록 (멀티파트 첨부파일 또는 JSON 지원)
app.post('/api/presentations', upload.array('attachments', 5), async (req, res) => {
    try {
        const body = req.body || {};
        const {
            event_date,
            presenter_name,
            department,
            employee_id,
            title,
            problem_def,
            solution_knowhow,
            improvement_effect,
            shared_assets
        } = body;

        if (!event_date || !presenter_name || !title || !problem_def || !solution_knowhow || !improvement_effect) {
            return res.status(400).json({
                error: '날짜, 발표자, 제목, 문제 정의, 해결 노하우, 개선 효과는 필수 입력 항목입니다.'
            });
        }

        // 기존 첨부파일 목록 파싱
        let problem_attachments = [];
        if (body.existing_attachments) {
            try {
                problem_attachments = JSON.parse(body.existing_attachments);
            } catch (e) {
                if (Array.isArray(body.existing_attachments)) problem_attachments = body.existing_attachments;
            }
        } else if (body.problem_attachments) {
            try {
                problem_attachments = typeof body.problem_attachments === 'string' ? JSON.parse(body.problem_attachments) : body.problem_attachments;
            } catch (e) {}
        }

        // 새로 업로드된 파일 추가
        if (req.files && req.files.length > 0) {
            for (const file of req.files) {
                problem_attachments.push(`/uploads/${file.filename}`);
            }
        }

        const newPres = await db.createPresentation({
            event_date: String(event_date).trim(),
            presenter_name: String(presenter_name).trim(),
            department: String(department || '').trim(),
            employee_id: String(employee_id || '').trim(),
            title: String(title).trim(),
            problem_def: String(problem_def).trim(),
            problem_attachments,
            solution_knowhow: String(solution_knowhow).trim(),
            improvement_effect: String(improvement_effect).trim(),
            shared_assets: String(shared_assets || '').trim()
        });

        broadcastEvent('presentations_updated', { action: 'create', presentation: newPres });
        res.status(201).json(newPres);
    } catch (err) {
        console.error('[ERROR] POST /api/presentations:', err);
        res.status(500).json({ error: '발표 등록 중 오류가 발생했습니다.' });
    }
});

// 발표 수정
app.put('/api/presentations/:id', upload.array('attachments', 5), async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) return res.status(400).json({ error: '유효한 발표 ID가 아닙니다.' });

        const body = req.body || {};
        let problem_attachments = [];
        if (body.existing_attachments) {
            try {
                problem_attachments = JSON.parse(body.existing_attachments);
            } catch (e) {
                if (Array.isArray(body.existing_attachments)) problem_attachments = body.existing_attachments;
            }
        }

        if (req.files && req.files.length > 0) {
            for (const file of req.files) {
                problem_attachments.push(`/uploads/${file.filename}`);
            }
        }

        const updated = await db.updatePresentation(id, {
            event_date: String(body.event_date).trim(),
            presenter_name: String(body.presenter_name).trim(),
            department: String(body.department || '').trim(),
            title: String(body.title).trim(),
            problem_def: String(body.problem_def).trim(),
            problem_attachments,
            solution_knowhow: String(body.solution_knowhow).trim(),
            improvement_effect: String(body.improvement_effect).trim(),
            shared_assets: String(body.shared_assets || '').trim()
        });

        broadcastEvent('presentations_updated', { action: 'update', presentation: updated });
        res.json(updated);
    } catch (err) {
        console.error('[ERROR] PUT /api/presentations/:id:', err);
        res.status(500).json({ error: '발표 수정 중 오류가 발생했습니다.' });
    }
});

// 발표 삭제
app.delete('/api/presentations/:id', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) return res.status(400).json({ error: '유효한 발표 ID가 아닙니다.' });
        await db.deletePresentation(id);
        broadcastEvent('presentations_updated', { action: 'delete', id });
        res.json({ success: true, message: '발표가 성공적으로 삭제되었습니다.' });
    } catch (err) {
        console.error('[ERROR] DELETE /api/presentations/:id:', err);
        res.status(500).json({ error: '발표 삭제 중 오류가 발생했습니다.' });
    }
});

// 관리자 전용 설문 조사 결과 등록 및 수정 API
app.post('/api/presentations/:id/survey', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) return res.status(400).json({ error: '유효한 발표 ID가 아닙니다.' });

        const reqPassword = req.headers['x-admin-password'] || (req.body && req.body.admin_password);
        if (reqPassword !== ADMIN_PASSWORD) {
            return res.status(403).json({ error: '관리자 비밀번호가 올바르지 않아 설문 결과를 수정할 수 없습니다.' });
        }

        const surveyData = {
            rating_score: req.body.rating_score,
            applicability_score: req.body.applicability_score,
            response_count: req.body.response_count,
            positive_rate: req.body.positive_rate,
            qualitative_feedback: req.body.qualitative_feedback,
            admin_notes: req.body.admin_notes
        };

        const updatedPres = await db.upsertPresentationSurvey(id, surveyData);
        broadcastEvent('presentations_updated', { action: 'survey_update', presentation: updatedPres });
        res.json(updatedPres);
    } catch (err) {
        console.error('[ERROR] POST /api/presentations/:id/survey:', err);
        res.status(500).json({ error: '설문 결과 저장 중 오류가 발생했습니다.' });
    }
});

// Multer 및 공통 에러 핸들러
app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ error: '사진 파일 크기는 최대 8MB까지 업로드 가능합니다.' });
        }
        return res.status(400).json({ error: `파일 업로드 오류: ${err.message}` });
    }
    if (err) {
        return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: '서버 내부 오류가 발생했습니다.' });
});

// SPA 폴백 라우트
app.get('*', sendIndexWithAbsoluteOg);

// Vercel 서버리스 모듈 내보내기 및 로컬 단독 실행 분기
if (!process.env.VERCEL) {
    db.initDatabase()
        .then(() => {
            app.listen(PORT, () => {
                console.log(`[FC Hankook] 사내동아리 일정 투표 & 장소 안내 서버가 http://localhost:${PORT} 에서 실행 중입니다.`);
            });
        })
        .catch((err) => {
            console.error('[FATAL] 데이터베이스 초기화 실패:', err);
        });
}

module.exports = app;
