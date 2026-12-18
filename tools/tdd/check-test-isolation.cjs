#!/usr/bin/env node
// 테스트 격리 검사: 구현 커밋이 테스트를 바꾸지 않았는지, 구현 전 테스트가 Red(실패)였는지 확인한다.
// 언어와 무관하다. 무엇이 테스트·구현인지, Red 를 어떻게 확인하는지는 프로젝트 루트의 tdd.config.json 이 정한다.
//
// 사용법: node tools/tdd/check-test-isolation.cjs origin/<기본 브랜치> [--profile <이름>] [--green | --green-all | --red-only] [--verbose]
//   - 작업 변경은 먼저 커밋한다(Red 확인 때 커밋을 checkout 한다).
//   - test→feat 순환을 여러 번 해도 순환마다 그 test: 커밋에서 새·바뀐 테스트의 Red 를 확인한다.
//   - 구현 이후 순환의 test: 커밋이 이미 있던 테스트를 바꾸면 막지 않고 파일별 +추가/-삭제 줄 수와 함께 남긴다:
//     줄을 지운 수정(M)·삭제(D)·바이너리는 WARN(리뷰어 확인), 줄 추가만 한 수정은 INFO.
//   - --red-only: 사람 리뷰 게이트(test: 커밋 직후, 구현 전)용. HEAD 가 test: 커밋이어야 하고, 마지막 구현 커밋 이후
//     test: 커밋들(사이의 chore: 스텁 포함)이 더하거나 바꾼 테스트의 Red 만 확인한다. 커밋 규칙 검사는 그대로 한다.
//   - --green: 마지막에 HEAD 에서 testCommand 가 통과하는지도 본다. 기준...HEAD 에서 바뀐 파일이 있는 프로필만(그 프로필 main·test glob,
//     루트가 아닌 프로필은 dir 아래 파일, 루트 프로필은 어느 프로필에도 속하지 않는 파일(루트 빌드 파일 등), 옮긴 파일은 옛 경로도,
//     tdd.config.json 이 바뀌면 모두). --green-all 은 모든 프로필(--green 과 함께 쓸 수 없다). --profile 이 있으면 그 프로필만.
//   - --verbose: 명령 출력을 모두 보여 준다(기본은 요약).
//   - 프로필 clean 은 Red checkout 마다·Green 전에, isolation.env 는 Red 단계 명령에, isolation.requirePaths·preflight 는 checkout 전 시작 점검에 쓴다.
//   - 범위에 guard 가 있는 test 커밋(test(guard):, test(OR1,guard):)은 회귀 가드: Red 대상이 아니다(INFO).
//   - Red 는 러너의 테스트 단위 실패 요약(실패 1개 이상)으로 판정한다. 요약이 없거나 실패 0개면 실행 실패로 보고 종료 코드 2.
//   - 새 테스트가 모두 건너뛰어졌으면(외부 의존이 없어 조건·프로필로 건너뜀) FAIL 이 아니라 WARN(건너뛴 테스트 이름, 못 찾으면 파일).
//   - 프로필의 isolation.red·testCommand·compile 이 있으면 격리 검사는 그 명령을 쓴다(예: DB 없는 환경용 프로필).
//   - 종료 코드: 0 통과, 1 규칙 위반, 2 실행 불가(설정 없음·사용법 오류·커밋 안 한 변경·테스트 실행 실패)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { loadConfig, classify, redTargets, isolationCommands, secretVariableWarnings, expandTemplate, parseTestSummary, CONFIG_FILE } = require('./lib/tdd-config.cjs');

const TEST_RE = /^test(\([^)]*\))?:/;
const STUB_RE = /^chore(\([^)]*\))?:/;
/** 회귀 가드 test: 범위에 guard 토큰(test(guard):, test(OR1,guard):). 구현 전부터 통과하는 것이 정상이라 Red 대상이 아니다. */
const isGuard = (subject) => {
  const m = /^test\(([^)]*)\):/.exec(subject);
  return !!m && m[1].split(',').map((x) => x.trim()).includes('guard');
};
/** 주석 판정 기본 접두어(프로필 isolation.commentPrefixes 로 바꾼다). "*" 로 시작하는 줄은 /* 블록 안일 때만 주석으로 센다. SQL 의 "--" 는 commentPrefixes 로 넣는다 */
const DEFAULT_COMMENT_PREFIXES = ['//', '/*', '*/', '#', '<!--', '-->'];

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const lines = (s) => s.split(/\r?\n/).filter(Boolean);

