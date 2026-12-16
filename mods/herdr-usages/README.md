# Herdr Usages 1.2

Herdr Desktop의 **Files · Changes · Usages**에서 Claude Code, Codex, Antigravity의 사용률과 잔여량, 초기화 시각을 한눈에 확인합니다. 기존 터미널 배치를 유지하면서 오른쪽 패널을 전환합니다.

**v1.2**에서는 터미널 패널의 **Rename**으로 지정한 이름이 왼쪽 Agents에도 바로 표시됩니다. 같은 탭에 Claude Code를 여러 개 띄워도 각각 구분됩니다. 이름을 비워 저장하면 기존 공간 이름과 작업 제목 표시로 돌아갑니다.

[설치와 사용법](GUIDE.ko.md) · [drake-mods 통합 안내](INTEGRATION.md) · [English](#english)

## 빠른 시작

저장소 전체를 내려받아 `../herdr-common` 폴더를 함께 유지하세요. Usages만 설치해도 됩니다. 이후 **이 README가 있는 폴더**에서 시작하세요. Herdr를 한 번 실행해 기본 레이아웃을 만든 뒤 켜 둡니다. 기존 v1.0과 v1.1 사용자는 **업데이트** 행을 선택하세요.

| 작업 | Windows | macOS / Linux 터미널 |
| --- | --- | --- |
| 처음 설치 | `Install.cmd` | `node setup.cjs install` |
| 기존 설치 업데이트 | `Update.cmd` | `node setup.cjs update` |
| v1.2 업데이트 직전 상태 복구 | `Rollback.cmd` | `node setup.cjs rollback` |
| 제거 | `Uninstall.cmd` | `node setup.cjs remove` |

설치 후 `drake-usages` 레이아웃에서 **Usages 1.2 → 새로고침**을 누르세요. Claude는 5분 이내의 **Claude 캐시**와 **상태줄 기록** 중 최신 값을 먼저 사용합니다. 유효한 기록이 없을 때만 **CLI 직접 조회**를 실행합니다. Fable 한도는 계정 응답에 있을 때만 표시됩니다.

Node.js 22를 권장합니다. npm 의존성 설치는 필요 없습니다. 각 서비스 CLI에서 먼저 로그인해야 합니다. Windows에서 검증했고 macOS와 Linux는 실기기 검증 전입니다.

## English

Herdr Usages adds a right-hand quota panel to Herdr Desktop. It checks Claude Code's local cache and status line first and calls the Claude CLI only when neither has a valid reading under five minutes old. Codex and Antigravity use their local CLIs. It runs independently of the Claude Code marketplace.

In v1.2, **Rename** a terminal pane to show its name in Agents. Clear the name to restore the usual title. Only the Agents block of the `drake-usages` layout uses the private `drake-side` copy.

1. Extract the full archive. Open Herdr Desktop and sign in to the CLIs you use. Node.js 22 is recommended.
2. In this folder, run `node setup.cjs install` for a new installation or `node setup.cjs update` for an existing one. Windows users can double-click the matching command file in the table.
3. Select the `drake-usages` layout and open **Usages**. The interface is in Korean. Refreshes run once per minute while the window is visible.
4. Use `node setup.cjs rollback` to restore the version you upgraded from, or `node setup.cjs remove` to uninstall. Removal deletes the module's local data and backup.

Windows was tested with Herdr Desktop 0.1.21. macOS support is experimental. A compatible Windows Claude status-line script may be backed up and extended during fresh installation. The updater leaves the script intact.

Run `node test.cjs` for parser tests or `node test.cjs --herdr` to also check the installed Herdr sources in a temporary profile.
