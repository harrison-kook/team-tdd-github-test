// tdd.config.json 공통 로직: 설정 읽기, 경로 판별(테스트/구현), Red 확인 명령 만들기.
// 역할 hook(guard-tests), 격리 검사(check-test-isolation)가 함께 쓴다. 외부 패키지 없이 Node 18+ 에서 돈다.
'use strict';
const fs = require('fs');
const path = require('path');

const CONFIG_FILE = 'tdd.config.json';
const ISOLATION_KEYS = ['red', 'testCommand', 'compile', 'clean'];
/** isolation 의 문자열이 아닌 항목: env(환경변수 객체), requirePaths·preflight·commentPrefixes(문자열 배열) */
const ISOLATION_LIST_KEYS = ['requirePaths', 'preflight', 'commentPrefixes'];
const VAR_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PLATFORMS = ['gitlab', 'github'];

/** glob 을 정규식으로 바꾼다. 지원: ** (0개 이상 폴더), * (폴더 구분자 제외), ?, {a,b} */
function globToRegExp(glob) {
  return new RegExp('^' + globBody(glob) + '$');
}

function globBody(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '{') {
      const end = glob.indexOf('}', i);
      if (end < 0) {
        re += '\\{';
        continue;
      }
      const options = glob.slice(i + 1, end).split(',').map(globBody);
      re += '(?:' + options.join('|') + ')';
      i = end;
    } else {
      re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
    }
  }
  return re;
}

const toPosix = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '');

function matchAny(file, globs) {
  if (!globs || globs.length === 0) return false;
  const p = toPosix(file);
  return globs.some((g) => globToRegExp(toPosix(g)).test(p));
}