/** 커밋에 파일이 있는지(없을 때 git 의 "fatal: path ... does not exist" 를 찍지 않는다) */
function existsAt(sha, file) {
  try {
    execFileSync('git', ['cat-file', '-e', `${sha}:${file}`], { stdio: ['ignore', 'ignore', 'ignore'] });
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * 커밋이 파일에서 바꾼 줄이 모두 빈 줄·주석인지(공백 차이는 무시). 여러 줄 문자열·docstring 은 가르지 못한다(그때는 false → WARN).
 */
function commentOnly(sha, file, profile) {
  const prefixes = (profile && profile.isolation && profile.isolation.commentPrefixes) || DEFAULT_COMMENT_PREFIXES;
  let diff;
  try {
    diff = execFileSync('git', ['diff', '-U0', '-w', '--no-color', '--no-ext-diff', `${sha}^`, sha, '--', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    return false;
  }
  // /* 블록 안 줄 번호(옛·새 파일). 기본 접두어일 때만 "*" 줄을 블록 안에서 주석으로 센다
  const useBlock = prefixes === DEFAULT_COMMENT_PREFIXES;
  const blockLines = (rev) => {
    const inside = new Set();
    if (!useBlock || !existsAt(rev, file)) return inside;
    let open = false;
    git('show', `${rev}:${file}`)
      .split(/\r?\n/)
      .forEach((raw, i) => {
        const t = raw.trim();
        if (open) inside.add(i + 1);
        if (!open && t.startsWith('/*') && !t.includes('*/', 2)) open = true;
        else if (open && t.includes('*/')) open = false;
      });
    return inside;
  };
  const oldBlock = blockLines(`${sha}^`);
  const newBlock = blockLines(sha);
  let inHunk = false;
  let oldNo = 0;
  let newNo = 0;
  for (const l of diff.split(/\r?\n/)) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(l);
    if (h) {
      inHunk = true;
      oldNo = Number(h[1]);
      newNo = Number(h[2]);
      continue;
    }
    if (!inHunk || !/^[+-]/.test(l)) continue;
    const plus = l[0] === '+';
    const no = plus ? newNo++ : oldNo++;
    const t = l.slice(1).trim();
    if (!t || prefixes.some((x) => t.startsWith(x))) continue;
    if (useBlock && t.startsWith('*') && (plus ? newBlock : oldBlock).has(no)) continue;
    return false;
  }
  return true;
}

let hooksDir = null;
let lfsOff = null;
/**
 * 격리 검사의 checkout: 저장소 훅을 돌리지 않는다(core.hooksPath 를 빈 임시 폴더로). CI 에서 Runner 가 깐 LFS 훅이
 * git-lfs 없는 작업 이미지에서 실패하는 것을 막는다. git-lfs 가 없으면 LFS filter 도 끈다(포인터 파일 그대로).
 */
function checkout(ref) {
  if (!hooksDir) hooksDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdd-iso-hooks-'));
  if (lfsOff === null) lfsOff = spawnSync('git', ['lfs', 'version'], { stdio: 'ignore' }).status !== 0;
  const lfs = lfsOff ? ['-c', 'filter.lfs.required=false', '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.process='] : [];
  git('-c', `core.hooksPath=${hooksDir}`, ...lfs, 'checkout', '-q', ref);
}

function cleanupHooksDir() {
  if (hooksDir) fs.rmSync(hooksDir, { recursive: true, force: true });
  hooksDir = null;
}

/** 프로필 명령은 POSIX 셸로 돌린다. Windows 에서는 Git for Windows 의 bash 를 찾아 쓴다(PATH 의 bash 는 WSL 일 수 있다). */
function shell() {
  if (process.platform !== 'win32') return { file: '/bin/sh', args: ['-c'] };
  try {
    const execPath = git('--exec-path'); // 예: C:/Program Files/Git/mingw64/libexec/git-core
    const bash = path.join(execPath, '..', '..', '..', 'bin', 'bash.exe');
    if (require('fs').existsSync(bash)) return { file: bash, args: ['-c'] };
  } catch (e) {
    /* 아래로 */
  }
  return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c'] };
}

let verbose = false;
const TAIL_LINES = 40;

/** 명령을 돌린다. 기본은 출력을 모아 두었다가 실패를 알릴 때만 끝부분을 보여 주고, --verbose 면 그대로 흘려보낸다. */
function run(command, cwd, env) {
  const sh = shell();
  if (verbose) console.log(`$ ${command}`);
  // --verbose 여도 출력을 모은다(Red 판정에 러너의 테스트 실패 요약이 필요하다). 모은 뒤 그대로 보여 준다.
  const opts = { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 };
  if (env) opts.env = { ...process.env, ...Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)])) };
  const r = spawnSync(sh.file, [...sh.args, command], opts);
  const output = `${r.stdout || ''}${r.stderr || ''}${r.error ? String(r.error) : ''}`;
  if (verbose) process.stdout.write(output);
  return { status: r.status === null ? 1 : r.status, output, command };
}

