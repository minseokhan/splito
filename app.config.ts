import type { ExpoConfig } from "expo/config";

const APP_ID = "com.hanms.splito";
const LINK_DOMAIN = process.env.EXPO_PUBLIC_LINK_DOMAIN ?? "splito-trip.vercel.app";

const config: ExpoConfig = {
  name: "스플리토",
  slug: "splito",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "splito",
  userInterfaceStyle: "light",
  ios: {
    // 루트 icon.png(새 브랜드 마크)를 쓴다. Icon Composer 번들(assets/expo.icon)은 Expo 기본 심볼이라 지웠다.
    bundleIdentifier: APP_ID,
    usesAppleSignIn: true,
    associatedDomains: [`applinks:${LINK_DOMAIN}`],
    // 표준 HTTPS(TLS)만 쓴다. 이 값이 없으면 TestFlight 업로드마다 수출 규정 질문에 답해야 한다.
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
  },
  android: {
    package: APP_ID,
    adaptiveIcon: {
      backgroundColor: "#FFFFFF",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [{ scheme: "https", host: LINK_DOMAIN, pathPrefix: "/i/" }],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  web: {
    // "static"이면 dev 서버가 웹 요청마다 서버 렌더를 돌고, supabase 세션 저장소가 window를 만지다 Metro째 죽는다.
    // 앱은 웹으로 배포하지 않는다(랜딩은 web/ 정적 HTML). SPA로 두면 서버 렌더가 없다.
    output: "single",
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    "./plugins/with-ios-scene",
    "expo-router",
    "expo-secure-store",
    "expo-font",
    ["expo-build-properties", { ios: { deploymentTarget: "16.4" } }],
    [
      "expo-image-picker",
      {
        cameraPermission: "영수증을 찍어 지출을 기록하려면 카메라 권한이 필요해요.",
        photosPermission: "영수증·결제 캡처를 불러오려면 사진 접근 권한이 필요해요.",
      },
    ],
    [
      "expo-speech-recognition",
      {
        microphonePermission: "말로 지출을 기록하려면 마이크 권한이 필요해요.",
        speechRecognitionPermission: "말한 내용을 글자로 바꾸려면 음성 인식 권한이 필요해요.",
      },
    ],
    [
      "expo-notifications",
      {
        // 안드로이드 상태바 아이콘은 단색만 쓸 수 있다. 앱 아이콘을 그대로 넣으면 흰 덩어리로 보인다.
        icon: "./assets/images/android-icon-monochrome.png",
        color: "#208AEF",
        defaultChannel: "default",
      },
    ],
    [
      "expo-splash-screen",
      {
        backgroundColor: "#FFFFFF",
        image: "./assets/images/splash-icon.png",
        imageWidth: 76,
      },
    ],
  ],
  extra: {
    eas: { projectId: "8ea12de8-06e1-4858-84b4-5d5729527706" },
  },
  // EAS Update: JS만 바뀐 수정은 빌드 없이 `eas update --channel <프로필>`로 내려보낸다.
  // fingerprint: 네이티브가 바뀌면 런타임 버전이 달라져 옛 빌드는 새 업데이트를 받지 않는다(크래시 방지).
  runtimeVersion: { policy: "fingerprint" },
  updates: { url: "https://u.expo.dev/8ea12de8-06e1-4858-84b4-5d5729527706" },
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
