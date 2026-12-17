const { Pool } = require('pg');
require('dotenv').config();

// Supabase / PostgreSQL 연결 환경 변수 확인
const connectionString =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.SUPABASE_DB_URL ||
    process.env.POSTGRES_PRISMA_URL;

let poolConfig;
if (connectionString) {
    poolConfig = {
        connectionString,
        ssl: { rejectUnauthorized: false }
    };
} else {
    poolConfig = {
        host: process.env.PGHOST || 'localhost',
        port: parseInt(process.env.PGPORT || '5432', 10),
        user: process.env.PGUSER || 'postgres',
        password: process.env.PGPASSWORD || '',
        database: process.env.PGDATABASE || 'postgres',
        ssl: process.env.PGSSL === 'true' || process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
    };
}

const pool = new Pool({
    ...poolConfig,
    max: process.env.VERCEL ? 3 : 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
});

pool.on('error', (err) => {
    console.error('[PostgreSQL Pool Unexpected Error]:', err.message);
});

// SQL 변환 유틸리티 (? -> $1, $2, ... 및 SQLite 구문 호환)
function convertSql(sql) {
    let index = 1;
    let converted = sql.replace(/\?/g, () => `$${index++}`);
    converted = converted.replace(/datetime\('now',\s*'localtime'\)/gi, 'CURRENT_TIMESTAMP');
    converted = converted.replace(/datetime\('now'\)/gi, 'CURRENT_TIMESTAMP');
    return converted;
}

async function run(sql, params = []) {
    let converted = convertSql(sql);
    const isInsert = /^\s*INSERT\s+INTO/i.test(converted);
    const isMembersInsert = /^\s*INSERT\s+INTO\s+members\b/i.test(converted);
    const hasReturning = /RETURNING\s+/i.test(converted);

    if (isInsert && !isMembersInsert && !hasReturning) {
        converted += ' RETURNING id';
    }

    const res = await pool.query(converted, params);
    const lastID = res.rows && res.rows[0] && res.rows[0].id !== undefined ? res.rows[0].id : null;
    return { lastID, changes: res.rowCount };
}

async function get(sql, params = []) {
    const res = await pool.query(convertSql(sql), params);
    return res.rows[0] || null;
}

async function all(sql, params = []) {
    const res = await pool.query(convertSql(sql), params);
    return res.rows;
}

let initDbPromise = null;
function initDatabase() {
    if (!initDbPromise) {
        initDbPromise = _doInitDatabase().catch((err) => {
            initDbPromise = null; // 실패 시 재시도 허용
            throw err;
        });
    }
    return initDbPromise;
}

async function _doInitDatabase() {
    if (!connectionString && !process.env.PGHOST) {
        const errorMsg =
            'DATABASE_URL (또는 Supabase PostgreSQL 연결 환경 변수)가 설정되지 않았습니다.\n' +
            'Vercel 대시보드 (Project Settings > Environment Variables) 또는 .env 파일에 DATABASE_URL을 등록해 주세요.';
        console.warn(`[WARN] ${errorMsg}`);
        throw new Error(errorMsg);
    }

    // 1. 테이블 생성
    await pool.query(`
        CREATE TABLE IF NOT EXISTS venues (
            id SERIAL PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            category VARCHAR(100) NOT NULL DEFAULT '풋살장',
            address TEXT NOT NULL,
            detail_address TEXT DEFAULT '',
            summary TEXT DEFAULT '',
            description TEXT DEFAULT '',
            transit_info TEXT DEFAULT '',
            parking_info TEXT DEFAULT '',
            facilities TEXT DEFAULT '[]',
            notice TEXT DEFAULT '',
            contact TEXT DEFAULT '',
            map_url TEXT DEFAULT '',
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS venue_photos (
            id SERIAL PRIMARY KEY,
            venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
            image_url TEXT NOT NULL,
            caption TEXT DEFAULT '',
            is_cover INTEGER DEFAULT 0,
            sort_order INTEGER DEFAULT 0,
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS schedules (
            id SERIAL PRIMARY KEY,
            title VARCHAR(255) NOT NULL,
            activity_type VARCHAR(100) NOT NULL DEFAULT '정기 모임',
            description TEXT DEFAULT '',
            venue_id INTEGER REFERENCES venues(id) ON DELETE SET NULL,
            deadline VARCHAR(100) DEFAULT '',
            status VARCHAR(50) NOT NULL DEFAULT 'open',
            confirmed_option_id INTEGER,
            confirmed_option_ids TEXT DEFAULT '[]',
            created_by VARCHAR(100) DEFAULT '운영진',
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        ALTER TABLE schedules
        ADD COLUMN IF NOT EXISTS confirmed_option_ids TEXT DEFAULT '[]';
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS schedule_options (
            id SERIAL PRIMARY KEY,
            schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
            event_date VARCHAR(50) NOT NULL,
            start_time VARCHAR(20) NOT NULL,
            end_time VARCHAR(20) NOT NULL,
            label VARCHAR(100) DEFAULT ''
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS members (
            employee_id VARCHAR(100) PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            department VARCHAR(100) DEFAULT '',
            jersey_number INTEGER,
            uniform_size VARCHAR(30) DEFAULT '',
            shoe_size VARCHAR(30) DEFAULT '',
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        ALTER TABLE members
        ADD COLUMN IF NOT EXISTS jersey_number INTEGER;
    `);

    await pool.query(`
        ALTER TABLE members
        ADD COLUMN IF NOT EXISTS uniform_size VARCHAR(30) DEFAULT '';
    `);

    await pool.query(`
        ALTER TABLE members
        ADD COLUMN IF NOT EXISTS shoe_size VARCHAR(30) DEFAULT '';
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS votes (
            id SERIAL PRIMARY KEY,
            schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
            option_id INTEGER NOT NULL REFERENCES schedule_options(id) ON DELETE CASCADE,
            employee_id VARCHAR(100) NOT NULL DEFAULT '',
            member_name VARCHAR(100) NOT NULL,
            department VARCHAR(100) DEFAULT '',
            status VARCHAR(50) NOT NULL CHECK(status IN ('attending', 'maybe', 'absent')),
            comment TEXT DEFAULT '',
            updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS orders (
            id SERIAL PRIMARY KEY,
            item_type VARCHAR(100) NOT NULL,
            quantity INTEGER NOT NULL DEFAULT 1,
            size VARCHAR(100) NOT NULL,
            name VARCHAR(100) NOT NULL,
            employee_id VARCHAR(100) NOT NULL,
            notes TEXT DEFAULT '',
            status VARCHAR(50) DEFAULT '신청접수',
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS presentations (
            id SERIAL PRIMARY KEY,
            event_date VARCHAR(50) NOT NULL,
            presenter_name VARCHAR(100) NOT NULL,
            department VARCHAR(100) DEFAULT '',
            employee_id VARCHAR(100) DEFAULT '',
            title VARCHAR(255) NOT NULL,
            problem_def TEXT NOT NULL,
            problem_attachments TEXT DEFAULT '[]',
            solution_knowhow TEXT NOT NULL,
            improvement_effect TEXT NOT NULL,
            shared_assets TEXT DEFAULT '',
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS presentation_surveys (
            id SERIAL PRIMARY KEY,
            presentation_id INTEGER NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
            rating_score NUMERIC(3, 1) DEFAULT 5.0,
            applicability_score NUMERIC(3, 1) DEFAULT 5.0,
            response_count INTEGER DEFAULT 0,
            positive_rate NUMERIC(5, 1) DEFAULT 100.0,
            qualitative_feedback TEXT DEFAULT '',
            admin_notes TEXT DEFAULT '',
            created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS formations (
            id INTEGER PRIMARY KEY,
            preset VARCHAR(50) NOT NULL DEFAULT '4-4-2',
            title VARCHAR(255) DEFAULT '11:11 경기 포메이션',
            slots_json TEXT NOT NULL DEFAULT '{}',
            guests_json TEXT NOT NULL DEFAULT '[]',
            positions_json TEXT NOT NULL DEFAULT '{}',
            updated_by VARCHAR(100) DEFAULT '',
            updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        ALTER TABLE formations
        ADD COLUMN IF NOT EXISTS positions_json TEXT NOT NULL DEFAULT '{}';
    `);

    // 초기 장소 데이터 여부 확인 후 시드
    const venueCountRes = await get('SELECT COUNT(*) AS count FROM venues');
    const venueCount = venueCountRes ? parseInt(venueCountRes.count, 10) : 0;
    if (venueCount === 0) {
        await seedInitialData();
    }

    // 추가 등록 요청된 기본 활동 장소 보장 (이미 존재하면 건너뜀)
    await ensureAdditionalVenues();

    // Vercel 서버리스 환경에서 휘발된 구 /uploads/ 임시 사진 레코드 자동 정리
    if (process.env.VERCEL) {
        await pool.query(`DELETE FROM venue_photos WHERE image_url LIKE '/uploads/%'`);
    }

    // 기본 동아리 회원 명부(등번호/성명/사번/사이즈) 보장
    await ensureInitialRosterMembers();

    // 기존 용품 신청 상태값 통일 ('신청완료'/'접수완료' -> '신청접수')
    await pool.query(`UPDATE orders SET status = '신청접수' WHERE status IS NULL OR status IN ('신청완료', '접수완료')`);
}

