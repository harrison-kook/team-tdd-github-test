# verify-gh

> 팀 공통 규칙(TDD·가정 금지·push 허락·MR·보안)은 **team-tdd 플러그인**이 세션 시작 때 넣는다. 이 파일에는 **이 프로젝트에만 해당하는 것**을 쓴다. 공통 규칙과 다르면 이 파일이 우선한다.
> 플러그인이 설치되지 않은 팀원은 `project-docs/guide/team-setup.md`를 먼저 본다.
> **플러그인 로드 확인(AI):** 세션 맥락에 "팀 공통 규칙 (team-tdd 플러그인)"이 없거나 `team-tdd:` 스킬이 보이지 않으면 이 세션에 플러그인이 로드되지 않은 것이다. 스킬 내용을 짐작해 흉내 내지 말고, 작업 전에 사용자에게 알린다: "team-tdd 플러그인이 이 세션에 없다. `project-docs/guide/team-setup.md` 2절대로 설치하고 새 세션을 연다."

## 프로젝트 개요
team-tdd GitHub 지원 확인용 표본

- 저장소 폴더: `verify-gh`

## 구성과 명령 (`tdd.config.json`)
| 프로필 | 폴더 | 테스트 | 빌드(CI) | 실행 |
|---|---|---|---|---|
| web | `frontend/web` | `npm test` | `npm test && npm run build` | `npm run dev` |

- 테스트 격리 검사(MR 전, 작업 변경은 먼저 커밋): `node tools/tdd/check-test-isolation.cjs origin/main`
- 결정·미결 목록: `node tools/tdd/list-docs.cjs` (`--open` 미결, `--id <ID>` ID 로 찾기)

## 기준 문서와 우선순위
문서끼리 다를 때는 아래 순서로 따른다.
1. 결정사항 (`project-docs/decisions/`)
2. 기능구성도 v0.1 (기능ID 기준)

- 원본 파일 위치: `project-docs/specs/` (결정사항 제외). 이름·버전을 위 목록과 맞춘다. 넣는 법은 [project-docs/specs/README.md](project-docs/specs/README.md).

## 협업 규칙 (이 프로젝트)
- 기본 브랜치: `main`
- 브랜치 이름: `feature/<2레벨기능ID>-<3레벨번호>-<계정>-<YYMMDD>` (예: `feature/AN1-1-hong-261208`). 기능ID 는 기능구성도 v0.1 의 2레벨 기능ID와 3레벨 기능 번호(예: AN1-1), 계정은 GitHub 계정, 날짜는 브랜치를 만든 날.
  기능 하나가 같은 2레벨 아래 3레벨 여러 개를 덮으면 2레벨 ID 브랜치를 쓴다(예: `feature/AN1-hong-261208`). 기능ID 의 점(.)은 브랜치에서 하이픈(-)으로 바꾼다(예: `AN1.1` → `feature/AN1-1-hong-261208`). 커밋·MR 제목에는 원래 기능ID(`AN1.1`)를 쓴다.
  기능ID 가 없는 공통 작업(공통 레이아웃·스타일·공통 컴포넌트·빌드 설정 등)은 `feature/common-<짧은 영문>-<계정>-<YYMMDD>` (예: `feature/common-layout-hong-261208`).
  버그 수정은 접두어만 `fix/`로 바꿔 같은 형식을 쓰고, 문서·설정은 `docs/`·`chore/` 뒤에 짧은 영문 이름을 쓴다.
- 식별자(기능ID·화면ID 등): 기능ID 는 기능구성도 v0.1 의 2레벨 기능ID와 3레벨 기능 번호(예: AN1-1). 브랜치·커밋·MR 에 기능ID 를 남긴다.
- 저장소 플랫폼: GitHub — PR(pull request, 규칙·스킬의 "MR"), `gh`, CI 는 GitHub Actions(`.github/workflows/team-tdd.yml`)
- 자동 머지 예약: 허용 — 사용자가 PR 생성을 요청하면 필수 체크 `team-tdd` 성공 조건으로 예약한다(`gh pr merge <번호> --auto --merge --match-head-commit <HEAD 해시>`, `write-mr-description` "자동 머지 예약" 순서, 머지 방식을 바꾸려면 `--merge`를 `--squash`·`--rebase`로 고쳐 적는다). 저장소 설정(자동 머지 허용, 기본 브랜치 필수 체크 `team-tdd`)이 맞지 않으면 예약하지 않고 알린다. 체크가 실패하면 다시 push 하지 않고 알린다.

## 기술 스택과 코딩 규칙
- 프런트 web(`frontend/web`): React 18.3.1 · Vite 6 · Vitest · Testing Library (Node 26)
- DB: 없음
- API 문서 도구: 해당 없음(백엔드 없음)
- 코드 영역별 규칙은 `.claude/rules/<영역>.md`에 두고 머리말 `paths:`로 그 코드를 열 때만 읽히게 한다(예: `.claude/rules/_example.md`).

## 상세 문서 (해당 작업을 할 때 먼저 읽는다)
| 작업 | 읽을 문서 |
|---|---|
| 테스트 작성·완료 판단(TDD) | [project-docs/guide/tdd.md](project-docs/guide/tdd.md) |
| 테스트·구현 역할(에이전트·역할 세션), Claude 요청 예시 | [project-docs/guide/dev-workflow.md](project-docs/guide/dev-workflow.md) |
| 팀원 개인 설정(플러그인·MR(PR) 도구·역할 세션) | [project-docs/guide/team-setup.md](project-docs/guide/team-setup.md) |
| 기능을 만들거나 고치기 전(관련 결정 확인), 결정·미결 기록 | [project-docs/decisions/README.md](project-docs/decisions/README.md), `record-decision` 스킬 |
| 반복 절차 | 스킬 `/team-tdd:<이름>`: `new-feature`, `write-spec-tests`, `implement-to-tests`, `record-decision`, `compare-screens`(화면 대조), `db-script`(DB 스크립트, 실행은 사람), `review-mr`, `write-mr-description`, `after-merge`, `sync-with-main` |