/** 셸이 명령(실행기)을 찾지 못한 실패인지: sh 127, cmd 9009, 또는 그 문구 */
const notFound = (r) => r.status === 127 || r.status === 9009 || /command not found|not recognized as an internal or external command/i.test(r.output);
const launcherOf = (command) => String(command).trim().split(/\s+/)[0];

/**
 * clean(산출물 정리)을 돌린다. 실패면 ERROR 를 찍고 false. 실행기를 못 찾으면 그 이름을 보인다
 * (예: wrapper 없는 저장소인데 ./mvnw — 프로필 명령을 설치된 mvn 으로 바꾼다).
 */
function runClean(profile, command, cwd, env) {
  const c = run(command, cwd, env);
  if (c.status === 0) return true;
  if (notFound(c)) {
    console.log(`ERROR: [${profile.name}] clean 실행기 ${launcherOf(command)}을 찾을 수 없습니다 (${command}). 프로필의 testCommand 와 같은 실행기로 clean 을 바꾸세요(예: wrapper 가 없으면 mvn -q clean)`);
  } else {
    console.log(`ERROR: [${profile.name}] clean 실패 (${command}) - 산출물 정리가 끝나지 않아 검사를 멈춥니다`);
  }
  showTail(c);
  return false;
}

/** 시작 점검: requirePaths(있어야 하는 경로)와 preflight(점검 명령). 실패면 ERROR 를 찍고 false. */
function preflight(profile, root) {
  const iso = profile.isolation || {};
  const dir = path.join(root, profile.dir || '.');
  for (const p of iso.requirePaths || []) {
    if (!fs.existsSync(path.join(dir, p))) {
      const shown = path.posix.join(String(profile.dir || '.').replace(/\\/g, '/'), p);
      console.log(`ERROR: [${profile.name}] 시작 점검: ${shown} 가 없습니다. 의존성 설치(예: npm ci) 뒤 다시 돌리세요`);
      return false;
    }
  }
  for (const command of iso.preflight || []) {
    const r = run(command, dir);
    if (r.status !== 0) {
      console.log(`ERROR: [${profile.name}] 시작 점검 실패 (${command}, 종료 ${r.status})`);
      showTail(r);
      return false;
    }
  }
  return true;
}

/** 실패를 알릴 때 붙이는 명령 출력의 끝부분(--verbose 면 이미 보였으므로 생략) */
function showTail(result) {
  if (verbose || !result.output) return;
  const all = result.output.split(/\r?\n/);
  while (all.length && !all[all.length - 1].trim()) all.pop();
  const tail = all.slice(-TAIL_LINES);
  console.log(`  $ ${result.command}`);
  if (all.length > tail.length) console.log(`  ... (앞 ${all.length - tail.length}줄 생략, 전체는 --verbose)`);
  for (const l of tail) console.log('  | ' + l);
}

