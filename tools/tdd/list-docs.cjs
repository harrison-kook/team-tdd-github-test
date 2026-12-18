#!/usr/bin/env node
// 결정(project-docs/decisions/)과 미결(project-docs/open-issues/) 파일의 머리말을 읽어 목록으로 보여 준다.
// 번호 대신 파일 이름으로 부르는 방식이라 목록 파일을 따로 두지 않는다(병합 충돌 없음).
//
// 사용:
//   node tools/tdd/list-docs.cjs                 결정 목록
//   node tools/tdd/list-docs.cjs --open          해소되지 않은 미결
//   node tools/tdd/list-docs.cjs --all           결정 + 미결(해소 포함)
//   node tools/tdd/list-docs.cjs --area <영역>   영역으로 거르기
//   node tools/tdd/list-docs.cjs --id <ID>       기능ID·화면ID로 거르기
//   node tools/tdd/list-docs.cjs --root <폴더>   문서 폴더 지정(기본: 현재 폴더의 project-docs)
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const root = value('--root') || path.join(process.cwd(), 'project-docs');
const areaFilter = value('--area');
const idFilter = value('--id');

/** 머리말(---로 둘러싼 key: value)을 읽는다. 배열은 [a, b] 형식만 지원한다. */
function parseFrontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return null;
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    // 제목은 글이라 '#'(예: "주문 #12")을 주석으로 자르지 않는다. 다른 항목은 템플릿의 "  # 설명" 주석을 뺀다.
    let v = (kv[1] === 'title' ? kv[2] : kv[2].replace(/\s+#.*$/, '')).trim();
    const quoted = /^(["'])(.*)\1$/.exec(v);
    if (quoted) v = quoted[2];
    if (v.startsWith('[') && v.endsWith(']')) {
      v = v
        .slice(1, -1)
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
    }
    data[kv[1]] = v;
  }
  return data;
}

function load(dirName, kind) {
  const dir = path.join(root, dirName);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'README.md' && !f.startsWith('_'))
    .sort()
    .map((f) => {
      const fm = parseFrontMatter(fs.readFileSync(path.join(dir, f), 'utf8'));
      return { kind, file: f.replace(/\.md$/, ''), fm: fm || {}, valid: Boolean(fm) };
    });
}

const decisions = load('decisions', '결정');
const issues = load('open-issues', '미결');

let rows;
if (flag('--open')) rows = issues.filter((r) => (r.fm.status || '미결') !== '해소');
else if (flag('--all')) rows = [...decisions, ...issues];
else rows = decisions;

if (areaFilter) rows = rows.filter((r) => r.fm.area === areaFilter);
if (idFilter) rows = rows.filter((r) => [].concat(r.fm.ids || []).includes(idFilter));

if (rows.length === 0) {
  console.log('해당하는 문서가 없습니다.');
  process.exit(0);
}

for (const r of rows) {
  const ids = [].concat(r.fm.ids || []).join(',');
  const status = r.fm.status ? ` [${r.fm.status}]` : '';
  console.log(`${r.fm.date || '----------'}  ${r.kind}  ${String(r.fm.area || '-').padEnd(14)} ${ids.padEnd(18)} ${r.fm.title || '(제목 없음)'}${status}`);
  console.log(`            ${r.file}`);
}
const bad = rows.filter((r) => !r.valid);
if (bad.length) {
  console.error(`\n머리말(---)이 없는 파일 ${bad.length}개: ${bad.map((r) => r.file).join(', ')}`);
  process.exit(1);
}
