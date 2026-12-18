# 테스트·완료 기준 (TDD)

> team-tdd 표준 문서. 언어와 무관하며, 언어별 경로·명령은 루트의 `tdd.config.json`에 있다.

## 원칙
1. **Red** — 구현 전에 명세(기능 정의·화면 설계·결정)의 처리 내용과 권한 규칙을 테스트로 먼저 쓰고, 실패하는 것을 확인한다.
2. **Green** — 테스트를 통과시키는 최소한의 코드를 쓴다.
3. **Refactor** — 테스트가 통과한 상태에서 정리한다.

QA 가 따로 없다고 보고 테스트를 유일한 안전장치로 다룬다. 정상 경로뿐 아니라 **오류·경계값·권한(미로그인·권한 없음·상태별 제한)**을 테스트한다.

## 커밋 순서
1. **스텁** `chore:` — 구현 없이 시그니처만(함수·메서드·DTO·인터페이스, 본문은 "구현 전" 예외). 테스트가 컴파일·import 될 만큼만.
2. **테스트** `test:` — 명세와 스텁 시그니처만 보고 쓴다. 새 테스트가 실패하는 것을 확인한다. 사람이 리뷰한다(`write-spec-tests` 스킬).
3. **구현** `feat:`/`fix:` — 테스트를 통과시키는 구현만 한다. **구현 커밋은 테스트 파일을 건드리지 않는다.** 테스트가 틀렸다고 보이면 고치지 말고 보고한다(`implement-to-tests` 스킬).

커밋 제목은 `test(OR1):`, `chore(OR1):`처럼 범위를 붙여도 된다.

**기반 작업**(기능이 아닌 DB·공통 설정 등, 공통 작업 브랜치)도 test→구현 순서를 쓰면 구현 커밋 접두어는 `feat(<영역>):`(예: `feat(db):`)·`fix:`·`refactor:`다. 격리 검사는 `chore:`를 스텁으로 본다. 그래서 구현을 `chore:`로 커밋하면 Red 를 확인하지 않고 WARN 을 낸다.

## `tdd.config.json`
프로젝트의 프로필(언어·폴더 단위)마다 아래를 정한다. 역할 hook, 격리 검사, CI 가 모두 이 파일을 읽는다.

| 항목 | 뜻 |
|---|---|
| `main` / `test` | 구현·테스트 파일 경로(glob, 저장소 루트 기준). 테스트를 먼저 판별한다 |
| `dir` | 명령을 실행할 폴더 |
| `testCommand` / `buildCommand` | 전체 테스트 / CI 빌드 명령 |
| `compile` | (선택) Red 확인 전 테스트 컴파일. 실패하면 "스텁 누락"으로 본다 |
| `red` | 새 테스트만 실행하는 명령. `{each:--tests {class}}`, `{join:,:{name}}`, `{each:{file}}` |
| `redInclude` / `redExclude` | Red 확인 대상 테스트 거르기(예: DB 가 필요한 테스트 제외) |
| `clean` | (선택) 산출물 정리 명령. 격리 검사가 Red 확인에서 checkout 할 때마다(`compile` 앞)와 `--green`의 `testCommand` 앞에 돌린다(이전 커밋의 산출물·지운 매퍼·옛 마이그레이션 잔재 제거). java-maven 프리셋은 `./mvnw -q clean`(wrapper 가 없으면 `mvn -q clean`, `testCommand`와 같은 실행기). 실패하면 ERROR(종료 2), 실행기를 못 찾으면 그 이름을 보인다 |
| `isolation` | (선택) 격리 검사만 쓰는 값. 명령 덮어쓰기 `{ "red", "testCommand", "compile", "clean" }`(없는 항목은 프로필 값. 예: DB 없는 Maven 프로필 `"isolation": { "red": "./mvnw -B test -Pno-db -Dtest={join:,:{name}}", "testCommand": "./mvnw -B test -Pno-db" }`)와 아래 항목 |
| `isolation.env` | (선택) Red 확인 단계 명령(`clean`·`compile`·`red`)에 넘기는 환경변수 객체. `--green`에는 넣지 않는다. 출력에는 이름만 보인다. 비밀값은 직접 적지 않는다(WARN) |
| `isolation.requirePaths` | (선택) 시작 점검: 프로필 폴더 기준으로 있어야 하는 경로. 없으면 checkout·Red 전에 ERROR(종료 2). JS 프리셋은 `["node_modules"]` |
| `isolation.preflight` | (선택) 시작 점검 명령 배열. checkout 전에 차례로 돌려 0 이 아니면 ERROR(종료 2). 예: DB 접속 수 여유를 보는 프로젝트 스크립트 |
| `isolation.commentPrefixes` | (선택) 주석 판정 접두어(기본 `//` `/*` `*` `*/` `#` `--` `<!--` `-->`). 아래 "주석·공백만" 판정에 쓴다 |

