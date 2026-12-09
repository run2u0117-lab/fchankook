# FC Hankook App

한국타이어 FC 한국 축구 동호회 일정 및 투표, 유니폼/용품 신청 관리 웹 애플리케이션입니다.

## 주요 기능
- **일정 및 매치 관리**: 정기 매치 등록, 장소 및 시간 안내
- **참여 투표 및 출석 체크**: 회원별 참석 여부 투표, 확정 일정 투표 누적 실적 자동 집계
- **용품 구입 신청**:
  - 신청 아이템: 유니폼 구입, 우수회원 신청, 축구 용품 신청
  - 유니폼 시안 이미지 및 사이즈 실측표 제공
  - 사이즈 선택 및 커스텀 마킹(비고) 지원
- **모바일 반응형 웹 UI**: 모바일 최적화 레이아웃 및 터치 친화적 인터페이스
- **팀 업무 혁신 & 노하우 발표 포털 (`/presentation.html`)**:
  - 원하는 날짜를 선택하여 팀원들이 발표 신청 및 노하우 등록
  - 표준 4대 포맷 규격 자동 정리 뷰 (문제 정의, 해결 노하우, 개선 효과, 공유 자산)
  - 현황 증빙 사진/영상/캡처 첨부 및 원클릭 마크다운/코드 복사 기능
  - **관리자 모드 (비밀번호: `innovation2027`)**:
    - 관리자 인증 후 각 발표 세션별 설문 조사 결과(만족도, 적용성, 응답자 수, 긍정 응답률, 청중 피드백, 관리자 총평) 입력 및 수정 권한 제공
- **Cloudflare 보안 터널 연동**: 내부망 서버와 외부 모바일 접근 지원

## 배포 및 실행 방법

### 1. Vercel + Supabase (추천 클라우드 환경)
1. **Supabase 프로젝트 생성**: [supabase.com](https://supabase.com)에서 무료 프로젝트 생성
2. **연결 문자열 확인**: `Project Settings` > `Database` > `Connection String` > `URI` (Transaction Pooler 포트 `6543` 권장)
3. **Vercel 환경 변수 등록**:
   - Vercel 프로젝트 대시보드 > `Settings` > `Environment Variables`
   - Key: `DATABASE_URL`
   - Value: `postgresql://postgres.[PROJECT_REF]:[PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres?sslmode=require`
4. 배포 시 Vercel 서버리스(`api/index.js`, `vercel.json`)를 통해 자동 배포 및 초기 테이블/데이터가 자동 생성됩니다.

### 2. 로컬 실행
```bash
# 패키지 설치
npm install

# .env 파일 생성 및 DATABASE_URL 설정
cp .env.example .env

# 서버 실행 (포트 3100)
npm start
# 또는
node server.js
```
