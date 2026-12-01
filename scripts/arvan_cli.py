import ctypes, os, msvcrt, sys, threading, time

kernel32 = ctypes.windll.kernel32

class COORD(ctypes.Structure):
    _fields_ = [('X', ctypes.c_short), ('Y', ctypes.c_short)]

class STARTUPINFO(ctypes.Structure):
    _fields_ = [
        ('cb', ctypes.c_uint32),
        ('lpReserved', ctypes.c_char_p),
        ('lpDesktop', ctypes.c_char_p),
        ('lpTitle', ctypes.c_char_p),
        ('dwX', ctypes.c_uint32),
        ('dwY', ctypes.c_uint32),
        ('dwXSize', ctypes.c_uint32),
        ('dwYSize', ctypes.c_uint32),
        ('dwXCountChars', ctypes.c_uint32),
        ('dwYCountChars', ctypes.c_uint32),
        ('dwFillAttribute', ctypes.c_uint32),
        ('dwFlags', ctypes.c_uint32),
        ('wShowWindow', ctypes.c_uint16),
        ('cbReserved2', ctypes.c_uint16),
        ('lpReserved2', ctypes.c_char_p),
        ('hStdInput', ctypes.c_void_p),
        ('hStdOutput', ctypes.c_void_p),
        ('hStdError', ctypes.c_void_p),
    ]

class STARTUPINFOEX(ctypes.Structure):
    _fields_ = [
        ('StartupInfo', STARTUPINFO),
        ('lpAttributeList', ctypes.c_void_p)
    ]

class PROCESS_INFORMATION(ctypes.Structure):
    _fields_ = [
        ('hProcess', ctypes.c_void_p),
        ('hThread', ctypes.c_void_p),
        ('dwProcessId', ctypes.c_uint32),
        ('dwThreadId', ctypes.c_uint32),
    ]

def run_arvan(args, timeout=15):
    in_r, in_w = os.pipe()
    out_r, out_w = os.pipe()

    hPC = ctypes.c_void_p()
    size = COORD(120, 40)

    res = kernel32.CreatePseudoConsole(size, msvcrt.get_osfhandle(in_r), msvcrt.get_osfhandle(out_w), 0, ctypes.byref(hPC))
    if res != 0:
        raise RuntimeError(f"CreatePseudoConsole failed: {res}")

    size_attr = ctypes.c_size_t()
    kernel32.InitializeProcThreadAttributeList(None, 1, 0, ctypes.byref(size_attr))
    attr_list = ctypes.create_string_buffer(size_attr.value)
    kernel32.InitializeProcThreadAttributeList(attr_list, 1, 0, ctypes.byref(size_attr))

    PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE = 0x00020016
    kernel32.UpdateProcThreadAttribute(
        attr_list, 0, PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE,
        hPC, ctypes.sizeof(hPC), None, None
    )

    si = STARTUPINFOEX()
    si.StartupInfo.cb = ctypes.sizeof(STARTUPINFOEX)
    si.lpAttributeList = ctypes.cast(attr_list, ctypes.c_void_p)

    pi = PROCESS_INFORMATION()
    EXTENDED_STARTUPINFO_PRESENT = 0x00080000

    cmd = "arvan " + " ".join(args)
    created = kernel32.CreateProcessW(
        None, cmd, None, None, False,
        EXTENDED_STARTUPINFO_PRESENT, None, None,
        ctypes.byref(si.StartupInfo), ctypes.byref(pi)
    )
    if not created:
        err = kernel32.GetLastError()
        raise RuntimeError(f"CreateProcessW failed with error {err}")

    os.close(in_r)
    os.close(out_w)

    output = []
    def reader():
        while True:
            try:
                data = os.read(out_r, 4096)
                if not data:
                    break
                output.append(data)
            except Exception:
                break

    t = threading.Thread(target=reader)
    t.start()

    kernel32.WaitForSingleObject(pi.hProcess, int(timeout * 1000))
    time.sleep(0.5)
    kernel32.ClosePseudoConsole(hPC)
    t.join(timeout=2)
    os.close(out_r)
    os.close(in_w)

    exit_code = ctypes.c_uint32()
    kernel32.GetExitCodeProcess(pi.hProcess, ctypes.byref(exit_code))
    kernel32.CloseHandle(pi.hProcess)
    kernel32.CloseHandle(pi.hThread)

    raw_text = b"".join(output).decode('utf-8', errors='ignore')
    import re
    ansi_escape = re.compile(r'\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])')
    clean_text = ansi_escape.sub('', raw_text)
    return exit_code.value, clean_text

if __name__ == '__main__':
    args = sys.argv[1:] if len(sys.argv) > 1 else ['ec', 'list']
    code, out = run_arvan(args)
    print(f"Exit code: {code}")
    print(out)