async function ensureInitialRosterMembers() {
    const roster = [
        [2, '김상훈', '21604103', '110'],
        [3, '김남호', '21600351', '100'],
        [4, '이세영', '21603251', '100'],
        [5, '김범석', '21602972', '110'],
        [6, '이건휘', '21600954', '110'],
        [7, '임동근', '21600371', '105'],
        [8, '김형석', '21200035', '115'],
        [11, '박제범', '21600276', '110'],
        [12, '박한형', '21200049', '105'],
        [13, '강병권', '21603143', '105'],
        [14, '이춘호', '21600308', '115'],
        [15, '이재윤', '12345678', '115'],
        [16, '임동건', '21603165', '115'],
        [17, '임성연', '20800295', '115'],
        [19, '백민우', '21601581', '105'],
        [20, '박정엽', '21100041', '100'],
        [20, '허영승', 'b2240210', '105'],
        [23, '이낙규', '21603430', '115'],
        [23, '정등윤', '20600202', '105'],
        [26, '장성민', '21400082', '115'],
        [28, '황규성', '21603496', '105'],
        [29, '이지훈', '21603431', '110'],
        [31, '최원우', '21300221', '105'],
        [33, '김기웅', '21400013', '105'],
        [54, '최상혁', '21600284', '110'],
        [66, '장수빈', '21600966', '100'],
        [73, '장영웅', '20700141', '105'],
        [77, '김동언', '21600619', '110'],
        [95, '박준희', '21604078', '115'],
        [97, '허범석', '21604064', '115'],
        [99, '정우성', '21602402', '115']
    ];

    for (const [jerseyNumber, name, employeeId, uniformSize] of roster) {
        await pool.query(
            `INSERT INTO members (employee_id, name, jersey_number, uniform_size)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (employee_id) DO UPDATE SET
               jersey_number = COALESCE(members.jersey_number, EXCLUDED.jersey_number),
               uniform_size = CASE WHEN members.uniform_size IS NULL OR members.uniform_size = '' THEN EXCLUDED.uniform_size ELSE members.uniform_size END`,
            [employeeId, name, jerseyNumber, uniformSize]
        );
    }
}