/** 프로젝트 루트의 tdd.config.json 을 읽는다. 없으면 null, 형식이 틀리면 알기 쉬운 오류. */
function loadConfig(projectDir) {
  const file = path.join(projectDir, CONFIG_FILE);
  if (!fs.existsSync(file)) return null;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${CONFIG_FILE} 을 읽을 수 없습니다(JSON 형식 오류): ${e.message}`);
  }
  // platform: 저장소 플랫폼(선택, gitlab·github, 없으면 gitlab). CI 생성기·MR(PR) 도구를 고른다
  if (raw.platform !== undefined && !PLATFORMS.includes(raw.platform)) throw new Error(`${CONFIG_FILE} 의 platform 은 ${PLATFORMS.join('·')} 중 하나여야 합니다(없으면 gitlab)`);
  if (!Array.isArray(raw.profiles) || raw.profiles.length === 0) {
    throw new Error(`${CONFIG_FILE} 에 profiles 배열이 없습니다`);
  }
  raw.profiles = raw.profiles.map((p, i) => {
    const name = p.name || `profiles[${i}]`;
    if (!Array.isArray(p.main) || p.main.length === 0) throw new Error(`${CONFIG_FILE} 의 ${name} 에 main(구현 경로) 이 없습니다`);
    if (!Array.isArray(p.test) || p.test.length === 0) throw new Error(`${CONFIG_FILE} 의 ${name} 에 test(테스트 경로) 가 없습니다`);
    // run: 로컬에서 앱을 띄우는 명령(선택). 화면 기능의 실제 실행 확인에 쓴다.
    if (p.run !== undefined && (typeof p.run !== 'string' || !p.run.trim())) throw new Error(`${CONFIG_FILE} 의 ${name} 의 run(실행 명령)은 빈 값이 아닌 문자열이어야 합니다`);
    // clean: 격리 검사가 Red checkout 마다·Green 전에 돌리는 산출물 정리 명령(선택). 예: java-maven "./mvnw -q clean"
    if (p.clean !== undefined && (typeof p.clean !== 'string' || !p.clean.trim())) throw new Error(`${CONFIG_FILE} 의 ${name} 의 clean(정리 명령)은 빈 값이 아닌 문자열이어야 합니다`);
    // isolation: 격리 검사(check-test-isolation)만 쓰는 값(선택). 명령 덮어쓰기(예: DB 없는 환경용 Maven 프로필 -P…),
    // env(Red 단계 환경변수), requirePaths(시작 점검: 있어야 하는 경로), preflight(시작 점검 명령), commentPrefixes(주석 판정 접두어)
    if (p.isolation !== undefined) {
      const iso = p.isolation;
      const where = `${CONFIG_FILE} 의 ${name} 의 isolation`;
      if (!iso || typeof iso !== 'object' || Array.isArray(iso)) throw new Error(`${where} 은 객체여야 합니다(예: { "red": "...", "testCommand": "..." })`);
      const nonEmpty = (s) => typeof s === 'string' && s.trim() !== '';
      for (const [k, v] of Object.entries(iso)) {
        if (k === 'env') {
          if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${where}.env 는 객체여야 합니다(예: { "SPRING_FLYWAY_IGNORE_MIGRATION_PATTERNS": "*:missing,*:future" })`);
          for (const [ek, ev] of Object.entries(v)) {
            if (!VAR_NAME_RE.test(ek)) throw new Error(`${where}.env 의 키 "${ek}" 는 변수명 형식(영문·숫자·밑줄, 숫자로 시작하지 않음)이어야 합니다`);
            if (!['string', 'number', 'boolean'].includes(typeof ev)) throw new Error(`${where}.env 의 값(${ek})은 문자열·숫자·참거짓이어야 합니다`);
          }
          continue;
        }
        if (ISOLATION_LIST_KEYS.includes(k)) {
          if (!Array.isArray(v) || !v.every(nonEmpty)) throw new Error(`${where}.${k} 는 빈 값이 아닌 문자열의 배열이어야 합니다`);
          continue;
        }
        if (!ISOLATION_KEYS.includes(k)) throw new Error(`${where} 에 모르는 항목 "${k}" 가 있습니다(쓸 수 있는 것: ${[...ISOLATION_KEYS, 'env', ...ISOLATION_LIST_KEYS].join(', ')})`);
        if (!nonEmpty(v)) throw new Error(`${where}.${k} 는 빈 값이 아닌 문자열이어야 합니다`);
      }
    }
    // ci.isolationAllowEnvError: CI 격리 검사 작업의 종료 2(환경 오류) 허용(선택, 생성 CI 에서 쓴다)
    if (p.ci && typeof p.ci === 'object' && p.ci.isolationAllowEnvError !== undefined && typeof p.ci.isolationAllowEnvError !== 'boolean')
      throw new Error(`${CONFIG_FILE} 의 ${name} 의 ci.isolationAllowEnvError 는 참거짓(true·false)이어야 합니다`);
    return { dir: '.', ...p, name };
  });
  return raw;
}

/** 저장소 플랫폼: tdd.config.json 최상위 platform(gitlab·github), 없으면 gitlab */
function platformOf(config) {
  return config && config.platform === 'github' ? 'github' : 'gitlab';
}

/** 격리 검사가 쓰는 프로필 명령: isolation 의 red·testCommand·compile·clean 이 있으면 그것, 없으면 프로필 값 */
function isolationCommands(profile) {
  const iso = profile.isolation || {};
  const pick = (k) => (iso[k] !== undefined ? iso[k] : profile[k]);
  return { red: pick('red'), testCommand: pick('testCommand'), compile: pick('compile'), clean: pick('clean') };
}

/** 파일이 어느 프로필의 테스트인지 구현인지 판별한다. 테스트 경로를 먼저 본다. */
function classify(file, config) {
  for (const profile of config.profiles) {
    if (matchAny(file, profile.test)) return { kind: 'test', profile };
  }
  for (const profile of config.profiles) {
    if (matchAny(file, profile.main)) return { kind: 'main', profile };
  }
  return { kind: null, profile: null };
}

