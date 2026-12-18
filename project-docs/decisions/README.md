# 결정사항 (번호 없음, 파일 하나 = 결정 하나)

사용자에게 확인해 **정해진 것만** 여기에 쓴다. 정해지지 않은 것은 [../open-issues/](../open-issues/README.md)에 쓴다(가정해서 쓰지 않는다).

## 왜 파일 하나씩 쓰나
한 파일에 번호를 이어 붙이면 팀원이 동시에 추가할 때 번호와 줄이 겹쳐 충돌한다. 파일을 나누면 서로 같은 줄을 건드리지 않고, 번호 대신 **파일 이름**으로 부른다.

## 쓰는 법
1. 파일 이름: `YYYYMMDD-<영역>-<주제>.md` — 날짜는 결정한 날, 영역·주제는 영문 소문자와 하이픈(예: `20270101-order-cancel-policy.md`).
2. [_template.md](_template.md)를 복사해 **짧게** 채운다(결정 한두 문단 + 이유 + 영향).
3. 코드·문서에서는 파일 이름으로 가리킨다. 예: `// 결정: 20270101-order-cancel-policy`
4. 이미 있는 결정을 바꿀 때는 **새 파일**을 만들고 머리말 `replaces`에 옛 파일 이름을 적는다. 옛 파일은 지우지 않고 `status: 폐기됨`으로 바꾼다.

Claude Code 에서는 `record-decision` 스킬이 이 과정을 안내한다.

## 찾는 법
```bash
node tools/tdd/list-docs.cjs                 # 결정 목록(날짜·영역·ID·제목)
node tools/tdd/list-docs.cjs --area order
node tools/tdd/list-docs.cjs --id OR1        # 기능ID·화면ID 로 찾기
```
**기능을 만들거나 고치기 전에 관련 결정을 확인한다.**