async function ensureAdditionalVenues() {
    const additionalVenues = [
        {
            name: '스토피아 아카데미 판교 본점',
            category: '실내 풋살장',
            address: '경기도 성남시 수정구 동판교로 308',
            detail_address: '1층 스토피아 아카데미 판교 본점 (실내·실외 풋살장)',
            summary: '판교 인근 접근성 우수! 실내 전용 구장과 실외 구장을 모두 갖춘 프리미엄 스포츠 아카데미',
            description: '정규 규격의 실외 구장과 우천·한파 걱정 없는 실내 풋살장을 함께 운영하는 프리미엄 스포츠 아카데미입니다. 쾌적한 잔디와 깔끔한 부대시설로 평일 야간 및 주말 대관 매치에 최적화되어 있습니다.',
            transit_info: '신분당선·경강선 판교역에서 버스 환승 또는 차량 약 10분 (경기도 성남시 수정구 동판교로 308)',
            parking_info: '건물 주차장 이용 가능 (구장 내부 비치 태블릿에서 차량번호 직접 등록 시 무료 주차 적용)',
            facilities: ['실내·실외 풋살장', '태블릿 무료주차', '냉난방 완비', '대기/휴게 공간', '화장실', 'LED 야간조명'],
            notice: '방문 시 구장 내부 태블릿에서 주차 등록을 꼭 진행해 주세요. 인조잔디 보호를 위해 TF(풋살화) 또는 운동화 착용을 권장합니다.',
            contact: '스토피아 아카데미 판교 본점 031-754-9477',
            photos: [
                ['/assets/venue-indoor-field.svg', '스토피아 아카데미 판교 본점 실내·실외 풋살장 전경', 1, 1],
                ['/assets/venue-parking.svg', '건물 주차장 및 구장 내 태블릿 주차 등록 안내', 0, 2]
            ]
        },
        {
            name: '경기대케이풋살파크 수원광교점',
            category: '야외 풋살장',
            address: '경기도 수원시 영통구 광교산로 154-42',
            detail_address: '경기대학교 수원캠퍼스 내 경기대케이풋살파크',
            summary: '경기대학교 수원캠퍼스 내에 위치한 탁 트인 야외 인조잔디 풋살장',
            description: '수원 광교 경기대학교 캠퍼스 안에 자리해 개방감이 뛰어나고 쾌적한 야외 풋살장입니다. 야간 조명과 인조잔디 컨디션이 우수하여 평일 야간 및 주말 정기 매치에 적합합니다.',
            transit_info: '신분당선 광교(경기대)역 1번 출구 도보 약 10~15분 / 경기대학교 수원캠퍼스 정문 진입',
            parking_info: '경기대학교 수원캠퍼스 교내 주차장 이용 가능 (대학 캠퍼스 주차 규정 및 요금 적용, 방문 전 대관 안내 확인)',
            facilities: ['야외 인조잔디', 'LED 야간조명', '캠퍼스 주차장', '화장실', '휴게 공간', '광교역 인근'],
            notice: '금속 스터드(SG/FG) 착용 금지 — 풋살화(TF) 또는 운동화만 착용 가능합니다. 캠퍼스 내 서행 운전 및 주차 규정을 준수해 주세요.',
            contact: '구장 대관/이용 문의 (아이엠그라운드 · 플랩풋볼 예약 안내 참고)',
            photos: [
                ['/assets/venue-pangyo-field.svg', '경기대케이풋살파크 수원광교점 야외 인조잔디 전경', 1, 1],
                ['/assets/venue-parking.svg', '경기대학교 수원캠퍼스 교내 주차 안내', 0, 2]
            ]
        },
        {
            name: '메타시티 아레나 풋볼파크',
            category: '실내 풋살장',
            address: '경기도 성남시 분당구 정자로 105',
            detail_address: '지하 1층 메타시티 아레나 풋볼파크',
            summary: '분당 정자동에 위치한 우천·한파 걱정 없이 쾌적하게 이용 가능한 실내 풋살장',
            description: '성남시 분당구 정자로 105 지하 1층에 위치한 실내 전용 풋살장입니다. 날씨나 계절에 관계없이 안정적으로 경기 및 트레이닝을 진행할 수 있습니다.',
            transit_info: '수인분당선·신분당선 정자역 인근 (경기도 성남시 분당구 정자로 105)',
            parking_info: '건물 내 주차장 이용 가능 (방문 시 현장 주차 등록 및 이용 안내 확인)',
            facilities: ['실내 풋살장', '우천시 정상진행', '인조잔디', '건물 주차장', '화장실', '정자역 인근'],
            notice: '실내 구장 보호를 위해 TF(풋살화) 또는 깨끗한 밑창의 운동화를 착용해 주세요. (금속 스터드 착용 금지)',
            contact: '',
            photos: [
                ['/assets/venue-indoor-field.svg', '메타시티 아레나 풋볼파크 실내 구장 전경', 1, 1],
                ['/assets/venue-parking.svg', '건물 지하 주차장 이용 안내', 0, 2]
            ]
        }
    ];

    for (const v of additionalVenues) {
        const existing = await get('SELECT id FROM venues WHERE name = ?', [v.name]);
        if (existing) continue;

        const inserted = await run(
            `INSERT INTO venues (name, category, address, detail_address, summary, description, transit_info, parking_info, facilities, notice, contact)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                v.name,
                v.category,
                v.address,
                v.detail_address,
                v.summary,
                v.description,
                v.transit_info,
                v.parking_info,
                JSON.stringify(v.facilities),
                v.notice,
                v.contact
            ]
        );

        for (const p of v.photos) {
            await run(
                `INSERT INTO venue_photos (venue_id, image_url, caption, is_cover, sort_order) VALUES (?, ?, ?, ?, ?)`,
                [inserted.lastID, p[0], p[1], p[2], p[3]]
            );
        }
    }
}

async function seedInitialData() {
    // 1. 초기 활동 장소 3곳 시드
    const v1 = await run(
        `INSERT INTO venues (name, category, address, detail_address, summary, description, transit_info, parking_info, facilities, notice, contact)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            '판교 테크노밸리 풋살파크 (A구장)',
            '야외 풋살장',
            '경기도 성남시 분당구 판교로 255',
            '혁신파크 옥상층 5F A구장 (동측 엘리베이터 이용)',
            '사옥에서 도보 10분 거리, 야간 LED 조명이 완비된 6:6 인조잔디 구장',
            '퇴근 후 평일 야간 모임에 가장 접근성이 좋은 대표 구장입니다. 2025년 하반기 인조잔디 교체 완료로 쿠션감이 뛰어나며, 구장 옆 대기 벤치와 냉온수기가 구비되어 있습니다.',
            '신분당선 판교역 1번 출구 도보 12분 / 버스 101, 390번 "테크노육교" 정류장 하차',
            '건물 지하 1~3층 주차장 이용 가능 (대관 회원 3시간 무료 주차권 제공, 출차 전 관리실 차량번호 등록)',
            JSON.stringify(['6:6 규격 인조잔디', 'LED 야간조명', '샤워실/탈의실', '3시간 무료주차', '팀조끼·공 구비', '냉온수기']),
            '금속 스터드(SG/FG) 착용 금지 — TF(풋살화) 또는 운동화만 착용 가능합니다. 경기 시작 10분 전까지 A구장 입구로 집결해 주세요.',
            '총무 김민수 (내선 4120) / 구장 안내실 031-700-1234'
        ]
    );

    const v2 = await run(
        `INSERT INTO venues (name, category, address, detail_address, summary, description, transit_info, parking_info, facilities, notice, contact)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            '탄천 종합운동장 다목적 인조잔디구장',
            '축구/대형구장',
            '경기도 성남시 분당구 탄천로 215',
            '종합운동장 보조경기장 남문 게이트 앞',
            '주말 8:8 이상 대규모 친선전 및 자체 청백전에 최적화된 넓은 구장',
            '타 부서 및 타사 연합 친선 경기를 진행할 때 주로 이용하는 넓은 규격의 구장입니다. 주변 산책로와 휴게 공간이 잘 조성되어 있어 가족 동반 응원이나 주말 오전 활동에 좋습니다.',
            '수인분당선 야탑역 4번 출구 도보 10분 / 성남종합운동장 정류장 하차',
            '탄천 종합운동장 공영주차장 이용 (주말 최초 2시간 무료, 이후 10분당 300원)',
            JSON.stringify(['8:8 대형 인조잔디', '관람석 스탠드', '공용 화장실', '음료 자판기', '공영주차장', '응급키트 구비']),
            '주말 오전 시간대는 일교차가 크므로 겉옷을 지참해 주세요. 구장 내 취식 및 캔 음료 반입이 제한됩니다.',
            '부회장 박지훈 (내선 3385) / 탄천관리소 031-729-4800'
        ]
    );

    const v3 = await run(
        `INSERT INTO venues (name, category, address, detail_address, summary, description, transit_info, parking_info, facilities, notice, contact)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            '더피치 실내 풋살 아레나 (B코트)',
            '실내 풋살장',
            '경기도 성남시 수정구 창업로 42',
            '제2테크노밸리 스포츠콤플렉스 B1층 B코트',
            '우천·한파 걱정 없이 사계절 쾌적하게 이용 가능한 냉난방 완비 실내 코트',
            '12월~2월 겨울철이나 비 오는 날에도 일정 취소 없이 경기를 치를 수 있는 실내 전용 풋살장입니다. 충격 흡수 매트 위 고밀도 잔디가 설치되어 무릎 부담이 적습니다.',
            '판교역 북편 버스 환승 (판교제2테크노밸리 기업지원허브 하차 도보 3분)',
            '지하 2층 주차장 B구역 주차 후 전용 엘리베이터 이용 (동아리 지원 2시간 무료)',
            JSON.stringify(['실내 냉난방', '우천시 정상진행', '개별 샤워부스', '풋살화 대여(유료)', '대기 라운지', '주차 지원']),
            '실내 코트 보호를 위해 흙이 묻은 야외화 착용이 엄격히 제한됩니다. 실내 전용 풋살화 또는 깨끗한 밑창의 운동화를 지참해 주세요.',
            '총무 김민수 (내선 4120) / 아레나 프론트 031-755-8890'
        ]
    );

    // 2. 장소별 사진 시드
    const photoSeeds = [
        [v1.lastID, '/assets/venue-pangyo-field.svg', 'A구장 야간 LED 조명 및 6:6 인조잔디 전경', 1, 1],
        [v1.lastID, '/assets/venue-parking.svg', '지하 1층 동측 엘리베이터 및 무료 주차 등록 안내', 0, 2],
        [v1.lastID, '/assets/venue-lounge.svg', '구장 옆 휴게 벤치·음수대 및 탈의실 공간', 0, 3],
        [v2.lastID, '/assets/venue-tancheon-field.svg', '탄천 보조경기장 8:8 대형 인조잔디 및 관람 스탠드', 1, 1],
        [v2.lastID, '/assets/venue-parking.svg', '남문 게이트 인근 공영주차장 진입로 안내', 0, 2],
        [v3.lastID, '/assets/venue-indoor-field.svg', '냉난방 완비 더피치 실내 B코트 전경', 1, 1],
        [v3.lastID, '/assets/venue-lounge.svg', '실내 개별 샤워부스 및 대기 라운지', 0, 2]
    ];
    for (const p of photoSeeds) {
        await run(
            `INSERT INTO venue_photos (venue_id, image_url, caption, is_cover, sort_order) VALUES (?, ?, ?, ?, ?)`,
            p
        );
    }

    // 3. 초기 일정 투표 3건 시드
    const s1 = await run(
        `INSERT INTO schedules (title, activity_type, description, venue_id, deadline, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
            '12월 정기 풋살 & 송년 친선전',
            '정기 모임',
            '2026년 한 해를 마무리하는 정기 풋살 모임입니다! 가장 많은 분이 참석 가능한 날짜로 확정 후 간단한 치킨 회식도 함께 진행할 예정입니다.',
            v1.lastID,
            '2026-12-08 18:00',
            'open',
            '김민수 (총무)'
        ]
    );
    const s1Opt1 = await run(
        `INSERT INTO schedule_options (schedule_id, event_date, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)`,
        [s1.lastID, '2026-12-10', '19:30', '21:30', '목요일 퇴근 후 야간']
    );
    const s1Opt2 = await run(
        `INSERT INTO schedule_options (schedule_id, event_date, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)`,
        [s1.lastID, '2026-12-12', '10:00', '12:00', '토요일 오전 타임']
    );
    const s1Opt3 = await run(
        `INSERT INTO schedule_options (schedule_id, event_date, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)`,
        [s1.lastID, '2026-12-17', '19:30', '21:30', '다음주 목요일 야간']
    );

    const s2 = await run(
        `INSERT INTO schedules (title, activity_type, description, venue_id, deadline, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
            '한파 대비 실내 풋살 번개 연습',
            '연습/트레이닝',
            '실내 냉난방이 완비된 더피치 B코트에서 패스 & 슈팅 기본기 훈련 및 3파전 미니 게임을 진행합니다. 초보자 및 신규 가입자 대환영!',
            v3.lastID,
            '2026-12-13 20:00',
            'open',
            '박지훈 (부회장)'
        ]
    );
    const s2Opt1 = await run(
        `INSERT INTO schedule_options (schedule_id, event_date, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)`,
        [s2.lastID, '2026-12-15', '20:00', '22:00', '화요일 실내 야간']
    );
    const s2Opt2 = await run(
        `INSERT INTO schedule_options (schedule_id, event_date, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)`,
        [s2.lastID, '2026-12-19', '14:00', '16:00', '토요일 오후 실내']
    );

    const s3 = await run(
        `INSERT INTO schedules (title, activity_type, description, venue_id, deadline, status, confirmed_option_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            '신규 회원 환영 8:8 자체 청백전',
            '친선 경기',
            '12월 첫째 주 확정된 주말 경기입니다. 청팀/백팀 조끼는 현장에서 배부되며, 경기 전 15분 스트레칭 후 킥오프합니다.',
            v2.lastID,
            '2026-12-04 17:00',
            'confirmed',
            null,
            '이서연 (운영진)'
        ]
    );
    const s3Opt1 = await run(
        `INSERT INTO schedule_options (schedule_id, event_date, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)`,
        [s3.lastID, '2026-12-06', '09:30', '11:30', '일요일 오전 확정']
    );
    await run(`UPDATE schedules SET confirmed_option_id = ? WHERE id = ?`, [s3Opt1.lastID, s3.lastID]);

    // 4. 초기 회원 투표 데이터 시드
    const voteSeeds = [
        [s1.lastID, s1Opt1.lastID, '김민수', 'R&D센터', 'attending', '공과 팀조끼 챙겨갑니다!'],
        [s1.lastID, s1Opt1.lastID, '박지훈', '전략기획팀', 'attending', '회식까지 참석 가능합니다'],
        [s1.lastID, s1Opt1.lastID, '이서연', '인사팀', 'attending', '19:40쯤 도착 예정'],
        [s1.lastID, s1Opt1.lastID, '정우성', '플랫폼개발팀', 'attending', '골키퍼 장갑 가져갈게요'],
        [s1.lastID, s1Opt1.lastID, '최유진', 'UX디자인팀', 'maybe', '야근 일정 확인 후 확정할게요'],
        [s1.lastID, s1Opt1.lastID, '한도현', '재무팀', 'absent', '선약이 있어 어렵습니다ㅠ'],

        [s1.lastID, s1Opt2.lastID, '김민수', 'R&D센터', 'attending', '토요일 오전 좋습니다'],
        [s1.lastID, s1Opt2.lastID, '정우성', '플랫폼개발팀', 'maybe', '오전 일정 조율 중'],
        [s1.lastID, s1Opt2.lastID, '한도현', '재무팀', 'attending', '토요일은 무조건 참석!'],

        [s1.lastID, s1Opt3.lastID, '박지훈', '전략기획팀', 'attending', '가능합니다'],
        [s1.lastID, s1Opt3.lastID, '최유진', 'UX디자인팀', 'attending', '17일은 편하게 참석 가능해요'],

        [s2.lastID, s2Opt1.lastID, '박지훈', '전략기획팀', 'attending', '실내 코트라 따뜻해서 좋네요'],
        [s2.lastID, s2Opt1.lastID, '이서연', '인사팀', 'attending', '신규 입사자 두 분과 함께 갑니다'],
        [s2.lastID, s2Opt2.lastID, '김민수', 'R&D센터', 'maybe', '주말 약속 체크 필요'],

        [s3.lastID, s3Opt1.lastID, '김민수', 'R&D센터', 'attending', '청팀 희망'],
        [s3.lastID, s3Opt1.lastID, '박지훈', '전략기획팀', 'attending', '생수 1박스 지원합니다'],
        [s3.lastID, s3Opt1.lastID, '이서연', '인사팀', 'attending', '출석 체크 담당'],
        [s3.lastID, s3Opt1.lastID, '정우성', '플랫폼개발팀', 'attending', '참석!'],
        [s3.lastID, s3Opt1.lastID, '최유진', 'UX디자인팀', 'attending', '응원 및 경기 참여'],
        [s3.lastID, s3Opt1.lastID, '한도현', '재무팀', 'attending', '정시 도착하겠습니다']
    ];

    for (const v of voteSeeds) {
        await run(
            `INSERT INTO votes (schedule_id, option_id, member_name, department, status, comment) VALUES (?, ?, ?, ?, ?, ?)`,
            v
        );
    }

    // 5. 초기 혁신 발표 샘플 시드 (포맷 가이드라인 제공)
    const presCountRes = await get('SELECT COUNT(*) AS count FROM presentations');
    const presCount = presCountRes ? parseInt(presCountRes.count, 10) : 0;
    if (presCount === 0) {
        const p1 = await run(
            `INSERT INTO presentations (
                event_date, presenter_name, department, employee_id, title,
                problem_def, problem_attachments, solution_knowhow, improvement_effect, shared_assets
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                '2026-12-18',
                '김민수',
                '전략기획팀',
                '20240101',
                '주간 업무 취합 및 결재 보고서 10분 자동화 (Power Automate + Excel)',
                '기존 방식의 구체적 불편함:\n- 매주 금요일마다 12개 부서의 실적 엑셀 파일을 일일이 열어 하나의 시트로 복사/붙여넣기 진행.\n- 팀별로 서식이 깨지거나 오탈자가 발생하여 검수 및 수정 작업에 매주 3시간 이상 소요.\n- 복사 누락으로 인한 휴먼 에러 발생 시 재취합 반복으로 야근 빈번 발생.',
                JSON.stringify(['/assets/venue-pangyo-field.svg']),
                '동료가 오늘 즉시 따라 할 수 있는 Step-by-Step 설정 가이드:\n1. Power Automate 클라우드 플로우 생성 -> "새 전자 메일이 도착했을 때" 트리거 선택\n2. 첨부 파일 자동 추출 후 SharePoint 지정 폴더에 저장 액션 연결\n3. Office 스크립트 실행: 단축키 및 자동 병합 매크로 구동\n4. 오류 행 자동 하이라이트 및 결재 본문 자동 생성\n* 핵심 프롬프트: "첨부된 12개 부서 실적에서 전주 대비 증감률을 계산하고 변동폭 ±10% 이상인 항목만 3줄 요약해줘"',
                '정량적 수치 단축:\n- 기존 취합 소요 시간: 3시간(180분) ➔ 15분으로 약 92% 단축!\n\n정성적 체감 효과:\n- 금요일 퇴근 직전 반복 취합으로 인한 업무 스트레스 대폭 감소\n- 단순 복사/붙여넣기 휴먼 에러 0건 달성 및 데이터 정합성 100% 확보',
                '공유 자산 링크 및 자동화 코드:\n- Power Automate 플로우 템플릿: https://sharepoint.company.local/templates/weekly-report-flow.zip\n- 엑셀 자동 취합 Office Script 코드: function main(workbook: ExcelScript.Workbook) { /* 취합 스크립트 */ }'
            ]
        );

        if (p1.lastID) {
            await run(
                `INSERT INTO presentation_surveys (
                    presentation_id, rating_score, applicability_score, response_count, positive_rate, qualitative_feedback, admin_notes
                ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    p1.lastID,
                    4.9,
                    4.8,
                    24,
                    96.0,
                    '팀원 실시간 피드백:\n- "매주 금요일마다 고통받던 업무였는데 당장 우리 팀에도 적용해보겠습니다."\n- "Step-by-Step 설명이 너무 친절해서 초보자도 10분 만에 플로우 구성이 가능했음"\n- "공유해 준 템플릿 덕분에 즉시 복사해서 쓸 수 있어 유익했습니다."',
                    '운영진 평가 메모:\n- 2026년 4분기 우수 혁신 노하우 선정 유력. 타 본부 공유 권장 및 사내 기술 블로그 게재 추천.'
                ]
            );
        }
    }
}

async function getAllVenues() {
    const venues = await all(`SELECT * FROM venues ORDER BY id ASC`);
    const photos = await all(`SELECT * FROM venue_photos ORDER BY is_cover DESC, sort_order ASC, id ASC`);

    const photosByVenue = new Map();
    for (const p of photos) {
        if (!photosByVenue.has(p.venue_id)) photosByVenue.set(p.venue_id, []);
        photosByVenue.get(p.venue_id).push(p);
    }

    return venues.map((v) => ({
        ...v,
        facilities: safeJsonParse(v.facilities, []),
        photos: photosByVenue.get(v.id) || []
    }));
}

async function getVenueById(id) {
    const venue = await get(`SELECT * FROM venues WHERE id = ?`, [id]);
    if (!venue) return null;
    const photos = await all(
        `SELECT * FROM venue_photos WHERE venue_id = ? ORDER BY is_cover DESC, sort_order ASC, id ASC`,
        [id]
    );
    return {
        ...venue,
        facilities: safeJsonParse(venue.facilities, []),
        photos
    };
}

async function createVenue(data) {
    const facilitiesJson = JSON.stringify(Array.isArray(data.facilities) ? data.facilities : []);
    const res = await run(
        `INSERT INTO venues (name, category, address, detail_address, summary, description, transit_info, parking_info, facilities, notice, contact, map_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            data.name,
            data.category || '풋살장',
            data.address,
            data.detail_address || '',
            data.summary || '',
            data.description || '',
            data.transit_info || '',
            data.parking_info || '',
            facilitiesJson,
            data.notice || '',
            data.contact || '',
            data.map_url || ''
        ]
    );
    return getVenueById(res.lastID);
}

