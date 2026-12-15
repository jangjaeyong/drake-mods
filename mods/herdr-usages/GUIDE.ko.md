# Herdr Usages 1.2 설치와 사용법

[첫 화면](README.md) · [저장소 통합](INTEGRATION.md)

## 1. 설치 전 준비

Herdr Desktop의 기본 `main` 레이아웃을 복제하고 상단 탭과 우측 패널을 추가하는 모드입니다. Node.js 수집기가 이 컴퓨터에 로그인된 CLI를 실행합니다. 별도 서버나 DB가 필요하지 않습니다. 서비스에서 최신 한도를 받으려면 네트워크 연결이 필요합니다.

- 압축을 원하는 일반 폴더에 **전부** 풉니다. ZIP 안에서 바로 실행하거나 cmd 파일만 따로 옮기지 마세요.
- Herdr를 켜 둡니다. 4개 패널에서 진행 중인 세션은 닫을 필요가 없습니다.
- 터미널에서 `node -v`로 Node.js를 확인합니다. 22 버전을 권장합니다. npm install은 필요 없습니다.
- 사용하는 서비스의 CLI에 로그인합니다. 일부가 없으면 해당 카드의 조회가 실패할 수 있습니다.
- 설치 파일은 업데이트와 제거를 위해 보관하세요. 설치가 끝나면 모드는 Herdr 설정 폴더에서 실행됩니다.

## 2. Windows

ZIP을 저장소의 `mods` 폴더에 풀고 생성된 `herdr-usages` 폴더로 들어갑니다. 예를 들어 `D:\workspace\ai\drake-mods\mods\herdr-usages`입니다. 설치 대상은 현재 사용자 계정입니다.

### v1.0 또는 v1.1을 이미 쓰는 경우

1. **Update.cmd**를 더블클릭합니다. 기존 설치를 먼저 제거하면 백업을 만들 수 없습니다.
2. 콘솔에서 `Usages 1.2 updated`를 확인합니다.
3. Herdr의 **Usages 1.2 → 새로고침**을 누릅니다. 화면이 바뀌지 않으면 기본 main 레이아웃으로 전환했다가 drake-usages로 돌아갑니다.
4. Claude 카드에 **Claude 캐시**, **상태줄 기록**, **CLI 직접 조회** 중 하나가 뜨는지 확인합니다. Claude가 작업하지 않는 동안에도 조회합니다.

업데이트는 수집기, 패널 코드, CLI 경로 설정을 갱신합니다. 설치된 `sheet-side`를 `drake-side`로 복제하고 `drake-usages` 레이아웃의 Agents 블록만 복제본에 연결합니다. 기존 탭, 패널 배치, Claude 상태줄, Herdr 기본 모드는 유지됩니다. 다시 업데이트하면 `drake-side`를 새로 만들므로 직접 편집한 사본은 미리 보관하세요.

### 처음 설치하는 경우

1. **Install.cmd**를 더블클릭합니다. 세 모드의 검사 결과와 `Usages 1.2 installed`를 확인합니다.
2. 자동으로 바뀌지 않으면 레이아웃 메뉴에서 `drake-usages`를 선택합니다. Windows 기본 단축키 Ctrl+Shift+L로 순환할 수도 있습니다.
3. Files와 Changes 옆에 생긴 Usages를 엽니다. 창 폭이 좁으면 아이콘만 표시될 수 있습니다.

호환되는 기본 경로의 Claude Bash 상태줄을 감지한 경우 설치기가 원본을 백업하고, 한도 정보를 보조 파일로 저장하는 구문을 삽입합니다. 이 보조 기능은 Git Bash와 jq를 사용합니다. 호환되지 않으면 건너뜁니다. 직접 조회는 상태줄이 없어도 동작합니다.

## 3. macOS

맥에서는 같은 패키지를 새로 설치합니다. Windows 설정 폴더에는 Windows용 실행 파일 경로가 들어 있으므로 맥으로 복사하지 마세요. Herdr Desktop을 한 번 실행한 다음 터미널에서 압축을 푼 폴더로 이동합니다. 다음은 저장소에 통합한 경우의 예입니다.

```sh
cd ~/workspace/drake-mods/mods/herdr-usages
node -v
command -v claude codex agy
node setup.cjs install
```

