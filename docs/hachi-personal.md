# 하치 개인 서버

하치는 OpenMausBot의 한국어 개인 비서 프리셋이다. 통화와 문자로 맡긴 일을 같은 대화에서 이어간다.

## 맥 또는 Ubuntu에서 시작

Node 24 이상, pnpm 10.33.0, Notion 도구에는 Python 3.9 이상이 필요하다. 이 포크의 체크아웃에서 실행한다.

~~~sh
pnpm install --frozen-lockfile
pnpm build
pnpm build:server
pnpm hachi:start
~~~

맥에서 http://127.0.0.1:18879 를 연다. 첫 브라우저 페어링 코드는 같은 컴퓨터의 두 번째 터미널에서 발급한다.

~~~sh
node dist-server/openmausbot.js pair --port 18879 --local
~~~

1. AI 설정에서 모델을 연결하고 준비된 봇 목록에서 **하치**를 선택한다. 모델과 작업 폴더를 확인한 뒤 생성한다. 하치 프리셋은 도구 사용 권한을 **Ask**로 시작한다.
2. 채팅에서 통화를 시작한다. “내일 오후 한 시, 아니 두 시”는 마지막 시각을 사용한다. “내일 점심”은 시각을 한 번 더 묻는다. 개인 실행기는 기본 시간대를 서울로 설정하며 호스트에서 지정한 TZ가 있으면 이를 따른다.
3. 통화 중 도구 승인 카드는 채팅에서 확인한다. “통화 끝내자”로 끊어도 이미 접수한 업무는 서버에서 계속된다. 서버와 AI 엔진이 실행 중이어야 한다.
4. Ubuntu를 상시 서버로 쓸 때 맥과 Android를 같은 HTTPS 서버에 각각 페어링한다. 맥 브라우저는 채팅 클라이언트로 동작한다. 맥 파일을 작업 대상으로 쓸 때는 데스크톱 앱에서 해당 컴퓨터와 작업 범위를 연결한다. [서버 페어링과 HTTPS 구성](self-hosting.md)

기본 작업공간은 사용자 홈의 .hachi/workspace에 둔다. 앱 포트는 18879, 웹훅 포트는 18880이다. OMB_DATA_DIR, OMB_PORT, OMB_WEBHOOK_PORT로 변경할 수 있다.

## 지정 Notion 수신함

Notion integration에 테스트 DB 읽기 및 콘텐츠 추가 권한을 주고 **Plugins → MCP servers → Add server**에서 stdio 도구를 등록한다. 이름은 hachi-notion, 명령은 python3, 인수는 체크아웃의 scripts/hachi/notion_inbox.py 절대경로다. 해당 서버에 이 파일이 있어야 한다.

| 환경 변수 | 값 |
| --- | --- |
| HACHI_NOTION_TOKEN | 수신함에 접근 가능한 토큰. 호스트의 MCP 비밀값 입력란에 저장한다. |
| HACHI_NOTION_DATA_SOURCE_ID | 대상 DB의 데이터 소스 UUID. 보기 ID와 구분한다. |
| HACHI_STATE_DIR | 영수증 SQLite를 보존할 위치. 기본은 사용자 홈의 .hachi. |

도구 목록에서 save_link_brief를 확인하고 하치의 도구 접근 설정에서 활성화한다. 원문 링크, 요약, 실제 확인 범위, 요청 식별자를 저장하고 페이지와 본문을 재조회한 뒤 링크를 반환한다. 생성 응답을 놓치면 같은 요청 ID와 인수로 기존 문서를 조회한다. 문서 생성 여부를 확인할 수 없으면 미확인 상태를 반환한다. 같은 링크를 다른 의도로 다시 맡길 때는 새 요청 ID를 사용한다.

## Android 홈 화면과 예약 푸시

페어링한 Android Chrome에서 HTTPS 앱을 연 뒤 홈 화면에 설치한다. 인스타그램 릴스나 게시물을 공유하고 **정리 맡기기**를 누르면 하치의 기본 대화로 전달한다. 정규 릴스·게시물 주소에서 식별자만 사용하며 추적 매개변수와 공유 문구를 버린다.

개인 서버 소유자 권한으로 페어링하고 알림함에서 **이 기기에 예약 푸시 받기**를 누른다. Android Chrome의 FCM Web Push를 지원한다. 일반 예약 시각이 되면 비서가 다른 작업 중이어도 발송을 시작한다. 조건부 예약은 기존 조건 확인 흐름을 따른다. 외부 발송 결과가 불확실하면 자동 중복 발송을 피하고 미확인으로 기록한다. 알림함에서 서비스 접수와 실패 상태를 확인할 수 있다.

## 음성 제공자

개인 서버에서 직접 연결한 ElevenLabs Agents 계정으로 새 통화 에이전트를 만들면 한국어로 설정한다. 이 경로에는 도구 등록과 서명된 대화 WebSocket URL이 필요하다. MonoGPT 모델 목록에는 ElevenLabs STT와 TTS가 있다. MonoRouter 콘솔에서 요청 규격, 키 권한, 음성 과금 단위와 스트리밍 지원을 확인한 뒤 통화 또는 개별 STT/TTS 경로를 선택한다. [MonoGPT 모델](https://www.monogpt.kr/models) · [MonoRouter 제품 안내](https://www.monogpt.kr/media-s3/promotion-docs/monorouter/monorouter-brochure.pdf)

## 인수 시험

- 음성 위임을 중복 전달해 업무가 한 번 접수되는지 확인한다. 한국어 실제 발화, 끼어들기, 통화 종료 뒤 결과는 실기기에서 확인한다.
- 같은 요청을 재전송하고 별도 요청으로 같은 링크도 보낸다. 별도 요청에만 새 문서가 생겨야 한다.
- 3분 뒤 알림을 예약하고 휴대폰을 잠근다. 채팅 예약, 서비스 접수, 잠금 화면 수신, 탭 후 같은 대화 열림을 각각 기록한다.
- 기존 기억 기능으로 선호를 열람·정정·삭제한다. 오래된 대화에서 삭제한 선호가 되살아나는지도 확인한다.