async function updateVenue(id, data) {
    const facilitiesJson = JSON.stringify(Array.isArray(data.facilities) ? data.facilities : []);
    await run(
        `UPDATE venues
         SET name = ?, category = ?, address = ?, detail_address = ?, summary = ?, description = ?,
             transit_info = ?, parking_info = ?, facilities = ?, notice = ?, contact = ?, map_url = ?
         WHERE id = ?`,
        [
            data.name,
            data.category || '풋살장',
            data.address,
            data.detail_address || '',
            data.summary || '',
            data.description || '',
            data.transit_info || '',
            data.parking_info || '',
            facilitiesJson,
            data.notice || '',
            data.contact || '',
            data.map_url || '',
            id
        ]
    );
    return getVenueById(id);
}

async function deleteVenue(id) {
    return run(`DELETE FROM venues WHERE id = ?`, [id]);
}

async function addVenuePhoto(venueId, imageUrl, caption = '', isCover = 0) {
    if (isCover) {
        await run(`UPDATE venue_photos SET is_cover = 0 WHERE venue_id = ?`, [venueId]);
    }
    const existing = await get(`SELECT COUNT(*) AS cnt FROM venue_photos WHERE venue_id = ?`, [venueId]);
    const cnt = existing ? parseInt(existing.cnt, 10) : 0;
    const coverFlag = cnt === 0 ? 1 : (isCover ? 1 : 0);
    const res = await run(
        `INSERT INTO venue_photos (venue_id, image_url, caption, is_cover, sort_order) VALUES (?, ?, ?, ?, ?)`,
        [venueId, imageUrl, caption, coverFlag, cnt + 1]
    );
    return get(`SELECT * FROM venue_photos WHERE id = ?`, [res.lastID]);
}

