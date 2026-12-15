# 올해의 성취 (iPhone PWA)

한 해의 목표를 세우고 경과를 기록하는 성취 관리 앱입니다. 빌드 없이 정적 파일만으로 동작합니다.

## iPhone에 설치하기
PWA는 **HTTPS 주소**에서만 홈 화면 설치와 오프라인 기능이 동작합니다. 이 폴더를 정적 호스팅에 올리세요.

1. `achievement-pwa` 폴더 전체를 GitHub Pages / Netlify / Cloudflare Pages / Vercel 등에 업로드
2. iPhone **Safari**로 배포 주소 접속
3. 공유 버튼(□↑) → **홈 화면에 추가**

로컬 확인: `python -m http.server 8000` 후 브라우저에서 `http://localhost:8000`

## 파일 구성
| 파일 | 역할 |
|---|---|
| `index.html` | 앱 진입점 (iOS 전체화면 메타 태그 포함) |
| `style.css` | 토스 스타일 디자인 (라이트/다크 자동) |
| `app.js` | 앱 로직 전체 |
| `sw.js` | 오프라인 캐시 서비스워커 (앱 파일을 수정하면 `CACHE` 버전을 올리세요) |
| `manifest.webmanifest`, `icons/` | 설치용 매니페스트와 아이콘 |

## 데이터
- 모든 데이터는 기기의 `localStorage`에만 저장됩니다 (서버 전송 없음).
- 설정 탭에서 JSON 백업 내보내기/가져오기를 할 수 있습니다. 기기 변경 전에 꼭 백업하세요.
- Safari에서 쓰던 데이터와 홈 화면 앱의 데이터는 **저장소가 분리**됩니다. 홈 화면에 추가한 뒤에는 앱에서 새로 시작하거나 백업을 가져오세요.
