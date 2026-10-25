# 행사 배포 가이드 (Render)

행사 당일에 쓸 서버를 Render에 올리는 순서입니다. 설정은 [render.yaml](render.yaml)에 모두 들어 있어서, 아래 순서대로 진행하면 돼요.

## 꼭 기억할 세 가지

- **서버는 1대만 써요.** 게임 상태를 서버 메모리에 들고 있어서, 여러 대로 늘리면 오히려 상태가 갈라집니다.
- **행사 중에는 배포하지 않아요.** 배포(코드 반영)하면 서버가 새것으로 바뀌면서 진행 중인 게임이 초기화돼요. 참가자는 자동으로 다시 들어오지만 그 판은 사라집니다.
- **행사 당일엔 유료 인스턴스를 써요.** 무료는 15분 동안 아무도 없으면 잠들고(깨어나는 데 1분쯤), Render가 언제든 재시작할 수 있어요.

## 1. GitHub에 올리기 (처음 한 번)

Render는 GitHub 저장소에서 코드를 가져가요. 비공개 저장소로 만들어 올리세요.

```bash
gh repo create mini-games --private --source=. --push
```

GitHub 웹에서 하려면 New repository로 빈 비공개 저장소를 만든 뒤, 화면에 나오는 `git remote add origin …`과 `git push -u origin main`을 실행하면 돼요.

## 2. Render에서 서비스 만들기 (처음 한 번)

1. [render.com](https://render.com)에 GitHub 계정으로 가입하거나 로그인해요.
2. 대시보드에서 **New → Blueprint**를 고르고 GitHub 저장소 `mini-games`를 연결해요. 처음이면 Render가 저장소 접근 권한을 물어봐요.
3. Render가 `render.yaml`을 읽어 `mini-games` 웹 서비스 하나를 보여줘요. 지역이 `singapore`, 요금제가 `free`인지 확인하고 배포를 눌러요.
4. 배포가 끝나면 서비스 화면 위쪽에 주소가 생겨요. 예: `https://mini-games-xxxx.onrender.com` (이름이 이미 쓰이고 있으면 Render가 뒤에 글자를 붙여요.)

지역은 서비스를 만든 뒤에는 바꿀 수 없어요.

## 3. 진행자 주소 확인

진행자 키(`HOST_KEY`)는 서비스를 처음 만들 때 Render가 무작위로 정해 둬요. 진행자 주소는 둘 중 한 곳에서 찾으면 돼요.

- 서비스의 **Logs**에서 `진행자 화면:`으로 시작하는 줄의 주소를 복사해요.
- 또는 **Environment**에서 `HOST_KEY` 값을 확인하고 `https://내-주소.onrender.com/host?key=값`으로 열어요.

진행자 노트북에서 이 주소를 열고 **북마크**해 두세요. 참가자 주소는 진행자 화면의 QR에 자동으로 들어가요.

키를 직접 정하고 싶으면 Environment에서 `HOST_KEY`를 영문·숫자로 바꾸고 저장하세요. 저장하면 서버가 다시 시작돼요.

## 4. 리허설

- 휴대폰으로 진행자 화면의 QR을 찍고 두 게임을 한 판씩 해보세요. 와이파이와 LTE 둘 다 해보면 좋아요.
- 가짜 참가자 100명으로 확인하려면 내 컴퓨터에서 실행해요. 주소는 내 서비스 주소로 바꾸세요.

```bash
npm run bots -- 100 https://mini-games-xxxx.onrender.com
```

- 무료 플랜은 15분 동안 아무도 없었다면 첫 접속에 1분쯤 걸려요. 정상이에요.

## 5. 행사 전날: 유료 인스턴스로 바꾸기

[render.yaml](render.yaml)에서 한 줄을 바꾸고 push해요.

```yaml
    plan: 0.5c-512mb
```

`0.5c-512mb`는 0.5 CPU·512MB 유료 인스턴스(예전 이름 Starter)이고 잠들지 않아요. Render에 결제 수단이 등록돼 있어야 해요. 요금은 [render.com/pricing](https://render.com/pricing)에서 확인하세요. 바꾼 뒤에는 리허설을 한 번 더 해요.

## 6. 행사 당일 체크리스트

- [ ] 시작 30분 전에 진행자 화면 열어 두기(북마크한 주소)
- [ ] 진행자 노트북 전원 연결하고 잠자기 끄기
- [ ] 행사장 와이파이가 불안하면 진행자 노트북은 휴대폰 핫스팟에 연결하기
- [ ] **행사 중에는 git push 하지 않기.** 더 확실하게 하려면 Render 서비스 Settings에서 Auto-Deploy 끄기
- [ ] 참가자에게 "게임하는 동안 화면을 켜 두세요" 안내하기

문제가 생기면:

- 서버가 재시작돼도 진행자 화면과 참가자 휴대폰은 알아서 다시 연결돼요. 참가자는 저장된 닉네임으로 다시 들어오니, 게임은 대기실부터 다시 시작하면 돼요.
- 휴대폰 한 대만 안 되면 새로고침해 보게 하세요. 다른 기기로 들어오면 새 참가자로 들어와요.

## 7. 행사 후

비용이 계속 나가지 않게 `plan: free`로 되돌리고 push하거나, Render 서비스 Settings에서 서비스를 일시 중지(Suspend)하세요.

## 설정 설명

| render.yaml 설정 | 값 | 이유 |
| --- | --- | --- |
| `region` | `singapore` | 한국에서 가장 가까운 지역 |
| `plan` | `free`, 행사 때 `0.5c-512mb` | 준비 기간엔 무료, 행사 땐 잠들지 않게 |
| `numInstances` | `1` | 게임 상태가 메모리에 있어서 서버는 1대만 |
| `buildCommand` | `npm ci --omit=dev` | 잠금 파일 그대로 설치하고 테스트용 패키지는 빼기 |
| `startCommand` | `node server/index.js` | 서버 시작 |
| `healthCheckPath` | `/healthz` | 새 버전이 정상으로 뜬 걸 확인한 뒤에 바꿔 끼우기 |
| `autoDeployTrigger` | `commit` | push하면 자동 배포 |
| `HOST_KEY` | 자동 생성 | 진행자 화면 잠금 |

Node 버전은 [.node-version](.node-version)에서 22로 고정했어요. 버전을 정하지 않으면 Render가 그때그때 최신 버전을 쓰기 때문이에요.