async function setCoverPhoto(venueId, photoId) {
    await run(`UPDATE venue_photos SET is_cover = 0 WHERE venue_id = ?`, [venueId]);
    await run(`UPDATE venue_photos SET is_cover = 1 WHERE id = ? AND venue_id = ?`, [photoId, venueId]);
    return getVenueById(venueId);
}

async function deleteVenuePhoto(photoId) {
    const photo = await get(`SELECT * FROM venue_photos WHERE id = ?`, [photoId]);
    if (!photo) return null;
    await run(`DELETE FROM venue_photos WHERE id = ?`, [photoId]);
    if (photo.is_cover) {
        const next = await get(`SELECT id FROM venue_photos WHERE venue_id = ? ORDER BY id ASC LIMIT 1`, [photo.venue_id]);
        if (next) {
            await run(`UPDATE venue_photos SET is_cover = 1 WHERE id = ?`, [next.id]);
        }
    }
    return photo;
}

function parseConfirmedOptionIds(scheduleRow) {
    let ids = [];
    if (scheduleRow && scheduleRow.confirmed_option_ids) {
        try {
            const parsed = JSON.parse(scheduleRow.confirmed_option_ids);
            if (Array.isArray(parsed)) {
                ids = parsed.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
            }
        } catch (_e) {
            ids = [];
        }
    }
    if (ids.length === 0 && scheduleRow && scheduleRow.confirmed_option_id) {
        const single = Number(scheduleRow.confirmed_option_id);
        if (Number.isInteger(single) && single > 0) ids = [single];
    }
    return Array.from(new Set(ids)).slice(0, 3);
}

