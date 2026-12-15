# PC용 실행기 (윈도우)

설치된 크롬(없으면 엣지)을 주소창 없는 앱 창으로 띄우는 작은 실행 파일입니다.

빌드: `x86_64-w64-mingw32-windres -c 65001 app.rc -O coff -o app.res && x86_64-w64-mingw32-gcc -Os -s -municode -mwindows main.c app.res -o SJNote.exe -ladvapi32 -lshell32`
