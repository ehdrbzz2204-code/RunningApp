[러닝 앱 실행 방법 - 직접 빌드]

■ 1. 설치 (처음 한 번)
- Node.js LTS: https://nodejs.org
- Git
- JDK 17 (Android Studio 설치하면 같이 들어있음)
- Android Studio 설치 후 한 번 실행 → SDK 다운로드까지 끝내기
  (SDK Manager에서 Android SDK Platform 최신, Command-line Tools 확인)

■ 2. 환경변수 (처음 한 번)
[맥] ~/.zshrc 맨 아래에 추가 후 source ~/.zshrc
export ANDROID_HOME=$HOME/Library/Android/sdk
export PATH=$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator

[윈도우] 시스템 환경변수에 추가
ANDROID_HOME = C:\Users\내이름\AppData\Local\Android\Sdk
Path에 %ANDROID_HOME%\platform-tools, %ANDROID_HOME%\emulator 추가
(추가 후 터미널 새로 열기)

확인: adb --version

■ 3. 에뮬레이터 만들기 (처음 한 번)
Android Studio → Device Manager → Create Device
→ Pixel 7, 최신 시스템 이미지(API 34~35)
(폰 쓸 거면 USB 디버깅 켜고 연결)

■ 4. 코드 받고 처음 빌드 (처음 한 번, 10분 정도)
git clone [저장소 주소]
cd [저장소]/frontend/src/frontend-expo
npm install
(에뮬레이터 먼저 켜 두기)
npx expo run:android

→ 앱 설치되고 자동으로 실행됨.

■ 5. 그 다음부터 매번
1) 에뮬레이터 켜기
2) cd [저장소]/frontend/src/frontend-expo
3) npx expo start
4) 터미널에서 a 키 → 에뮬레이터에서 앱 열림
코드 저장하면 자동 반영됨. 다시 빌드할 필요 없음.

■ 6. 다시 npx expo run:android 해야 하는 경우
- 새 패키지 npm install 했을 때 (특히 네이티브 라이브러리)
- app.json 권한/플러그인 바뀌었을 때
- git pull 후 앱 죽거나 빨간 화면 뜰 때

■ 7. 에러 나면
- SDK location not found
  → ANDROID_HOME 설정 확인. 또는 frontend-expo/android/local.properties 파일에
    sdk.dir=SDK경로 한 줄 넣기 (맥: /Users/내이름/Library/Android/sdk)
- Exec failed ... node (Gradle이 node 못 찾음)
  → node -v 되는 같은 터미널에서 실행. 그래도 안 되면
    cd android && ./gradlew --stop 후 다시 빌드
    (Android Studio는 Dock 말고 터미널에서 열기)
- package.json does not exist
  → frontend-expo 폴더에서 명령 실행했는지 확인
- 앱 빨간 화면/Unable to load script
  → Metro(npx expo start) 켜져 있는지, adb reverse tcp:8081 tcp:8081 실행
- 지도 안 보임
  → 에뮬레이터 인터넷 확인, 에뮬레이터 설정에서 Graphics를 Hardware로