async function getAllSchedules() {
    const schedules = await all(`
        SELECT s.*, v.name AS venue_name, v.address AS venue_address, v.category AS venue_category
        FROM schedules s
        LEFT JOIN venues v ON s.venue_id = v.id
        ORDER BY
            CASE s.status WHEN 'open' THEN 0 WHEN 'confirmed' THEN 1 ELSE 2 END,
            s.id DESC
    `);
    const options = await all(`SELECT * FROM schedule_options ORDER BY event_date ASC, start_time ASC, id ASC`);
    const votes = await all(`SELECT * FROM votes ORDER BY updated_at DESC, id DESC`);

    const votesByOption = new Map();
    for (const vote of votes) {
        if (!votesByOption.has(vote.option_id)) votesByOption.set(vote.option_id, []);
        votesByOption.get(vote.option_id).push(vote);
    }

    const optionsBySchedule = new Map();
    for (const opt of options) {
        const optVotes = votesByOption.get(opt.id) || [];
        const counts = { attending: 0, maybe: 0, absent: 0 };
        for (const v of optVotes) {
            if (counts[v.status] !== undefined) counts[v.status] += 1;
        }
        if (!optionsBySchedule.has(opt.schedule_id)) optionsBySchedule.set(opt.schedule_id, []);
        optionsBySchedule.get(opt.schedule_id).push({
            ...opt,
            counts,
            votes: optVotes
        });
    }

    return schedules.map((s) => {
        const sOptions = optionsBySchedule.get(s.id) || [];
        const uniqueMembers = new Set();
        for (const opt of sOptions) {
            for (const v of opt.votes) {
                uniqueMembers.add(v.employee_id || v.member_name);
            }
        }
        const confirmedIds = parseConfirmedOptionIds(s);
        return {
            ...s,
            confirmed_option_id: confirmedIds[0] || null,
            confirmed_option_ids: confirmedIds,
            participant_count: uniqueMembers.size,
            options: sOptions
        };
    });
}

async function getAllMembers() {
    return all(`
        SELECT employee_id, name, department, jersey_number, uniform_size, shoe_size, created_at, updated_at
        FROM members
        ORDER BY jersey_number ASC NULLS LAST, name ASC
    `);
}

async function upsertMemberInfo({ employee_id, name, jersey_number, uniform_size, shoe_size, department }) {
    const cleanEmpId = String(employee_id || '').trim();
    const cleanName = String(name || '').trim();
    const cleanSize = String(uniform_size || '').trim();
    const cleanShoeSize = String(shoe_size || '').trim();
    const cleanDept = String(department || '').trim();
    const parsedJersey = jersey_number !== '' && jersey_number !== null && jersey_number !== undefined
        ? Number(jersey_number)
        : null;
    const safeJersey = Number.isInteger(parsedJersey) && parsedJersey >= 0 ? parsedJersey : null;

    await pool.query(
        `INSERT INTO members (employee_id, name, department, jersey_number, uniform_size, shoe_size, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
         ON CONFLICT (employee_id) DO UPDATE SET
           name = EXCLUDED.name,
           department = CASE WHEN EXCLUDED.department <> '' THEN EXCLUDED.department ELSE members.department END,
           jersey_number = EXCLUDED.jersey_number,
           uniform_size = EXCLUDED.uniform_size,
           shoe_size = EXCLUDED.shoe_size,
           updated_at = CURRENT_TIMESTAMP`,
        [cleanEmpId, cleanName, cleanDept, safeJersey, cleanSize, cleanShoeSize]
    );
    return get(`SELECT employee_id, name, department, jersey_number, uniform_size, shoe_size, created_at, updated_at FROM members WHERE employee_id = ?`, [cleanEmpId]);
}

async function deleteMemberInfo(employeeId) {
    return run(`DELETE FROM members WHERE employee_id = ?`, [String(employeeId || '').trim()]);
}

async function loginMember({ employee_id, name, department }) {
    const cleanEmpId = String(employee_id || '').trim();
    const cleanName = String(name || '').trim();
    const cleanDept = String(department || '').trim();

    const existing = await get(`SELECT * FROM members WHERE employee_id = ?`, [cleanEmpId]);
    if (existing) {
        if (existing.name !== cleanName) {
            const err = new Error(`사번 '${cleanEmpId}'는 이미 '${existing.name}'님으로 등록되어 있습니다. 사번과 이름을 다시 확인해 주세요.`);
            err.statusCode = 409;
            throw err;
        }
        const nextDept = cleanDept || existing.department || '';
        await run(
            `UPDATE members SET department = ?, updated_at = CURRENT_TIMESTAMP WHERE employee_id = ?`,
            [nextDept, cleanEmpId]
        );
        return get(`SELECT * FROM members WHERE employee_id = ?`, [cleanEmpId]);
    }

    await run(
        `INSERT INTO members (employee_id, name, department) VALUES (?, ?, ?) RETURNING employee_id`,
        [cleanEmpId, cleanName, cleanDept]
    );
    return get(`SELECT * FROM members WHERE employee_id = ?`, [cleanEmpId]);
}