/** Red 명령 템플릿에 넣을 값: file(프로필 폴더 기준), class(classRoots 를 뺀 점 표기), name(확장자 뺀 파일 이름) */
function testItem(file, profile) {
  const p = toPosix(file);
  const dir = toPosix(profile.dir || '.').replace(/\/$/, '');
  const rel = dir === '.' || dir === '' ? p : p.startsWith(dir + '/') ? p.slice(dir.length + 1) : p;
  let classPath = rel;
  for (const root of profile.classRoots || []) {
    const r = toPosix(root);
    if (p.startsWith(r)) {
      classPath = p.slice(r.length);
      break;
    }
  }
  const noExt = (s) => s.replace(/\.[^./]+$/, '');
  return {
    file: rel,
    class: noExt(classPath).replace(/\//g, '.'),
    name: noExt(path.posix.basename(rel)),
  };
}

/** {each:TPL} 는 항목마다 TPL 을 공백으로, {join:SEP:TPL} 은 SEP 로 잇는다. TPL 안에서 {file} {class} {name} */
function expandTemplate(template, items) {
  const fill = (tpl, item) => tpl.replace(/\{(file|class|name)\}/g, (_, k) => item[k]);
  return template.replace(/\{(each|join):((?:[^{}]|\{[^{}]*\})*)\}/g, (_, kind, body) => {
    if (kind === 'each') return items.map((it) => fill(body, it)).join(' ');
    const sep = body.indexOf(':');
    const separator = body.slice(0, sep);
    return items.map((it) => fill(body.slice(sep + 1), it)).join(separator);
  });
}

/** 바뀐 파일 중 프로필별 Red 확인 대상 테스트. red 명령이 없는 프로필은 뺀다. */
function redTargets(files, config) {
  const targets = [];
  for (const profile of config.profiles) {
    if (!isolationCommands(profile).red) continue;
    const picked = files.filter(
      (f) =>
        classify(f, config).profile === profile &&
        matchAny(f, profile.test) &&
        (!profile.redInclude || matchAny(f, profile.redInclude)) &&
        !matchAny(f, profile.redExclude),
    );
    if (picked.length) targets.push({ profile, items: picked.map((f) => testItem(f, profile)) });
  }
  return targets;
}

/**
 * 테스트 러너 출력에서 테스트 단위 실패·통과 수 요약을 찾는다(프리셋 러너: vitest, jest, node --test, pytest,
 * Gradle, Maven surefire, dotnet test, flutter test, Karma). 실행 자체의 실패(모듈 없음·컴파일 오류·러너 오류)와
 * 테스트 실패(Red)를 가르는 근거다.
 * @returns { failed, passed, skipped, skippedNames, runner, loadError?, errorsOnly? } 또는 null(요약을 찾지 못함).
 *   skipped: 건너뛴 테스트 수(실패·통과와 따로 센다). skippedNames: 출력에서 찾은 건너뛴 테스트 이름(못 찾으면 빈 배열).
 *   loadError: 실패가 로드·환경 오류(node 모듈 없음뿐, JVM 컨텍스트 로드·연결 거부·클래스 없음·컴파일 오류)로 보일 때 그 줄 — Red 가 아니다.
 *   errorsOnly: surefire 에서 Failures 0, Errors 만(실패 단정 없이 예외로만 Red).
 */
function parseTestSummary(output) {
  // eslint-disable-next-line no-control-regex
  const full = String(output || '').replace(/\x1b\[[0-9;]*m/g, '');
  // node --test(spec)는 요약 뒤에 실패 테스트를 다시 찍는다("✖ failing tests:"). 그 재출력은 요약 판정에서 뺀다.
  const text = full.replace(/^✖ failing tests:\s*$[\s\S]*/m, '');
  const num = (re, line) => {
    const m = re.exec(line);
    return m ? Number(m[1]) : 0;
  };
  const last = (re) => {
    let m;
    let found = null;
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    while ((m = g.exec(text))) found = m;
    return found;
  };
  // JVM(surefire·gradle): 컨텍스트 로드·환경 오류가 출력에 있으면 테스트가 단정까지 가지 못한 것으로 본다(loadError).
  const jvmLoad = /^.*(?:Failed to load ApplicationContext|Connection refused|Connection to \S+ refused|CannotGetJdbcConnectionException|ClassNotFoundException|COMPILATION ERROR|compileJava FAILED|compileTestJava FAILED).*$/m.exec(text);
  const withLoad = (r) => (jvmLoad ? { ...r, loadError: jvmLoad[0].trim() } : r);
  // 러너별 요약 [찾는 식, 결과 만들기]. 출력에 다른 러너의 요약 문구가 섞일 수 있어(단정 메시지·로그)
  // 각 러너의 마지막 요약 중 출력에서 가장 뒤에 나온 것을 쓴다(러너는 요약을 끝에 찍는다).
  const runners = [
    // surefire·gradle 요약은 줄 처음(로그 수준 [INFO]·[ERROR] 뒤)에 있는 것만 본다(단정 메시지 중간의 문구 제외).
    // Maven surefire: 마지막 "Tests run" 줄이 전체 합계. 예외로 끝난 테스트(Errors)도 실패로 센다(스텁의 "구현 전" 예외).
    // Failures 0, Errors 만이면 errorsOnly(실패 단정 없이 예외로만 Red).
    [
      /^(?:\[\w+\]\s+)?Tests run:\s*(\d+),\s*Failures:\s*(\d+),\s*Errors:\s*(\d+)(?:,\s*Skipped:\s*(\d+))?/m,
      (m) => {
        const failed = Number(m[2]) + Number(m[3]);
        const r = { runner: 'surefire', failed, passed: Number(m[1]) - failed - Number(m[4] || 0), skipped: Number(m[4] || 0) };
        if (Number(m[2]) === 0 && Number(m[3]) > 0) r.errorsOnly = true;
        return withLoad(r);
      },
    ],
    // Gradle: "38 tests completed, 4 failed(, 2 skipped)". 실패와 예외(Errors)를 나누지 않는다.
    [/^\s*(\d+) tests? completed, (\d+) failed(?:, (\d+) skipped)?/m, (m) => withLoad({ runner: 'gradle', failed: Number(m[2]), passed: Number(m[1]) - Number(m[2]) - Number(m[3] || 0), skipped: Number(m[3] || 0) })],
    // dotnet test: "Failed:     4, Passed:    34, Skipped:     0"
    [/Failed:\s*(\d+),\s*Passed:\s*(\d+)(?:,\s*Skipped:\s*(\d+))?/, (m) => ({ runner: 'dotnet', failed: Number(m[1]), passed: Number(m[2]), skipped: Number(m[3] || 0) })],
    // Karma: "Executed 38 of 38 (4 FAILED)" / "Executed 38 of 38 SUCCESS" / "Executed 3 of 5 (1 FAILED) (skipped 2)"
    [
      /Executed (\d+) of (\d+)(?: \((\d+) FAILED\))?(?: \(skipped (\d+)\))?/,
      (m) => ({ runner: 'karma', failed: Number(m[3] || 0), passed: Number(m[1]) - Number(m[3] || 0), skipped: m[4] !== undefined ? Number(m[4]) : Number(m[2]) - Number(m[1]) }),
    ],
    // flutter test: "+34 -4: Some tests failed." / "+38: All tests passed!" / 건너뜀 "~2"
    [/\+(\d+)(?: ~(\d+))?(?: -(\d+))?: (?:Some tests failed|All tests passed)/, (m) => ({ runner: 'flutter', failed: Number(m[3] || 0), passed: Number(m[1]), skipped: Number(m[2] || 0) })],
    // jest: "Tests:       4 failed, 1 skipped, 34 passed, 39 total"
    [/^\s*Tests:\s+(.*)$/m, (m) => ({ runner: 'jest', failed: num(/(\d+) failed/, m[1]), passed: num(/(\d+) passed/, m[1]), skipped: num(/(\d+) skipped/, m[1]) })],
    // vitest: "Tests  4 failed | 34 passed (38)", 로드 실패면 "Tests  no tests". 형식까지 맞는 줄만 본다(사용자 로그의 "Tests  …" 줄 제외).
    [/^\s*Tests\s{2,}(\d+ \w+(?: \| \d+ \w+)* \(\d+\)|no tests)\s*$/m, (m) => ({ runner: 'vitest', failed: num(/(\d+) failed/, m[1]), passed: num(/(\d+) passed/, m[1]), skipped: num(/(\d+) skipped/, m[1]) })],
    // node --test: spec "ℹ fail 4" / TAP "# fail 4"
    [
      /^(?:ℹ|#) fail (\d+)\s*$/m,
      (m) => {
        const r = {
          runner: 'node',
          failed: Number(m[1]),
          passed: Number((last(/^(?:ℹ|#) pass (\d+)\s*$/m) || [0, 0])[1]),
          skipped: Number((last(/^(?:ℹ|#) skipped (\d+)\s*$/m) || [0, 0])[1]),
        };
        // 실패가 모듈 없음(테스트 파일·구현 모듈 로드 실패)뿐이면 Red 가 아니다. 모듈 없음 수가 실패 수 이상이면 그것뿐으로 본다.
        const missing = full.match(/^.*Cannot find (?:module|package) ['"].*$/gm) || [];
        if (r.failed > 0 && missing.length >= r.failed) r.loadError = missing[0].replace(/^[#\s]+/, '').trim();
        return r;
      },
    ],
    // pytest: "==== 4 failed, 34 passed, 2 skipped in 0.52s ====". 수집 오류(error)는 실패 테스트로 세지 않는다.
    [
      /^=+ (.*\b(?:failed|passed|skipped|errors?|no tests ran)\b.*) in [\d.]+s/m,
      (m) => ({ runner: 'pytest', failed: num(/(\d+) failed/, m[1]), passed: num(/(\d+) passed/, m[1]), skipped: num(/(\d+) skipped/, m[1]) }),
    ],
  ];
  let best = null;
  for (const [re, make] of runners) {
    const m = last(re);
    if (m && (!best || m.index > best.m.index)) best = { m, make };
  }
  if (!best) return null;
  const r = best.make(best.m);
  return { ...r, skipped: r.skipped || 0, skippedNames: skippedNames(text) };
}

/**
 * 출력에서 건너뛴 테스트 이름을 찾는다(러너가 이름을 찍을 때만). 못 찾으면 빈 배열.
 * node(spec "﹣ 이름 (…ms) # SKIP"·"# 이유", TAP "ok N - 이름 # SKIP"), vitest "↓ 이름", jest "○ skipped 이름",
 * surefire 클래스별 "Skipped: N, Time elapsed: … - in 클래스", pytest -rs "SKIPPED [N] 파일:줄:", gradle testLogging "클래스 > 메서드 SKIPPED".
 */
function skippedNames(text) {
  const res = [
    /^\s*﹣ (.+?) \([\d.]+m?s\)(?: # .*)?$/gm, // "# SKIP" 또는 건너뛴 이유("# no db")
    /^\s*ok \d+ - (.+?) # SKIP\b/gm,
    /^\s*↓ (.+?)(?: \[skipped\]| \(\d+ tests?[^)]*\))?\s*$/gm,
    /^\s*○ skipped (.+?)\s*$/gm,
    /^(?:\[\w+\]\s+)?Tests run:.*Skipped:\s*[1-9]\d*, Time elapsed:.*?\bin (\S+)\s*$/gm,
    /^SKIPPED \[\d+\] ([^\s:]+:\d+)/gm,
    /^\s*([^>\s].* > .+?) SKIPPED\s*$/gm,
  ];
  const names = [];
  for (const re of res) {
    let m;
    while ((m = re.exec(text))) if (!names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

/** 비밀값으로 보이는 변수 이름(대소문자 무시) */
const SECRET_NAME_RE = /PASSWORD|PASSWD|TOKEN|SECRET|API_?KEY|PRIVATE_?KEY|CREDENTIAL/i;
/** GitLab CI 변수 참조만 있는 값($VAR, ${VAR})은 비밀값을 직접 적은 것이 아니다 */
const VAR_REF_RE = /^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/;

/**
 * 값 안의 주소에 사용자정보(스킴://사용자:비밀번호@)가 직접 적혔는지 본다(new-project/url.cjs 의 leftoverCredentials 와 같은 규칙, tools/tdd 에 함께 복사되지 않아 여기 둔다).
 * 비밀번호 자리가 $VAR·${VAR} 참조뿐이면 직접 적은 것이 아니다.
 */
function urlUserInfoSecret(value) {
  const re = /[a-z][a-z0-9+.-]*:\/\/([^\s/@]*?):([^\s/@]*)@/gi;
  let m;
  while ((m = re.exec(String(value || '')))) if (!VAR_REF_RE.test(m[2])) return true;
  return false;
}

/**
 * tdd.config.json 의 CI 변수(최상위 ci.variables, profiles[].ci.variables, profiles[].ci.services[] 객체의 variables)와 격리 검사 환경변수(profiles[].isolation.env) 중
 * 비밀값으로 보이는 이름에 값이 직접 적힌 것과, 이름과 상관없이 값의 주소에 사용자정보(://사용자:비밀번호@)가 적힌 것을 찾는다.
 * tdd.config.json 은 커밋되므로 비밀값은 GitLab CI 변수(설정 > CI/CD > 변수)로 두고 $VAR 로 참조해야 한다. 경고에 값은 넣지 않는다.
 */
function secretVariableWarnings(config) {
  const out = [];
  const store = platformOf(config) === 'github' ? 'GitHub Actions secrets(설정 > Secrets and variables > Actions)' : 'GitLab CI 변수';
  const scan = (vars, where) => {
    if (!vars || typeof vars !== 'object' || Array.isArray(vars)) return;
    for (const [k, v] of Object.entries(vars)) {
      const s = String(v === null || v === undefined ? '' : v).trim();
      if (urlUserInfoSecret(s)) {
        out.push(`${where}.${k} 의 주소에 계정·비밀번호(://사용자:비밀번호@)가 직접 적혀 있습니다. tdd.config.json 은 커밋되므로 비밀번호는 ${store}로 두고 주소 안에서 $변수 로 참조하세요`);
        continue;
      }
      if (!SECRET_NAME_RE.test(k)) continue;
      if (!s || VAR_REF_RE.test(s)) continue;
      out.push(`${where}.${k} 에 값이 직접 적혀 있습니다(비밀값으로 보임). tdd.config.json 은 커밋되므로 비밀값은 ${store}로 두고 ${k} 처럼 참조하세요`);
    }
  };
  scan(config && config.ci && config.ci.variables, 'ci.variables');
  for (const p of (config && config.profiles) || []) {
    scan(p && p.ci && p.ci.variables, `profiles[${p.name}].ci.variables`);
    scan(p && p.isolation && p.isolation.env, `profiles[${p.name}].isolation.env`);
    const services = (p && p.ci && p.ci.services) || [];
    if (Array.isArray(services))
      services.forEach((sv, i) => sv && typeof sv === 'object' && scan(sv.variables, `profiles[${p.name}].ci.services[${i}].variables`));
  }
  return out;
}

module.exports = { platformOf, secretVariableWarnings, isolationCommands, parseTestSummary, CONFIG_FILE, globToRegExp, matchAny, loadConfig, classify, testItem, expandTemplate, redTargets, toPosix };