## 생성 CI 확장 지점
생성 CI(GitLab `.gitlab-ci.yml`, GitHub `.github/workflows/team-tdd.yml`)는 `tdd.config.json`으로 다시 만든다(init-project). 아래는 GitLab 기준이고, GitHub 차이는 끝의 "GitHub Actions"에 있다. 생성본을 손으로 고치면 재생성 때 사라지므로 아래 두 곳에 둔다.

- 프로필별 `ci`: 그 프로필의 빌드 작업과 `test-isolation-<프로필>` 작업에 함께 들어간다.
  ```json
  "ci": {
    "services": ["postgres:16"],
    "variables": { "POSTGRES_DB": "order", "DB_PASSWORD": "$CI_DB_PASSWORD" },
    "scriptBefore": ["./scripts/wait-db.sh"],
    "scriptAfter": [],
    "isolationImage": "<JDK 와 Node 18+ 가 든 이미지:태그>"
  }
  ```
  `scriptBefore`·`scriptAfter`는 빌드·격리 검사 명령의 앞뒤에 붙는다(생성 CI 에는 따옴표 문자열로 들어가 `:`·`#`가 든 명령도 그대로다). `scriptAfter`는 같은 `script` 안이라 앞의 빌드·격리 검사가 실패하면 실행되지 않는다. 실패해도 돌아야 하는 정리라면 `.gitlab-ci.local.yml`의 `after_script`가 맞다(생성 작업에 `after_script`가 없을 때). `isolationImage`는 격리 검사 작업만 쓰는 이미지다. 격리 검사 작업은 이미지에 node 가 없으면 apt 로 설치하는데 버전이 이미지마다 달라, Node 18 미만이면 멈춘다. 그때 Node 18+ 가 든 이미지(태그 고정)를 준다. `isolationAllowEnvError`(참거짓, 기본 `false`)는 아래 "외부 의존(DB 등) 테스트"를 본다.