/** 이름 목록을 앞 10개만 보이고 나머지는 "외 N개"로 줄인다 */
function listShort(names, max = 10) {
  return names.length > max ? `${names.slice(0, max).join(', ')} 외 ${names.length - max}개` : names.join(', ');
}

/** 찾은 건너뛴 테스트 이름이 건너뜀 수보다 적으면 알린다 */
const partial = (sum) => (sum.skippedNames.length < sum.skipped ? ' (이름 일부만)' : '');

function usage() {
  console.error('사용법: node check-test-isolation.cjs <기준 브랜치> [--profile <프로필 이름>] [--green | --green-all | --red-only] [--verbose]  (예: origin/<기본 브랜치>, CLAUDE.md 참고)');
  console.error('  --green    마지막에 HEAD 에서 바뀐 파일이 있는 프로필의 testCommand 가 통과하는지도 본다');
  console.error('  --green-all  --green 과 같되 모든 프로필(--green 과 --green-all 은 함께 쓸 수 없다)');
  console.error('  --red-only HEAD 가 test: 커밋일 때(구현 전, 사람 리뷰 게이트) 마지막 구현 이후 새 테스트의 Red 만 확인한다');
  console.error('  --verbose  명령 출력을 모두 보여 준다(기본은 요약, 실패 때만 끝부분)');
  return 2;
}

