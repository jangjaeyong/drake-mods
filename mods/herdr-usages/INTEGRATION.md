# drake-mods 통합 안내

## 어디에 넣을까

[drake-mods](https://github.com/jangjaeyong/drake-mods)의 기존 `mods/`에는 Claude Code가 불러오는 플러그인이 있고, `.claude-plugin/marketplace.json`이 각 플러그인의 경로를 참조합니다. Herdr Usages의 화면은 Herdr Desktop이 불러옵니다. 이 차이를 반영해 **mods/herdr-usages/** 하위 폴더에서 독립적으로 관리합니다.

1. ZIP의 최상위 `herdr-usages/` 폴더를 저장소의 `mods/` 아래에 복사합니다. 이미 폴더가 있으면 변경점을 비교한 뒤 병합합니다.
2. 루트 README의 English와 한국어 섹션에 아래 소개문을 각각 추가합니다. 기존 Claude Code 설치 표와 별도 섹션으로 두면 설치 명령을 혼동하지 않습니다.
3. 저장소 루트에서 `node mods/herdr-usages/test.cjs`로 파서와 Claude 재시도 테스트를 실행합니다. 이 테스트에는 로그인이나 네트워크가 필요 없습니다.
4. 설치된 사용자는 `node mods/herdr-usages/setup.cjs update`로 반영합니다. 신규 사용자는 마지막 인자를 `install`로 바꿉니다. Git으로 소스를 갱신해도 이미 설치된 사본은 자동으로 바뀌지 않습니다.

현재 패키지는 Claude Code의 /plugin install이나 /reload-plugins로 로드되지 않습니다. 마켓플레이스 목록은 수정할 필요가 없습니다.

## 루트 README에 붙일 문구

```markdown
### Herdr Desktop

[Usages](mods/herdr-usages/README.md) adds a quota sidebar for Claude Code, Codex and Antigravity. In v1.2 the Agents list follows pane renames. Open Herdr Desktop, then run `node mods/herdr-usages/setup.cjs install` from the repository root. Use `update` for an existing installation. Windows tested. macOS experimental.
```

```markdown
### Herdr 데스크톱

[Usages](mods/herdr-usages/README.md)는 Claude Code, Codex, Antigravity의 남은 한도와 초기화 시각을 우측 패널에 표시합니다. v1.2부터 터미널 패널 이름이 Agents에도 반영됩니다. Herdr를 켜고 저장소 루트에서 `node mods/herdr-usages/setup.cjs install`을 실행하세요. 기존 사용자는 `install` 대신 `update`를 사용하세요. [한국어 설치 가이드](mods/herdr-usages/GUIDE.ko.md)
```

## 소스와 설치된 파일

| 소스 | 역할 |
| --- | --- |
| setup.cjs | main 레이아웃과 sheet-tabs 복제, 버튼 추가, 설치 검사, 업데이트 및 복구 |
| side.cjs | 설치된 sheet-side 복제 및 agents.js의 제목 표시 변경 |
| main.js | Herdr GPUI 패널. 설치 시 NODE_PATH와 HELPER_PATH를 해당 컴퓨터의 경로로 치환 |
| mod.json, chart.svg | 패널 설정과 아이콘 |
| collector.cjs | Claude, Codex, Antigravity를 병렬 조회해 사용률과 초기화 시각을 정규화 |
| test.cjs | 응답 변환, 모델별 한도 중복 처리, Claude 재시도 횟수, 보조 기록 선택, 기록 없음과 사용량 0% 구분 |
| test-cli.cjs | 실제 자식 프로세스를 이용해 조회 전용 환경 변수와 표준 입출력, 오류 및 시간 초과 후 종료 확인 |
| test-herdr.cjs | 임시 프로필에서 실제 Herdr 검사와 설치 수명 주기, Agents 행 표시 및 클릭 검증 |
| *.cmd | Windows에서 setup.cjs를 호출하는 실행 파일 |

기본 설치 기준점은 `~/.config/herdr-app/`입니다. HERDR_APP_HOME이 있으면 그 경로를 따릅니다.

| 설치 상대 경로 | 내용 |
| --- | --- |
| layouts/drake-usages.json | 사용자가 전환할 수 있는 레이아웃 |
| mods/drake-tabs/ | 기본 탭의 개인용 복사본과 경고 표시 |
| mods/drake-side/ | Agents 블록에 사용하는 개인용 사이드바 복사본 |
| mods/drake-usages/ | 실행 경로를 주입한 패널 코드와 아이콘 |
| data/drake-usages/ | 수집기, paths.json, installed.json, usage.json, 설치 및 업데이트 백업 |

저장소에는 패키지의 원본 소스와 문서를 관리하세요. 설치된 사본에 들어가는 절대 경로, 로컬 사용량 기록, Claude 설정 및 상태줄 백업은 컴퓨터에 남겨 둡니다. Windows와 macOS의 경로는 설치 시 각 기기에서 결정됩니다.

## Agents 이름과 업데이트

Herdr 0.1.21의 `sheet-pane/main.js`는 `pane.name`을 먼저 표시합니다. `drake-side`도 목록을 그릴 때마다 `panes()`를 한 번 읽습니다. `pane.terminal`과 `agent.address`의 전체 문자열을 비교하고 패널 ID도 확인합니다. 예를 들어 `t1`과 `remote/t1`은 서로 다른 터미널입니다. 이름이 비어 있으면 기존 자동 제목 계산을 그대로 사용합니다. 하위 에이전트는 터미널 주소로 연결합니다.

설치기는 `drake-usages` 레이아웃의 Agents 블록만 교체합니다. v1.0이나 v1.1에서 올릴 때는 기존 파일과 레이아웃, 설치 기록을 `data/drake-usages/backup-v1.2`에 보관합니다. 같은 버전의 업데이트를 반복해도 이 백업은 유지됩니다. 기본 모드 구조가 달라지거나 기존 설치와 무관한 `drake-side`가 있으면 업데이트를 중단합니다.

## 수집 방식과 호환성

- Claude는 `~/.claude.json`의 `cachedUsageUtilization.fetchedAtMs`와 `~/.claude/drake-usage.json`의 수정 시각을 비교합니다. 별도 설정 폴더에서는 그 안의 `.claude.json`과 보조 파일을 확인합니다. 내부 캐시는 같은 설정의 로그인 계정과 캐시 계정이 일치할 때만 사용합니다. 설정 원문이나 계정 ID는 결과에 저장하지 않습니다. 보조 파일은 호환되는 Windows 상태줄에만 신규 설치 시 연동합니다.
- 5분 미만이고 공유 한도가 만료되지 않은 기록을 최신순으로 읽습니다. 같은 항목은 최신 값을 우선하고 빠진 행은 다른 유효한 기록에서 보완합니다. `limits`의 `weekly_scoped`와 `model_scoped`에서 Fable 등 모델별 한도를 읽습니다. 내부 형식은 Claude Code 버전에 따라 달라질 수 있습니다.
- 유효한 로컬 기록이 없으면 safe-mode와 세션 기록 비활성화를 적용하고 stream-json의 `get_usage` 제어 요청을 보냅니다. 모델에 대화 프롬프트를 보내지 않습니다. 직접 조회가 실패하거나 한도 값이 비어 있으면 2초 후 로컬 기록을 재확인하고 필요할 때 한 번 재시도합니다. 패널 제한 24초 중 최대 22초를 사용합니다. 두 번 모두 실패하면 로컬 기록과 직전 수집 결과 중 더 최근 기록을 표시합니다. 기록이 없으면 다음 자동 갱신 또는 수동 새로고침 때 다시 시도합니다.
- Codex는 app-server의 account/rateLimits/read를 사용합니다. Antigravity는 agy usage --json의 그룹별 remaining_fraction을 사용률로 변환합니다.
- 인증은 각 CLI가 처리합니다. 브라우저 쿠키나 API 키를 수집하지 않으며 별도 서버를 운영하지 않습니다. CLI 자체는 서비스에 접속합니다.
- 현재 표시되는 패널 번호와 모델 이름은 고정 문구입니다. 공개 배포 전에 main.js의 section 호출부를 확인하세요. 경로 또는 이름을 바꿀 때는 설치 ID, 업데이트 검사, 제거 경로가 함께 맞아야 합니다.

## Windows 콘솔 창과 사용량 조회

Herdr 창이 보이면 패널이 60초마다 Node 수집기를 실행합니다. 수집기는 별도의 셸이나 PTY 없이 각 CLI를 직접 실행합니다. Claude와 Codex는 표준 입력으로 제어 요청을 받고, Antigravity는 인자만 사용합니다. Codex는 응답을 받은 뒤 전용 서버의 입력을 닫고 종료를 기다립니다. 500ms 안에 끝나지 않으면 해당 프로세스만 종료합니다.

Antigravity는 한도 조회 중에도 독립적인 업데이트 프로세스를 시작할 수 있습니다. Windows에서는 이 프로세스가 새 터미널 창을 열 수 있어 `readAgy`가 실행하는 `agy usage --json`에만 [공식 자동 업데이트 설정](https://antigravity.google/docs/cli/troubleshooting/#resolve-self-updater-locks-and-failures)인 `AGY_CLI_DISABLE_AUTO_UPDATE=true`를 전달합니다. 사용자 환경 변수와 대화형 터미널의 업데이트 설정은 유지됩니다.

재발 여부는 실제 콘솔 창 표시 시각, 수집기 자식 프로세스의 PID, Antigravity CLI 로그의 `auto_updater.go` 항목을 대조해 확인합니다. 정상적인 숨김 조회에서도 `conhost.exe`는 실행될 수 있습니다.

## 배포 전 확인

1. `node test.cjs`로 파서를 검사합니다. Herdr가 설치된 기기에서는 `node test.cjs --herdr`로 실제 기본 모드와 레이아웃을 임시 폴더에 복제해 검사합니다. 이때 설치기의 `--offline` 옵션으로 현재 창의 레이아웃 전환을 막습니다. 필요하면 `HERDR_APP_HOME`과 `HERDR_EXE`를 지정하세요.
2. 새 설치와 기존 설치 업데이트를 구분해 확인합니다. Files와 Changes가 그대로 작동하고 Usages를 켜고 끌 수 있어야 합니다. 같은 탭의 패널 두 개를 각각 Rename한 뒤 이름 변경, 해제와 클릭 대상도 확인합니다.
3. 각 CLI 원본 화면과 사용률, 잔여량, 초기화 시각을 대조합니다. Claude가 응답하지 않을 때 이전 값이 최신 값처럼 표시되지 않는지 확인합니다.
4. 업데이트 복구와 제거를 각각 시험합니다. 배포 ZIP에 설치된 설정, 사용량 파일, 개인 백업이 포함되지 않았는지 확인합니다.

v1.2는 Windows Herdr Desktop 0.1.21에서 임시 프로필을 사용해 설치, 업데이트, 복구, 제거와 네이티브 모드 검사를 통과했습니다. 이름 변경과 클릭은 실제 복제본의 AgentList에 테스트 데이터를 제공해 검증했습니다. macOS 실기기와 실제 창에서의 상호작용은 별도 확인이 필요합니다.