async function createSchedule(data) {
    const res = await run(
        `INSERT INTO schedules (title, activity_type, description, venue_id, deadline, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
            data.title,
            data.activity_type || '정기 모임',
            data.description || '',
            data.venue_id || null,
            data.deadline || '',
            'open',
            data.created_by || '회원'
        ]
    );
    const scheduleId = res.lastID;
    const options = Array.isArray(data.options) ? data.options : [];
    for (const opt of options) {
        if (!opt.event_date || !opt.start_time || !opt.end_time) continue;
        await run(
            `INSERT INTO schedule_options (schedule_id, event_date, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)`,
            [scheduleId, opt.event_date, opt.start_time, opt.end_time, opt.label || '']
        );
    }
    return scheduleId;
}

async function updateSchedule(id, data) {
    const existing = await get(`SELECT * FROM schedules WHERE id = ?`, [id]);
    if (!existing) throw new Error('일정을 찾을 수 없습니다.');

    await run(
        `UPDATE schedules
         SET title = ?, activity_type = ?, description = ?, venue_id = ?, deadline = ?
         WHERE id = ?`,
        [
            data.title,
            data.activity_type || '정기 모임',
            data.description || '',
            data.venue_id || null,
            data.deadline || '',
            id
        ]
    );

    const options = Array.isArray(data.options) ? data.options : [];
    const currentOptions = await all(`SELECT id FROM schedule_options WHERE schedule_id = ?`, [id]);
    const currentOptionIds = new Set(currentOptions.map((o) => o.id));
    const submittedOptionIds = new Set();

    for (const opt of options) {
        if (!opt.event_date || !opt.start_time || !opt.end_time) continue;
        const optId = opt.id ? Number(opt.id) : null;
        if (optId && currentOptionIds.has(optId)) {
            submittedOptionIds.add(optId);
            await run(
                `UPDATE schedule_options
                 SET event_date = ?, start_time = ?, end_time = ?, label = ?
                 WHERE id = ? AND schedule_id = ?`,
                [opt.event_date, opt.start_time, opt.end_time, opt.label || '', optId, id]
            );
        } else {
            const res = await run(
                `INSERT INTO schedule_options (schedule_id, event_date, start_time, end_time, label)
                 VALUES (?, ?, ?, ?, ?)`,
                [id, opt.event_date, opt.start_time, opt.end_time, opt.label || '']
            );
            submittedOptionIds.add(res.lastID);
        }
    }

    for (const curId of currentOptionIds) {
        if (!submittedOptionIds.has(curId)) {
            await run(`DELETE FROM schedule_options WHERE id = ? AND schedule_id = ?`, [curId, id]);
        }
    }

    return id;
}

async function updateScheduleStatus(id, status, confirmedOptionIds = undefined) {
    if (confirmedOptionIds === undefined) {
        await run(`UPDATE schedules SET status = ? WHERE id = ?`, [status, id]);
        return;
    }

    let ids = [];
    if (Array.isArray(confirmedOptionIds)) {
        ids = confirmedOptionIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
    } else if (confirmedOptionIds) {
        const single = Number(confirmedOptionIds);
        if (Number.isInteger(single) && single > 0) ids = [single];
    }
    ids = Array.from(new Set(ids)).slice(0, 3);

    const primaryId = ids.length > 0 ? ids[0] : null;
    await run(
        `UPDATE schedules SET status = ?, confirmed_option_id = ?, confirmed_option_ids = ? WHERE id = ?`,
        [status, primaryId, JSON.stringify(ids), id]
    );
}

async function deleteSchedule(id) {
    return run(`DELETE FROM schedules WHERE id = ?`, [id]);
}

async function upsertVote({ schedule_id, option_id, member_name, department, status, comment, employee_id = '' }) {
    const cleanEmpId = String(employee_id || '').trim();
    const cleanName = member_name.trim();

    const existing = await get(
        `SELECT id FROM votes WHERE option_id = ? AND (employee_id = ? OR member_name = ?)`,
        [option_id, cleanEmpId || cleanName, cleanName]
    );

    if (existing) {
        await run(
            `UPDATE votes SET department = ?, status = ?, comment = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [(department || '').trim(), status, (comment || '').trim(), existing.id]
        );
    } else {
        await run(
            `INSERT INTO votes (schedule_id, option_id, employee_id, member_name, department, status, comment, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
            [schedule_id, option_id, cleanEmpId, cleanName, (department || '').trim(), status, (comment || '').trim()]
        );
    }
}

async function deleteVote(optionId, memberName) {
    return run(`DELETE FROM votes WHERE option_id = ? AND member_name = ?`, [optionId, memberName.trim()]);
}

async function replaceMemberScheduleVotes(scheduleId, { employeeId, memberName, department, optionIds, comment = '' }) {
    const cleanEmpId = String(employeeId || '').trim();
    const cleanName = String(memberName || '').trim();
    const cleanDept = String(department || '').trim();
    const cleanComment = String(comment || '').trim();

    const validOpts = await all(`SELECT id FROM schedule_options WHERE schedule_id = ?`, [scheduleId]);
    const validSet = new Set(validOpts.map((o) => Number(o.id)));
    const uniqueSelected = Array.from(new Set((optionIds || []).map(Number).filter((id) => validSet.has(id))));

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await client.query(
            convertSql(`DELETE FROM votes WHERE schedule_id = ? AND employee_id = ?`),
            [scheduleId, cleanEmpId]
        );
        for (const optId of uniqueSelected) {
            await client.query(
                convertSql(`INSERT INTO votes (schedule_id, option_id, employee_id, member_name, department, status, comment, updated_at)
                 VALUES (?, ?, ?, ?, ?, 'attending', ?, CURRENT_TIMESTAMP)`),
                [scheduleId, optId, cleanEmpId, cleanName, cleanDept, cleanComment]
            );
        }
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

function safeJsonParse(str, fallback) {
    try {
        return JSON.parse(str);
    } catch {
        return fallback;
    }
}

async function getAllOrders() {
    return all(`SELECT * FROM orders ORDER BY created_at DESC, id DESC`);
}

async function createOrder({ item_type, quantity, size, name, employee_id, notes }) {
    const result = await run(
        `INSERT INTO orders (item_type, quantity, size, name, employee_id, notes, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, '신청접수', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [item_type, quantity, size, name, employee_id, notes || '']
    );
    return get(`SELECT * FROM orders WHERE id = ?`, [result.lastID]);
}

async function updateOrderStatus(id, status) {
    await run(
        `UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [status, id]
    );
    return get(`SELECT * FROM orders WHERE id = ?`, [id]);
}

async function updateOrder(id, { item_type, quantity, size, notes, status }) {
    await run(
        `UPDATE orders
         SET item_type = ?, quantity = ?, size = ?, notes = ?, status = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [item_type, quantity, size, notes || '', status || '신청접수', id]
    );
    return get(`SELECT * FROM orders WHERE id = ?`, [id]);
}

async function deleteOrder(id, employee_id) {
    if (employee_id) {
        return run(`DELETE FROM orders WHERE id = ? AND employee_id = ?`, [id, employee_id]);
    }
    return run(`DELETE FROM orders WHERE id = ?`, [id]);
}

// ===== 혁신 발표 및 설문 관리 함수 =====
async function getAllPresentations() {
    const rows = await all(`
        SELECT p.*,
               s.id AS survey_id,
               s.rating_score,
               s.applicability_score,
               s.response_count,
               s.positive_rate,
               s.qualitative_feedback,
               s.admin_notes,
               s.updated_at AS survey_updated_at
        FROM presentations p
        LEFT JOIN presentation_surveys s ON p.id = s.presentation_id
        ORDER BY p.event_date ASC, p.id DESC
    `);
    return rows.map((r) => ({
        ...r,
        problem_attachments: safeJsonParse(r.problem_attachments, [])
    }));
}

async function getPresentationById(id) {
    const row = await get(`
        SELECT p.*,
               s.id AS survey_id,
               s.rating_score,
               s.applicability_score,
               s.response_count,
               s.positive_rate,
               s.qualitative_feedback,
               s.admin_notes,
               s.updated_at AS survey_updated_at
        FROM presentations p
        LEFT JOIN presentation_surveys s ON p.id = s.presentation_id
        WHERE p.id = ?
    `, [id]);
    if (!row) return null;
    return {
        ...row,
        problem_attachments: safeJsonParse(row.problem_attachments, [])
    };
}

async function createPresentation({ event_date, presenter_name, department, employee_id, title, problem_def, problem_attachments, solution_knowhow, improvement_effect, shared_assets }) {
    const attachmentsJson = JSON.stringify(Array.isArray(problem_attachments) ? problem_attachments : []);
    const res = await run(
        `INSERT INTO presentations (
            event_date, presenter_name, department, employee_id, title,
            problem_def, problem_attachments, solution_knowhow, improvement_effect, shared_assets,
            created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [
            event_date,
            presenter_name,
            department || '',
            employee_id || '',
            title,
            problem_def,
            attachmentsJson,
            solution_knowhow,
            improvement_effect,
            shared_assets || ''
        ]
    );
    return getPresentationById(res.lastID);
}

async function updatePresentation(id, data) {
    const attachmentsJson = JSON.stringify(Array.isArray(data.problem_attachments) ? data.problem_attachments : []);
    await run(
        `UPDATE presentations
         SET event_date = ?, presenter_name = ?, department = ?, title = ?,
             problem_def = ?, problem_attachments = ?, solution_knowhow = ?,
             improvement_effect = ?, shared_assets = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
            data.event_date,
            data.presenter_name,
            data.department || '',
            data.title,
            data.problem_def,
            attachmentsJson,
            data.solution_knowhow,
            data.improvement_effect,
            data.shared_assets || '',
            id
        ]
    );
    return getPresentationById(id);
}

