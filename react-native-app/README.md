# 우연 러닝 · React Native

Expo SDK 54 기반 Android 앱이다. 기존 RunningApp 백엔드와 같은 계정, 목표, 미션, 주행 기록 API를 사용한다.

## Android 에뮬레이터에서 실행

Node.js 22.11 이상과 npm, JDK 17, Android SDK가 필요하다. Android Studio에서 에뮬레이터를 켜고, 저장소 루트에서 백엔드를 시작한다.

```sh
node backend/server.mjs
```

다른 터미널에서 아래 명령을 실행한다. 첫 Android 빌드는 Gradle과 SDK 의존성을 다운로드한다.

```sh
cd react-native-app
npm ci
npm run android
```

기본 API 주소는 Android 에뮬레이터에서 PC를 가리키는 `http://10.0.2.2:3000`이다. USB로 연결한 기기에서는 `adb reverse tcp:3000 tcp:3000` 실행 후 이 폴더의 `.env.local`에 `EXPO_PUBLIC_API_URL=http://127.0.0.1:3000`을 설정하고 Metro를 재시작한다.

## 시연

홈, 미션, 기록, 마이 탭을 기존 테스트 계정으로 확인할 수 있다. 초기 측정은 2km 이상 3회이며 미션 추천과 판정은 서버가 담당한다. 주행 화면은 위치 권한을 사용하고 지도 타일을 표시하려면 인터넷 연결이 필요하다. 미션을 중단하면 해당 설치의 로컬 저장소에 주행 상태가 남는다. 같은 기기에서 같은 계정으로 홈을 열어 재개할 수 있다.

Android 패키지는 `com.wooyeon.running.mobile`이다. 로그인 세션과 중단한 주행은 이 앱의 저장 공간을 사용한다.
