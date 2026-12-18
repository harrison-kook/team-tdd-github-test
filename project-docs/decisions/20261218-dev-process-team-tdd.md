---
title: team-tdd 표준으로 프로젝트를 만든다 — 구성·스택·협업 규칙
date: 2026-12-18
area: dev-process
ids: []
status: 확정
replaces: []
resolves: []
---

## 결정

프로젝트 생성 화면에서 고른 값이다.

- 프런트 web(`frontend/web`): React 18.3.1 · Vite 6 · Vitest · Testing Library (Node 26)
- DB: 없음
- 기본 브랜치: `main`
- 저장소 플랫폼: GitHub — PR(pull request, 규칙·스킬의 "MR"), `gh`, CI 는 GitHub Actions(`.github/workflows/team-tdd.yml`)
- 브랜치 이름: `feature/<2레벨기능ID>-<3레벨번호>-<계정>-<YYMMDD>` (예: `feature/AN1-1-hong-261208`). 기능ID 는 기능구성도 v0.1 의 2레벨 기능ID와 3레벨 기능 번호(예: AN1-1), 계정은 GitHub 계정, 날짜는 브랜치를 만든 날.
  기능 하나가 같은 2레벨 아래 3레벨 여러 개를 덮으면 2레벨 ID 브랜치를 쓴다(예: `feature/AN1-hong-261208`). 기능ID 의 점(.)은 브랜치에서 하이픈(-)으로 바꾼다(예: `AN1.1` → `feature/AN1-1-hong-261208`). 커밋·MR 제목에는 원래 기능ID(`AN1.1`)를 쓴다.
  기능ID 가 없는 공통 작업(공통 레이아웃·스타일·공통 컴포넌트·빌드 설정 등)은 `feature/common-<짧은 영문>-<계정>-<YYMMDD>` (예: `feature/common-layout-hong-261208`).
  버그 수정은 접두어만 `fix/`로 바꿔 같은 형식을 쓰고, 문서·설정은 `docs/`·`chore/` 뒤에 짧은 영문 이름을 쓴다.
- 식별자: 기능ID 는 기능구성도 v0.1 의 2레벨 기능ID와 3레벨 기능 번호(예: AN1-1). 브랜치·커밋·MR 에 기능ID 를 남긴다.
- 기준 문서 우선순위: 결정사항 (`project-docs/decisions/`) → 기능구성도 v0.1 (기능ID 기준)
- 개발 방식: team-tdd 표준(TDD, 스텁 → 테스트 → 구현 커밋, 역할 세션, 테스트 격리 검사). 프로필은 `tdd.config.json`.

## 이유

새 프로젝트를 팀 공통 표준(team-tdd 0.9.0)으로 시작하기 위해.

## 영향

CLAUDE.md, tdd.config.json, .github/workflows/team-tdd.yml, project-docs, tools/tdd 를 만들었다. 기준 문서 원본은 `project-docs/specs/`에 커밋한다.

## 관련

없음
