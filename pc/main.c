// 필기 노트 실행기: 설치된 크롬(없으면 엣지)을 주소창 없는 앱 창으로 띄운다.
// 브라우저 엔진을 따로 담지 않아 파일이 작고, 노트는 그 브라우저에 그대로 보관된다.
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <shellapi.h>

#define URL L"https://rhtkdals1106-sketch.github.io/write-app-web/"

static int find(const wchar_t *exe, wchar_t *out, DWORD cb) {
    wchar_t key[260];
    HKEY roots[2] = { HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE };
    lstrcpyW(key, L"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\");
    lstrcatW(key, exe);
    for (int i = 0; i < 2; i++) {
        DWORD sz = cb;
        if (RegGetValueW(roots[i], key, NULL, RRF_RT_REG_SZ, NULL, out, &sz) == ERROR_SUCCESS
            && GetFileAttributesW(out) != INVALID_FILE_ATTRIBUTES) return 1;
    }
    return 0;
}

int WINAPI wWinMain(HINSTANCE h, HINSTANCE p, PWSTR args, int show) {
    wchar_t path[1024], cmd[2048];
    if (find(L"chrome.exe", path, sizeof(path)) || find(L"msedge.exe", path, sizeof(path))) {
        STARTUPINFOW si; PROCESS_INFORMATION pi;
        ZeroMemory(&si, sizeof(si)); si.cb = sizeof(si);
        lstrcpyW(cmd, L"\""); lstrcatW(cmd, path); lstrcatW(cmd, L"\" --app=" URL);
        if (CreateProcessW(NULL, cmd, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
            CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
            return 0;
        }
    }
    ShellExecuteW(NULL, L"open", URL, NULL, NULL, SW_SHOWNORMAL);   // 둘 다 없으면 기본 브라우저로
    return 0;
}