async function deletePresentation(id) {
    return run(`DELETE FROM presentations WHERE id = ?`, [id]);
}

async function upsertPresentationSurvey(presentationId, data) {
    const existing = await get(`SELECT id FROM presentation_surveys WHERE presentation_id = ?`, [presentationId]);
    const rating = data.rating_score !== undefined && data.rating_score !== '' ? Number(data.rating_score) : 5.0;
    const applicability = data.applicability_score !== undefined && data.applicability_score !== '' ? Number(data.applicability_score) : 5.0;
    const responseCount = data.response_count !== undefined && data.response_count !== '' ? parseInt(data.response_count, 10) : 0;
    const positiveRate = data.positive_rate !== undefined && data.positive_rate !== '' ? Number(data.positive_rate) : 100.0;
    const qualitative = (data.qualitative_feedback || '').trim();
    const adminNotes = (data.admin_notes || '').trim();

    if (existing) {
        await run(
            `UPDATE presentation_surveys
             SET rating_score = ?, applicability_score = ?, response_count = ?, positive_rate = ?, qualitative_feedback = ?, admin_notes = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [rating, applicability, responseCount, positiveRate, qualitative, adminNotes, existing.id]
        );
    } else {
        await run(
            `INSERT INTO presentation_surveys (presentation_id, rating_score, applicability_score, response_count, positive_rate, qualitative_feedback, admin_notes, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            [presentationId, rating, applicability, responseCount, positiveRate, qualitative, adminNotes]
        );
    }
    return getPresentationById(presentationId);
}

async function getFormationState() {
    const row = await get(`SELECT * FROM formations WHERE id = 1`);
    if (!row) {
        return {
            preset: '4-4-2',
            title: '11:11 경기 포메이션',
            slots: {},
            guests: [],
            positions: {},
            updated_by: '',
            updated_at: null
        };
    }
    let slots = {};
    let guests = [];
    let positions = {};
    try { slots = JSON.parse(row.slots_json || '{}') || {}; } catch (_e) { slots = {}; }
    try { guests = JSON.parse(row.guests_json || '[]') || []; } catch (_e) { guests = []; }
    try { positions = JSON.parse(row.positions_json || '{}') || {}; } catch (_e) { positions = {}; }
    return {
        preset: row.preset || '4-4-2',
        title: row.title || '11:11 경기 포메이션',
        slots,
        guests,
        positions,
        updated_by: row.updated_by || '',
        updated_at: row.updated_at || null
    };
}

async function saveFormationState({ preset, title, slots, guests, positions, updated_by }) {
    const safePreset = String(preset || '4-4-2').trim();
    const safeTitle = String(title || '11:11 경기 포메이션').trim();
    const slotsJson = JSON.stringify(slots && typeof slots === 'object' ? slots : {});
    const guestsJson = JSON.stringify(Array.isArray(guests) ? guests : []);
    const positionsJson = JSON.stringify(positions && typeof positions === 'object' ? positions : {});
    const safeUpdater = String(updated_by || '').trim();

    await pool.query(
        `INSERT INTO formations (id, preset, title, slots_json, guests_json, positions_json, updated_by, updated_at)
         VALUES (1, $1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO UPDATE SET
           preset = EXCLUDED.preset,
           title = EXCLUDED.title,
           slots_json = EXCLUDED.slots_json,
           guests_json = EXCLUDED.guests_json,
           positions_json = EXCLUDED.positions_json,
           updated_by = EXCLUDED.updated_by,
           updated_at = CURRENT_TIMESTAMP`,
        [safePreset, safeTitle, slotsJson, guestsJson, positionsJson, safeUpdater]
    );
    return getFormationState();
}

module.exports = {
    pool,
    initDatabase,
    getFormationState,
    saveFormationState,
    getAllMembers,
    upsertMemberInfo,
    deleteMemberInfo,
    loginMember,
    getAllVenues,
    getVenueById,
    createVenue,
    updateVenue,
    deleteVenue,
    addVenuePhoto,
    setCoverPhoto,
    deleteVenuePhoto,
    getAllSchedules,
    createSchedule,
    updateSchedule,
    updateScheduleStatus,
    deleteSchedule,
    upsertVote,
    deleteVote,
    replaceMemberScheduleVotes,
    getAllOrders,
    createOrder,
    updateOrder,
    updateOrderStatus,
    deleteOrder,
    getAllPresentations,
    getPresentationById,
    createPresentation,
    updatePresentation,
    deletePresentation,
    upsertPresentationSurvey
};