- `.gitlab-ci.local.yml`: 있으면 생성본이 include 한다. 새 작업이나 생성 작업에 **없는** 키(예: `tags`)를 더할 때 쓴다. GitLab 은 include 한 파일보다 `.gitlab-ci.yml`의 값을 우선하므로, 생성 작업에 이미 있는 키(`script`·`image` 등)는 이 파일로 덮어쓸 수 없다. 그런 것은 `profiles[].ci`나 프로필 명령으로 바꾼다.
- **비밀값은 GitLab CI 변수로** 둔다(설정 > CI/CD > 변수, masked). `tdd.config.json`은 커밋되므로 `PASSWORD`·`TOKEN`·`SECRET`·`API_KEY` 같은 이름의 변수에 값을 직접 적거나, 이름과 상관없이 주소 값에 `://사용자:비밀번호@`를 적으면(`services` 객체의 `variables`도) 생성기와 격리 검사가 WARN 을 낸다. `$CI_DB_PASSWORD`처럼 참조로 쓴다(주소 안에서도 `postgres://app:$CI_DB_PASSWORD@db/order`). `scriptBefore` 같은 명령 안의 비밀값은 검사하지 않는다.
- **GitHub Actions**(`tdd.config.json`의 `"platform": "github"`): 생성 워크플로는 `.github/workflows/team-tdd.yml` 하나다. job 은 `changes`(PR 에서 바뀐 프로필 판정, `tools/tdd/changed-profiles.cjs`) · `<프로필>`(빌드·테스트) · `test-isolation-<프로필>`(PR 만) · `team-tdd`(결과 모음). 기본 브랜치 보호(또는 규칙 세트)의 필수 체크는 `team-tdd` 하나만 지정한다(바뀌지 않은 프로필 job 이 건너뛰어져도 `team-tdd`가 결과를 모은다).
  - `profiles[].ci`는 같은 키를 쓴다. Actions 에는 include 가 없어 `.gitlab-ci.local.yml` 대신 **다른 워크플로 파일**(`.github/workflows/<이름>.yml`)에 손 작업을 둔다. 생성 파일은 손으로 고치지 않는다.
  - 비밀값은 **Actions secrets**(설정 > Secrets and variables > Actions)로 두고 `$DB_PASSWORD`처럼 참조한다. 생성기가 `${{ secrets.DB_PASSWORD }}`로 바꾼다. `$CI_PROJECT_DIR`은 `$GITHUB_WORKSPACE`로 바꿔 주지만 그 밖의 `$CI_*`(GitLab 변수)는 GitHub 에 없어 생성 오류다. 비밀값 이름은 `CI_`로 시작하지 않게 짓는다.
  - `services`는 같은 형식(`"postgres:16"`, `{ name, alias, variables }`)이고 호스트 이름도 GitLab 과 같다(`postgres`, 또는 `alias`). Actions 는 서비스가 준비될 때까지 기다리려면 상태 확인이 있어야 해서, postgres·mysql·mariadb·redis 는 생성기가 넣고 그 밖의 이미지는 서비스 객체에 GitHub 전용 `options`(예: `"--health-cmd 'curl -f localhost' --health-interval 5s"`)를 준다. GitLab 생성기는 `options`를 빼고 경고한다. `command`·`entrypoint`는 GitHub 에서 생성 오류다.
  - `isolationAllowEnvError: true`면 격리 검사의 종료 2 만 경고 주석과 함께 통과(초록)로 보인다. 종료 1 은 실패다.
  - 실제 GitHub 실행 확인: 실제 GitHub에서 S1~S8 확인함 — **확인 전**(표준 출시 전에 확인한다). 그전까지 표준이 보장하는 것은 생성 YAML 의 로컬 구조 검사다. 첫 PR 의 Actions 결과를 확인한다.

## 스타일 커밋
- 접두어 `style:`(범위를 붙여 `style(OR1):`). **동작이 바뀌지 않는** 보기 변경만: CSS·스타일 파일, 클래스 이름, 여백·색·글꼴, 마크업의 장식 요소. 화면설계서 대조에서 나온 차이를 고칠 때 주로 쓴다.
- **동작이 바뀌면**(보이는 항목·문구·상태·순서가 바뀌어 테스트로 확인할 수 있는 것) 스타일이 아니다. test→feat 순환으로 한다.
- 순서: 그 기능의 `feat:` **뒤**에 둔다. `style:`도 구현 파일을 바꾸므로 격리 검사는 구현 커밋으로 센다. `test:`보다 앞에 오면 그 뒤의 `test:`가 "구현 이후 테스트"가 되어 WARN(기존 테스트 변경, 뒤에 구현이 없으면 Red 확인 생략)이 난다. `style:` 커밋은 테스트 파일을 바꾸지 않는다(바꾸면 FAIL).
- 담당: TDD 진행 표시가 있는 동안(구현 단계)은 implementer 에이전트가 `feat:` 다음 커밋으로 한다(메인 세션은 hook 이 막는다). 구현이 끝나 진행 표시를 지운 뒤(화면 대조 차이 고치기 등)에는 메인 세션이 해도 된다. 어느 쪽이든 고칠 차이는 결정이 있는 것만이다.