실제 경로가 다르면 터미널에 `cd `를 입력한 뒤 Finder에서 setup.cjs가 있는 폴더를 끌어다 놓고 Enter를 누릅니다. CLI 경로가 나오지 않으면 해당 CLI가 설치된 터미널 환경을 확인하세요.

Herdr 실행 파일을 찾지 못하면 Finder에서 Herdr.app의 **패키지 내용 보기 → Contents → MacOS**를 엽니다. 실제 파일명에 맞춰 다음 예시의 경로를 바꿉니다.

```sh
export HERDR_EXE="/Applications/Herdr.app/Contents/MacOS/herdr-app"
node setup.cjs install
```

기존 설치는 `node setup.cjs update`로 갱신합니다. 새 터미널에서 업데이트하거나 제거할 때도 필요한 경우 같은 환경변수를 지정합니다. macOS 신규 설치는 Claude 상태줄에 보조 구문을 추가하지 않습니다. 이 설치 경로는 실기기 확인 전입니다.

## 4. 패널 읽는 법

### Agents에서 패널 이름 확인

1. `drake-usages` 레이아웃에서 같은 탭의 두 Claude Code 패널을 각각 **Rename**으로 `결제 API`, `결제 테스트`로 이름 붙입니다.
2. 왼쪽 Agents에서 이름을 클릭해 해당 패널에 포커스가 가는지 확인합니다. Pinned, Needs you, Done, Working, Idle과 공간별 정렬에 모두 적용됩니다. Idle이 접혀 있으면 펼치세요. 사이드바가 좁을 때는 아이콘에 마우스를 올리면 이름이 보입니다.
3. 이름을 변경하거나 비워 저장합니다. 변경한 이름은 즉시 반영되고, 비우면 기존 자동 표시로 돌아갑니다. 사용량 새로고침 주기와 무관합니다.

### Usages 카드

| 화면 | 의미 | 대조하는 방법 |
| --- | --- | --- |
| Claude 5h / 7d | 같은 계정의 Opus와 Sonnet이 공유하는 세션 및 주간 한도 | Claude Code에서 `/usage` |
| Claude Fable · 7d | 서비스가 별도로 제공한 모델별 주간 한도 | Current week (Fable) |
| Codex | 계정이 제공한 기간별 한도. 주간만 보일 수도 있음 | Codex에서 `/status`의 Weekly limit |
| Antigravity | Gemini 등 모델 그룹별 주간·시간 한도 | 터미널에서 `agy usage --json` |

막대는 **사용한 비율**입니다. 사용 30%이면 잔여 70%입니다. 70% 이상이면 주황색과 !, 90% 이상이면 빨간색과 !!가 표시됩니다. 최신 값 중 가장 높은 경고 단계가 탭에 반영됩니다. 역할과 모델 안내 문구는 고정이며 현재 패널에서 구동되는 모델을 자동으로 감지하지 않습니다. 서로 다른 Claude 계정 두 개를 따로 집계하지 않습니다.

창이 보이는 동안 60초 간격으로 조회합니다. 카드 상단은 수집 시각이며 각 막대 아래에는 컴퓨터 현지 시간대의 초기화 시각과 남은 시간이 표시됩니다. 사용량은 서비스 집계 기준이며 컨텍스트 창 잔량이나 API 결제액과는 별개입니다.

- **Claude 캐시**는 Claude Code가 사용량을 가져온 시각, **상태줄 기록**은 보조 파일을 저장한 시각을 기준으로 합니다. 둘 다 5분 미만이면 최신 기록을 먼저 쓰고, 누락된 한도는 다른 최신 기록에서 보완합니다. 상태줄 저장 시각은 서비스 집계 시각과 다를 수 있습니다.
- **CLI 직접 조회**는 최신 로컬 기록이 없어 Claude Code의 `get_usage` 응답을 읽은 경우입니다. 표시 시각은 CLI 응답을 받은 시각이며 Claude Code 자체도 캐시를 사용할 수 있습니다.
- 직접 조회가 실패하면 2초 뒤 로컬 기록을 다시 확인하고, 필요하면 한 번 더 조회합니다. 두 번 모두 실패하면 가장 최근 기록을 보여 줍니다.
- **잠시 후 다시 시도해 주세요**는 Claude의 이전 기록도 없을 때 표시됩니다. 다음 60초 자동 갱신과 **새로고침** 모두 같은 순서로 다시 확인합니다.
- **이전 기록**은 조회가 실패했거나 5분 이상 지난 값입니다. 초기화 예정 시각을 지난 수치는 새 응답이 올 때까지 숨깁니다.
- **5시간 한도 초기화 직후**에는 Claude가 보내는 값에 따라 표시가 달라집니다. 0%를 받으면 사용 0%와 잔여 100%를 표시합니다. 만료된 값이 계속 오면 퍼센트를 숨기고 **초기화 시각 경과 · 갱신 대기**로 표시합니다. 주간 한도만 오면 5h 행은 생략합니다.

