#!/usr/bin/env node
// GitHub Actions 의 changes job 이 쓴다: 기준...HEAD 에서 바뀐 파일로 프로필마다 빌드·테스트를 돌릴지 정해 $GITHUB_OUTPUT 에 쓴다.
// 프로필별 경로 규칙(glob)은 생성기(gen-github-actions)가 GitLab rules:changes 와 같은 규칙으로 만들어 환경변수 TDD_CHANGE_PATHS 로 넘긴다.
// 사용법: TDD_CHANGE_PATHS='{"<프로필>":["<glob>",...]}' node tools/tdd/changed-profiles.cjs origin/<기준 브랜치>
//   - 출력: <프로필>=true|false 줄. $GITHUB_OUTPUT 이 있으면 그 파일에 더하고, 없으면 표준 출력.
//   - 종료 코드: 0 정상, 2 사용법 오류(기준·규칙 없음, 규칙 형식 오류, git 오류)
'use strict';
const fs = require('fs');
const { execFileSync } = require('child_process');
const { matchAny } = require('./lib/tdd-config.cjs');

/** 바뀐 파일 목록과 프로필별 glob 으로 { 프로필: true|false } */
function matchProfiles(files, pathsMap) {
  const out = {};
  for (const [name, globs] of Object.entries(pathsMap)) out[name] = files.some((f) => matchAny(f, globs));
  return out;
}

function main() {
  const base = process.argv[2];
  if (!base || !process.env.TDD_CHANGE_PATHS) {
    console.error('사용법: TDD_CHANGE_PATHS=\'{"<프로필>":["<glob>"]}\' node changed-profiles.cjs origin/<기준 브랜치>');
    return 2;
  }
  let paths;
  try {
    paths = JSON.parse(process.env.TDD_CHANGE_PATHS);
    if (!paths || typeof paths !== 'object' || Array.isArray(paths) || !Object.values(paths).every((g) => Array.isArray(g))) throw new Error('{ "<프로필>": ["<glob>", ...] } 형식이 아닙니다');
  } catch (e) {
    console.error('ERROR: TDD_CHANGE_PATHS: ' + e.message);
    return 2;
  }
  let files;
  try {
    files = execFileSync('git', ['-c', 'core.quotepath=false', 'diff', '--name-only', `${base}...HEAD`], { encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch (e) {
    console.error(`ERROR: git diff ${base}...HEAD 실패 - 기준 브랜치를 fetch 했는지 확인하세요`);
    return 2;
  }
  const result = matchProfiles(files, paths);
  const lines = Object.entries(result).map(([k, v]) => `${k}=${v}`);
  for (const [k, v] of Object.entries(result)) console.log(`${k}: ${v ? '바뀜' : '바뀌지 않음'}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n');
  else console.log(lines.join('\n'));
  return 0;
}

module.exports = { matchProfiles };

if (require.main === module) process.exitCode = main();