function main() {
  const args = process.argv.slice(2);
  const take = (flag) => {
    const i = args.indexOf(flag);
    if (i >= 0) args.splice(i, 1);
    return i >= 0;
  };
  verbose = take('--verbose');
  const greenAll = take('--green-all');
  const greenOnly = take('--green');
  const green = greenOnly || greenAll;
  const redOnly = take('--red-only');
  if ((redOnly && green) || (greenOnly && greenAll)) return usage();
  const pi = args.indexOf('--profile');
  const onlyProfile = pi >= 0 ? args[pi + 1] : undefined;
  if (pi >= 0) args.splice(pi, 2);
  const base = args[0];
  if (!base || (pi >= 0 && !onlyProfile) || args.length > 1) return usage();
  const root = git('rev-parse', '--show-toplevel');
  if (spawnSync('git', ['rev-parse', '--verify', '--quiet', `${base}^{commit}`], { stdio: 'ignore' }).status !== 0) {
    console.error(`ERROR: 기준 ${base} 가 없습니다. 원격 저장소 연결(git remote -v)과 기본 브랜치 첫 push 를 확인하고 git fetch 뒤 다시 돌리세요.`);
    return 2;
  }
  let config;
  try {
    config = loadConfig(root);
  } catch (e) {
    console.error('ERROR: ' + e.message);
    return 2;
  }
  if (!config) {
    console.error(`ERROR: ${CONFIG_FILE} 이 없습니다. Claude Code 에서 /team-tdd:init-project 로 만드세요.`);
    return 2;
  }
  for (const w of secretVariableWarnings(config)) console.log('WARN: ' + w);
  if (onlyProfile && !config.profiles.some((p) => p.name === onlyProfile)) {
    console.error(`ERROR: ${CONFIG_FILE} 에 "${onlyProfile}" 프로필이 없습니다 (있는 것: ${config.profiles.map((p) => p.name).join(', ')})`);
    return 2;
  }
  if (git('status', '--porcelain', '--untracked-files=no')) {
    console.error('ERROR: 커밋하지 않은 변경이 있습니다. 먼저 커밋한 뒤 실행하세요(Red 확인 때 checkout 합니다).');
    return 2;
  }

  // 1. 커밋 규칙 + 순환 나누기. 순환 = 연달아 나온 test: 커밋들(사이의 chore: 스텁 포함) 뒤에 오는 구현 커밋.
  //    Red 는 순환마다 마지막 test: 커밋에서, 그 순환의 test: 커밋들이 더하거나 바꾼 테스트로 확인한다.
  let seenImpl = false;
  let pending = null; // { commits: [{sha, subject, afterImpl}], files: Set, trailingStubs: [{sha, subject}] }
  const cycles = [];
  let status = 0;
  let lastGuard = null; // 바로 앞의(구현·일반 test 커밋 전) 회귀 가드 test 커밋
  for (const sha of lines(git('rev-list', '--reverse', `${base}..HEAD`))) {
    const subject = git('log', '-1', '--format=%s', sha);
    const files = lines(git('diff-tree', '--no-commit-id', '--name-only', '-r', sha));
    const short = sha.slice(0, 8);
    if (TEST_RE.test(subject)) {
      const added = lines(git('diff-tree', '--no-commit-id', '--name-only', '-r', '--diff-filter=AM', sha));
      if (isGuard(subject)) {
        // 회귀 가드: 순환을 만들거나 늘리지 않는다(Red 대상 아님). 기존 테스트 변경 WARN 은 아래에서 그대로 본다.
        const tests = added.filter((f) => classify(f, config).kind === 'test');
        console.log(`INFO: 회귀 가드 test ${short} (${subject}): ${tests.length ? listShort(tests) : '(테스트 파일 없음)'} - Red 확인 대상 아님, 구현 전에도 통과하는 것이 정상. 리뷰어가 가드 이유 확인`);
        lastGuard = { sha, subject };
      } else {
        if (!pending) pending = { commits: [], files: new Set(), trailingStubs: [] };
        pending.trailingStubs = []; // test: 사이의 chore: 는 스텁 수정이다(뒤에 test: 가 더 있음)
        pending.commits.push({ sha, subject, afterImpl: seenImpl });
        for (const f of added) pending.files.add(f);
        lastGuard = null;
      }
      if (seenImpl) {
        // 구현 이후 순환에서 이미 있던 테스트를 바꿨으면 리뷰어가 보게 남긴다.
        // 테스트를 약하게 만드는 흔한 방법은 파일 안 assert 수정·삭제라 줄을 지운 수정(M)·삭제(D)는 WARN,
        // 줄 추가만 한 수정(케이스 추가)은 INFO. 바이너리(numstat '-')는 줄 수를 알 수 없어 WARN.
        const stat = new Map(
          lines(git('diff-tree', '--no-commit-id', '--name-status', '-r', '--diff-filter=MD', sha)).map((l) => {
            const [st, f] = l.split('\t');
            return [f, st];
          })
        );
        const warns = [];
        const infos = [];
        const comments = [];
        for (const l of lines(git('diff-tree', '--no-commit-id', '--numstat', '-r', '--diff-filter=MD', sha))) {
          const [add, del, f] = l.split('\t');
          if (!f || !stat.has(f) || classify(f, config).kind !== 'test') continue;
          if (stat.get(f) === 'D') warns.push(`${f}(삭제 -${del})`);
          else if (add === '-' || del === '-') warns.push(`${f}(수정 바이너리)`);
          else if (Number(del) === 0) infos.push(`${f}(수정 +${add}/-0)`);
          else if (commentOnly(sha, f, classify(f, config).profile)) comments.push(`${f}(수정 +${add}/-${del})`);
          else warns.push(`${f}(수정 +${add}/-${del})`);
        }
        if (warns.length) console.log(`WARN: 기존 테스트 변경 ${short} (${subject}): ${warns.join(', ')} - 줄을 지우거나 고쳤습니다. 약하게 바꾼 것이 아닌지 리뷰어 확인 필요`);
        if (infos.length) console.log(`INFO: 기존 테스트에 줄 추가만 ${short} (${subject}): ${infos.join(', ')}`);
        if (comments.length) console.log(`INFO: 기존 테스트 주석·공백만 변경 ${short} (${subject}): ${comments.join(', ')}`);
      }
      continue;
    }
    if (files.some((f) => classify(f, config).kind === 'test')) {
      console.log(`FAIL: ${short} (${subject}) 가 테스트 파일을 변경했습니다`);
      status = 1;
    }
    // 스텁(chore:)은 구현 코드를 건드려도 구현으로 세지 않는다
    if (pending && STUB_RE.test(subject) && files.some((f) => classify(f, config).kind === 'main')) pending.trailingStubs.push({ sha, subject });
    if (!STUB_RE.test(subject) && files.some((f) => classify(f, config).kind === 'main')) {
      if (!pending && lastGuard)
        console.log(`WARN: 회귀 가드 test 뒤 구현 커밋 ${short} (${subject}) - 앞의 ${lastGuard.sha.slice(0, 8)} (${lastGuard.subject}) 는 가드라 Red 를 확인할 test 가 없습니다. 새 동작이면 가드가 아닌 test: 로 Red 를 확인하세요. 리뷰어 확인 필요`);
      lastGuard = null;
      seenImpl = true;
      if (pending) {
        cycles.push({ redCommit: pending.commits[pending.commits.length - 1].sha, files: [...pending.files] });
        pending = null;
      }
    }
  }
  if (status !== 0) return status;

  // --red-only: 구현 전(사람 리뷰 게이트)에 HEAD 의 test: 커밋까지의 순환만 Red 확인한다.
  if (redOnly) {
    if (!pending || !TEST_RE.test(git('log', '-1', '--format=%s', 'HEAD'))) {
      console.error('ERROR: --red-only: HEAD 가 test: 커밋이 아닙니다. 테스트 커밋 직후(구현 전)에 쓰세요. 구현 뒤에는 옵션 없이(또는 --green) 돌립니다.');
      return 2;
    }
    cycles.length = 0;
    cycles.push({ redCommit: pending.commits[pending.commits.length - 1].sha, files: [...pending.files] });
    pending = null;
  }

  // 뒤에 구현 커밋이 없는 test: 커밋
  if (pending) {
    // test: 뒤에 구현 파일을 바꾼 chore: 만 있으면 구현을 chore: 로 커밋했을 수 있다(기반 작업 브랜치). chore: 는 스텁으로 세어 Red 를 확인하지 않는다.
    for (const c of pending.trailingStubs) {
      console.log(
        `WARN: test: 뒤 chore: 커밋 ${c.sha.slice(0, 8)} (${c.subject}) 가 구현 파일을 바꿨고 뒤에 구현 커밋이 없어 Red 확인을 생략했습니다 - ` +
          'chore: 는 스텁으로 셉니다. 기반 작업의 구현이면 feat(<영역>):·fix:·refactor: 접두어로 커밋하세요(예: feat(db):). 리뷰어 확인 필요'
      );
    }
    if (!seenImpl) {
      // 구현 커밋이 없는 MR(테스트 정리·기존 기능 테스트 보강)은 Red 확인을 하지 않는다
      console.log('OK: 구현 커밋이 없어 Red 확인을 생략합니다');
    } else {
      for (const c of pending.commits.filter((x) => x.afterImpl)) {
        console.log(`WARN: 구현 이후 테스트 변경 ${c.sha.slice(0, 8)} (${c.subject}) - 뒤에 구현 커밋이 없어 Red 확인 생략, 리뷰어 확인 필요`);
      }
    }
  }

  // 2. 순환마다 Red 확인
  const forProfile = (t) => !onlyProfile || t.profile.name === onlyProfile;
  const work = cycles
    .map((c) => {
      const existing = c.files.filter((f) => existsAt(c.redCommit, f)); // 순환 안에서 더했다가 지운 파일은 뺀다
      // --profile 이면 그 프로필만 Red 확인한다(CI 에서 언어별 이미지로 나눠 돌릴 때). 커밋 규칙 검사는 항상 전체.
      return { ...c, targets: redTargets(existing, config).filter(forProfile) };
    })
    .filter((c) => c.targets.length);
  // --green: 바뀐 프로필만(--green-all 이면 모두, --profile 이면 그 프로필). 건너뛴 프로필은 INFO.
  let greenProfiles = [];
  if (green) {
    if (onlyProfile) greenProfiles = config.profiles.filter((p) => p.name === onlyProfile);
    else if (greenAll) greenProfiles = config.profiles;
    else {
      // --no-renames: 옮긴 파일은 옛 경로도 나오게(프로필 밖으로 옮겨도 옛 프로필이 바뀐 것)
      const changed = lines(git('-c', 'core.quotepath=false', 'diff', '--no-renames', '--name-only', `${base}...HEAD`));
      const all = changed.includes(CONFIG_FILE);
      const dirOf = (p) => String(p.dir || '.').replace(/\\/g, '/').replace(/^\.\/|\/$/g, '');
      const isRootDir = (p) => ['', '.'].includes(dirOf(p));
      const inDir = (f, p) => !isRootDir(p) && f.startsWith(dirOf(p) + '/');
      // 어느 프로필 glob 에도, 루트가 아닌 프로필 폴더에도 없는 파일(루트 pom.xml·package.json 등)은 루트 프로필 변경
      const unclaimed = (f) => !classify(f, config).profile && !config.profiles.some((q) => inDir(f, q));
      const touches = (p) => changed.some((f) => classify(f, config).profile === p || inDir(f, p) || (isRootDir(p) && unclaimed(f)));
      for (const p of config.profiles) {
        if (all || touches(p)) greenProfiles.push(p);
        else console.log(`INFO: [${p.name}] 바뀐 파일이 없어 Green 확인을 건너뜁니다(모든 프로필은 --green-all)`);
      }
    }
  }
  if (work.length || green) {
    // 시작 점검: checkout 전에 Red·Green 대상 프로필마다(의존성 폴더 없음 등을 Red 를 돌리기 전에 알린다)
    const checked = new Set();
    for (const profile of [...work.flatMap((w) => w.targets.map((t) => t.profile)), ...greenProfiles]) {
      if (checked.has(profile)) continue;
      checked.add(profile);
      if (!preflight(profile, root)) return 2;
      const env = (profile.isolation || {}).env;
      if (env && Object.keys(env).length && work.some((w) => w.targets.some((t) => t.profile === profile)))
        console.log(`INFO: [${profile.name}] 격리 검사 환경변수 ${Object.keys(env).length}개를 Red 단계에 적용합니다: ${Object.keys(env).join(', ')}`);
    }
    let original;
    try {
      original = git('symbolic-ref', '-q', '--short', 'HEAD');
    } catch (e) {
      original = git('rev-parse', 'HEAD'); // 분리된 HEAD(CI)
    }
    try {
      for (const { redCommit, targets } of work) {
        const short = redCommit.slice(0, 8);
        checkout(redCommit);
        for (const { profile, items } of targets) {
          const cwd = path.join(root, profile.dir || '.');
          const cmd = isolationCommands(profile);
          const env = (profile.isolation || {}).env; // Red 단계 명령(clean·compile·red)에만 넘긴다
          if (cmd.clean && !runClean(profile, cmd.clean, cwd, env)) return 2;
          if (cmd.compile) {
            const c = run(cmd.compile, cwd, env);
            if (c.status !== 0) {
              console.log(`FAIL: [${profile.name}] 테스트 커밋이 컴파일되지 않습니다 (${short}, 스텁 누락?)`);
              showTail(c);
              return 1;
            }
          }
          const r = run(expandTemplate(cmd.red, items), cwd, env);
          if (r.status === 0) {
            // 외부 의존(DB 등)이 없는 환경에서 조건·프로필로 건너뛴 테스트는 Red 도 "구현 전 통과"도 아니다.
            // 건너뛰게 만들어 Red 확인을 피할 수 있으므로 WARN 에 건너뛴 테스트 이름(못 찾으면 파일)을 보인다.
            const s0 = parseTestSummary(r.output);
            if (s0 && !s0.loadError && s0.failed === 0 && s0.passed === 0 && s0.skipped > 0) {
              const what = s0.skippedNames.length ? `건너뛴 테스트 ${listShort(s0.skippedNames)}${partial(s0)}` : `건너뛴 테스트 파일 ${listShort(items.map((i) => i.file))}`;
              console.log(
                `WARN: [${profile.name}] 새 테스트가 모두 건너뛰어져 Red 를 확인하지 못했습니다 (${short}, 건너뜀 ${s0.skipped}): ${what} - ` +
                  '외부 의존(DB 등)이 없어 조건·프로필로 건너뛴 것이면 그 의존이 있는 환경에서 Red 를 확인해 결과를 MR 설명에 붙이세요. 리뷰어 확인 필요'
              );
              continue;
            }
            console.log(`FAIL: [${profile.name}] 새 테스트가 구현 전에도 모두 통과합니다 (테스트 커밋 ${short}, 의미 없는 테스트일 수 있음)`);
            showTail(r);
            return 1;
          }
          // 종료 코드만으로는 테스트 실패와 실행 실패(모듈 없음·컴파일 오류·러너 오류)를 가를 수 없다.
          // 러너의 테스트 단위 요약에서 실패한 테스트가 1개 이상일 때만 Red 로 센다.
          const sum = parseTestSummary(r.output);
          if (!sum || sum.failed === 0 || sum.loadError) {
            console.log(
              `ERROR: [${profile.name}] Red 확인 명령이 테스트를 실행하지 못했습니다 (${short}): ` +
                (!sum
                  ? '러너의 테스트 실패 요약을 찾지 못했습니다'
                  : sum.loadError
                    ? `실패가 로드·환경 오류로 보입니다(${sum.loadError})`
                    : '실패한 테스트가 0개입니다(테스트 파일 로드 실패 등)') +
                '. 의존성 설치(예: npm ci)·컴파일 오류·러너 오류를 고친 뒤 다시 돌리세요. Red 로 세지 않았습니다.'
            );
            showTail(r);
            return 2;
          }
          console.log(`OK: [${profile.name}] Red 확인 (${short}, 대상 ${items.length}개, 실패 ${sum.failed} / 통과 ${sum.passed}${sum.skipped ? ` / 건너뜀 ${sum.skipped}` : ''})`);
          if (sum.skipped > 0) {
            console.log(
              `INFO: [${profile.name}] 대상 파일에 건너뛴 테스트 ${sum.skipped}개(${short})${sum.skippedNames.length ? `: ${listShort(sum.skippedNames)}${partial(sum)}` : ''} - 건너뛴 테스트의 Red 는 확인하지 못했습니다. 리뷰어 확인 필요`
            );
          }
          if (sum.errorsOnly) {
            console.log(
              `INFO: [${profile.name}] 실패 단정 없이 예외로만 Red 입니다(${short}, Failures 0 / Errors ${sum.failed}) - 스텁의 "구현 전" 예외면 정상입니다. 예외가 스텁에서 났는지 리뷰어 확인 필요`
            );
          }
          if (sum.passed > 0) {
            console.log(
              `INFO: [${profile.name}] 대상 파일에서 구현 전에도 통과한 테스트 ${sum.passed}개(기존 테스트 포함, ${short}) - Red 판정은 파일 단위라 새 테스트 일부가 이미 통과해도 OK 입니다. 새 테스트가 모두 실패했는지 리뷰어 확인 필요`
            );
          }
        }
      }
      // 3. HEAD Green 확인(선택)
      if (green) {
        checkout(original);
        for (const profile of greenProfiles) {
          const { testCommand, clean } = isolationCommands(profile);
          if (!testCommand) {
            console.log(`WARN: [${profile.name}] testCommand 가 없어 Green 확인을 건너뜁니다`);
            continue;
          }
          const cwd = path.join(root, profile.dir || '.');
          if (clean && !runClean(profile, clean, cwd)) return 2;
          const r = run(testCommand, cwd);
          if (r.status !== 0) {
            console.log(`FAIL: [${profile.name}] HEAD 에서 테스트가 실패합니다 (${testCommand})`);
            showTail(r);
            return 1;
          }
          console.log(`OK: [${profile.name}] Green 확인 (HEAD)`);
        }
      }
    } finally {
      checkout(original);
      cleanupHooksDir();
    }
  }
  const at = `HEAD ${git('rev-parse', 'HEAD').slice(0, 8)}, 기준 ${base} ${git('rev-parse', base).slice(0, 8)}`;
  console.log(redOnly ? `OK: 테스트 격리 검사 통과 (--red-only: 구현 전 Red 만 확인, ${at})` : `OK: 테스트 격리 검사 통과 (${at})`);
  return 0;
}

process.exitCode = main();