## 테스트 격리 검사
```bash
node tools/tdd/check-test-isolation.cjs origin/main     # 작업 변경은 먼저 커밋
```
- `test:`가 아닌 커밋(`chore:` 스텁·`feat:`·`fix:`·`style:` 모두)이 테스트 파일을 바꾸면 **FAIL**. 구현으로 세는 것은 `chore:`가 아닌 커밋의 구현 파일 변경이다(Red 확인 순환을 나누는 기준).
- 구현 전 마지막 `test:` 커밋에서 새 테스트가 **실패해야**(Red) 통과. 처음부터 통과하면 FAIL.
- 구현 커밋이 없는 MR(테스트 정리·기존 기능 테스트 보강)은 Red 확인을 생략한다.
- 구현 이후의 `test:` 커밋은 WARN(리뷰어 확인). 기존 테스트에서 줄을 지우거나 고치면 WARN, 줄 추가만이면 INFO, 바뀐 줄이 모두 빈 줄·주석이면(공백 차이 무시, 접두어는 `isolation.commentPrefixes`) INFO "주석·공백만"이다.
- **회귀 가드 test**: 구현 전부터 통과하는 것이 정상인 회귀 방지 테스트는 범위에 `guard`를 넣어 커밋한다: `test(guard):`, 기능ID 와 함께 `test(OR1,guard):`. 그 커밋의 테스트는 Red 대상이 아니고 INFO 로 남는다(리뷰어가 가드 이유를 본다). 새 동작의 테스트를 가드로 커밋하지 않는다. 가드라도 기존 테스트의 줄을 지우거나 고치면 WARN 이고, 가드 바로 뒤의 구현 커밋은 Red 를 확인할 test 가 없어 WARN 이다.
- **사람 리뷰 게이트**: `test:` 커밋 직후(구현 전)에는 `--red-only`로 새 테스트가 Red 인지 먼저 본다(HEAD 가 `test:` 커밋이어야 한다. 마지막 구현 이후의 `test:` 커밋들만 본다). 구현 뒤에는 옵션 없이(또는 `--green`) 돌린다.
- `--green`은 HEAD 의 `testCommand`도 돌린다. **바뀐 프로필만** 돈다: `origin/<기본 브랜치>...HEAD`에서 바뀐 파일이 그 프로필의 `main`·`test`에 들거나, 루트가 아닌 프로필이면 `dir` 아래에 있을 때(빌드 파일 포함). `tdd.config.json`이 바뀌면 모든 프로필. 건너뛴 프로필은 INFO 로 알린다. 모든 프로필은 `--green-all`, 한 프로필은 `--profile <이름>`.
- 시작 점검: checkout 전에 Red·Green 대상 프로필의 `isolation.requirePaths`(예: `node_modules`)와 `isolation.preflight`를 본다. 실패하면 Red 를 돌리지 않고 ERROR(종료 2).
- 통과 줄에 확인한 HEAD 와 기준의 짧은 해시가 나온다(`OK: 테스트 격리 검사 통과 (HEAD 1a2b3c4d, 기준 origin/main 5e6f7a8b)`). MR HEAD 가 이와 다르면 `review-mr`의 규칙을 따른다.
- 격리 검사의 checkout 은 저장소 훅을 돌리지 않고, `git lfs`가 없으면 LFS filter 도 끈다(git-lfs 없는 CI 이미지의 LFS 훅 실패 방지).