## 5. 문제 해결

| 증상 | 확인할 사항 |
| --- | --- |
| 이미 설치되었다는 메시지 | 기존 설치라면 Update.cmd를 사용합니다. 이름이 충돌하면 임의 삭제 전에 해당 레이아웃과 폴더를 확인합니다. |
| Unsupported layout 또는 Unsupported Herdr version | 설치 로그에서 레이아웃, sheet-tabs, sheet-side의 호환성을 확인합니다. v1.2는 Herdr 0.1.21 구조를 기준으로 합니다. |
| Name conflict | 별도의 drake-side가 이미 있으면 덮어쓰지 않습니다. 기존 사본의 용도와 참조 레이아웃을 확인하세요. |
| Rename이 보이지 않음 | drake-usages 레이아웃인지, 패널의 Rename을 사용했는지 확인합니다. Agents에는 상태를 보고하는 터미널만 나타납니다. |
| Usages 버튼이 보이지 않음 | drake-usages 레이아웃을 선택하고 창 폭을 넓힙니다. |
| Claude 수치가 오래됐거나 Fable이 없음 | 새로고침 후 카드의 출처와 시각을 확인하고 Claude Code의 `/usage`와 대조합니다. CLI 버전이나 계정 응답에 따라 Fable 값이 빠질 수 있습니다. |
| 특정 서비스만 조회 실패 | 해당 CLI 로그인과 paths.json의 실행 파일 경로를 확인합니다. Node 버전 관리 도구로 런타임을 바꾼 경우 설치 폴더에서 업데이트를 다시 실행합니다. |
| 전체 수집 실패 | 아래 진단 명령으로 Node 실행과 수집기 출력을 확인합니다. |

기본 데이터 폴더에서 수집기를 한 번 실행하면 실제 CLI를 조회하고 usage.json을 갱신합니다. HERDR_APP_HOME을 직접 설정했다면 기본 위치 대신 지정한 폴더 아래의 data/drake-usages를 사용합니다.

**Windows PowerShell**

```powershell
node "$HOME\.config\herdr-app\data\drake-usages\collector.cjs"
```

**macOS**

```sh
node "$HOME/.config/herdr-app/data/drake-usages/collector.cjs"
```

## 6. 복구와 제거

- **잠시 끄기** — main 레이아웃으로 전환합니다. 모드 파일은 남습니다.
- **업데이트 되돌리기** — Rollback.cmd 또는 `node setup.cjs rollback`을 실행합니다. `data/drake-usages/backup-v1.2`에서 v1.2로 올리기 직전의 패널, 수집기, 경로 설정과 설치 기록을 복원합니다. Agents는 다시 sheet-side를 사용하고 drake-side는 제거됩니다. 이후 변경한 레이아웃 배치는 유지됩니다. 복구가 끝나면 해당 백업을 지우고 이전 `backup-v1`은 유지합니다. v1.2를 새로 설치한 경우에는 이전 버전 백업이 없습니다.
- **완전 제거** — 개인적으로 수정한 파일을 따로 보관한 뒤 Herdr를 켜고 Uninstall.cmd 또는 `node setup.cjs remove`를 실행합니다. 전용 레이아웃과 모드, 데이터 폴더, 백업, 설치기가 추가한 상태줄 구문과 보조 파일이 제거됩니다.
- **제거 시 레이아웃 전환 실패** — main을 먼저 선택하고 Herdr를 닫은 뒤 압축 해제 폴더에서 `node setup.cjs remove --offline`을 실행합니다. 이 옵션은 실행 중인 앱에 레이아웃 전환 요청을 보내는 단계를 생략합니다.