### 외부 의존(DB 등) 테스트
- 러너 요약의 건너뜀(skipped)은 실패·통과와 따로 센다. 새 테스트가 **모두 건너뛰어졌으면**(DB 없는 CI 프로필·조건부 실행) Red 도 "구현 전에도 통과"도 아니라 **WARN**(건너뛴 테스트 이름, 못 찾으면 파일)이다. 이때는 DB 가 있는 환경에서 로컬로 Red 를 확인해 그 결과를 MR 설명에 붙인다. 실패와 건너뜀이 섞이면 Red 로 보고 건너뜀 수를 INFO 로 알린다.
- 늘 빼야 하는 테스트(파일 단위)는 `redExclude`에 넣는다.
- DB 없이 돌 수 있는 별도 프로필·옵션이 있으면 `isolation`으로 격리 검사의 Red·`--green` 명령을 바꾼다(예: Maven `-P<프로필>`). 그 프로필에서 건너뛴 새 테스트는 위의 WARN 이 된다.
- 권장 순서: 1) CI 용 격리 검사 명령(`isolation`)과 건너뛰기로 외부 의존 테스트를 빼고, 건너뛴 새 테스트는 위의 WARN 대로 로컬 Red 결과를 붙인다. 2) 그래도 CI 격리 검사가 환경 오류(ERROR, 종료 2)로 멈추면 **최후 수단**으로 그 프로필에 `"ci": { "isolationAllowEnvError": true }`를 준다. 생성 CI 의 `test-isolation-<프로필>` 작업에 `allow_failure: { exit_codes: [2] }`가 들어가 종료 2 만 경고로 넘어간다(FAIL, 종료 1 은 그대로 막는다). 이때 CI 는 Red 를 확인하지 못하므로 DB 가 있는 환경에서 돌린 로컬 Red 결과를 MR 설명에 붙인다.
- 다른 라인이 이미 공유 테스트 DB 에 적용한 마이그레이션 때문에 옛 `test:` 커밋에서 마이그레이션 검증이 실패하면, Red 단계에만 검증 완화를 준다. 예(Spring·Flyway): `"isolation": { "env": { "SPRING_FLYWAY_IGNORE_MIGRATION_PATTERNS": "*:missing,*:future" } }`. `--green`(HEAD)에는 들어가지 않아 정상 검증은 그대로 돈다. 러너 인자 형식과 무관하게 환경변수로 넘기므로 다른 언어·도구도 같은 방식으로 쓴다.
- MR 파이프라인의 `test-isolation-<프로필>` 작업에서 자동으로 돈다.

한계: 기존 테스트 파일에 테스트를 추가했다면 그 파일에서 하나라도 실패하면 Red 로 본다.

## 병렬 라인 DB 규칙
여러 라인(병렬 작업)이 같은 DB·같은 마이그레이션 순서를 쓸 때 서로의 테스트를 깨뜨리지 않게 한다. 예시는 Spring·Flyway·Maven 이지만 규칙은 도구와 무관하다.

1. **마이그레이션 버전은 파일을 만드는 순간의 실제 시각**(분 단위, 예 `V202612181437__order_table.sql`)으로 쓴다. 정각·반올림 금지. 사례: 같은 날 두 라인이 모두 정각 `1100`을 골라 버전이 겹쳤다.
2. **머지 직전에** main 최신을 반영한 뒤, 내 마이그레이션 버전이 main 의 최신 버전보다 큰지 확인한다. 작으면 새 시각으로 이름을 바꾼다(`sync-with-main` 스킬).
3. 마이그레이션·매퍼 파일 이름을 바꾸거나 지우면 빌드 산출물을 정리한다(`mvn clean` 등). 격리 검사는 프로필 `clean`으로 자동으로 한다.
4. **스텁 시그니처 확인 전**에는 새 마이그레이션을 공유 테스트 DB 에 적용하지 않는다. 버리는 DB(로컬 컨테이너·라인 전용 스키마)에서만 돌린다.
5. 라인마다 테스트 DB(또는 스키마)를 나눈다. 테스트 데이터는 라인·기능별 고정 ID 로 넣고 다른 데이터를 지우지 않는다(전체 삭제·TRUNCATE 금지). 겹치는 ID·전체 삭제는 다른 라인의 테스트를 실패시킨다.
6. 테스트 프로필의 커넥션 풀을 작게 한다(예 Spring `spring.datasource.hikari.maximum-pool-size=2`). 그래도 DB 접속 수가 모자라면 같은 DB 를 쓰는 테스트를 동시에 돌리지 않게 조율한다. 격리 검사 전에 접속 수를 보려면 `isolation.preflight`에 프로젝트 점검 명령을 둔다.

## 완료 기준
기능 완료 = 명세의 기능이 모두 동작 + 권한 규칙 확인 + 테스트 통과 + (화면이면) 화면 설계와 문구 일치.
