using System.Runtime.InteropServices;
using MKNote.Core.Localization;
using MKNote.Core.Models;

namespace MKNote.App.Services;

/// <summary>
/// Win32 系统级全局热键服务（ADR-003 / TASK-M1-01）：
/// 使用 Comctl32 SetWindowSubclass（uIdSubclass = 4202，与 SystemTrayService 的 4201 隔离）监听 WM_HOTKEY，
/// 长期固定托管委托防 GC 回收，回调内强制 try/catch 杜绝异常穿透原生栈帧，并在 WM_NCDESTROY 与 Dispose 双路径幂等反注册。
/// </summary>
internal sealed class GlobalHotKeyService : IDisposable
{
    public const int HotKeyIdShowHide = 1;
    public const int HotKeyIdNewNote = 2;
    public const int HotKeyIdSearch = 3;

    private const nuint SubclassId = 4202;

    private delegate nint SubclassProcDelegate(nint hWnd, uint uMsg, nuint wParam, nint lParam, nuint uIdSubclass, nuint dwRefData);

    [DllImport("comctl32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowSubclass(nint hWnd, SubclassProcDelegate pfnSubclass, nuint uIdSubclass, nuint dwRefData);

    [DllImport("comctl32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool RemoveWindowSubclass(nint hWnd, SubclassProcDelegate pfnSubclass, nuint uIdSubclass);

    [DllImport("comctl32.dll")]
    private static extern nint DefSubclassProc(nint hWnd, uint uMsg, nuint wParam, nint lParam);

    private readonly nint _hwnd;
    private readonly SubclassProcDelegate _subclassProc;
    private readonly Dictionary<int, (uint Modifiers, uint VirtualKey, string Raw)> _registered = [];
    private bool _subclassAttached;
    private bool _disposed;

    public event Action? ShowHideRequested;
    public event Action? NewNoteRequested;
    public event Action? SearchRequested;

    public GlobalHotKeyService(nint hwnd)
    {
        _hwnd = hwnd;
        _subclassProc = SubclassProc;
        _subclassAttached = SetWindowSubclass(_hwnd, _subclassProc, SubclassId, 0);
    }

    /// <summary>
    /// 按当前配置注册或重绑全部三个全局热键（强制附加 MOD_NOREPEAT 防长按连发）。
    /// 若某热键解析失败或被系统其他程序占用，自动保留原可用绑定并返回非阻塞告警列表。
    /// </summary>
    public IReadOnlyList<string> ApplySettings(string? showHide, string? newNote, string? search)
    {
        var warnings = new List<string>();
        if (_disposed || !_subclassAttached) return warnings;

        var seenCombos = new Dictionary<(uint Mods, uint Vk), string>();
        TryRebind(HotKeyIdShowHide, Strings.T("hk_show_hide"), showHide, seenCombos, warnings);
        TryRebind(HotKeyIdNewNote, Strings.T("hk_new_note"), newNote, seenCombos, warnings);
        TryRebind(HotKeyIdSearch, Strings.T("hk_search"), search, seenCombos, warnings);
        return warnings;
    }

    private void TryRebind(
        int id,
        string label,
        string? rawHotKey,
        Dictionary<(uint Mods, uint Vk), string> seenCombos,
        List<string> warnings)
    {
        if (string.IsNullOrWhiteSpace(rawHotKey))
        {
            if (_registered.Remove(id))
                Win32Helper.UnregisterHotKey(_hwnd, id);
            return;
        }

        if (!ShortcutGuard.TryParseGlobalHotKey(rawHotKey, out var mods, out var vk, out var parseErr))
        {
            warnings.Add($"{label}（{rawHotKey}）：{parseErr}");
            return;
        }

        // 三槽重复热键预检，避免误报“被其他程序占用”（CQR-21）
        if (seenCombos.TryGetValue((mods, vk), out var conflictOwner))
        {
            warnings.Add(string.Format(Strings.T("hk_conflict_dup"), label, rawHotKey.Trim(), conflictOwner));
            return;
        }
        seenCombos[(mods, vk)] = label;

        // 若与现有绑定一致则跳过重复注册
        if (_registered.TryGetValue(id, out var prev) && prev.Modifiers == mods && prev.VirtualKey == vk)
            return;

        if (_registered.ContainsKey(id))
            Win32Helper.UnregisterHotKey(_hwnd, id);

        if (Win32Helper.RegisterHotKey(_hwnd, id, mods | Win32Helper.MOD_NOREPEAT, vk))
        {
            _registered[id] = (mods, vk, rawHotKey.Trim());
            return;
        }

        // 注册失败：尝试回滚恢复旧热键绑定，避免无热键可用
        if (prev.VirtualKey != 0 && Win32Helper.RegisterHotKey(_hwnd, id, prev.Modifiers | Win32Helper.MOD_NOREPEAT, prev.VirtualKey))
        {
            _registered[id] = prev;
        }
        else
        {
            _registered.Remove(id);
        }

        warnings.Add(string.Format(Strings.T("hk_conflict_os"), label, rawHotKey.Trim()));
    }

    private nint SubclassProc(nint hWnd, uint uMsg, nuint wParam, nint lParam, nuint uIdSubclass, nuint dwRefData)
    {
        try
        {
            if (uMsg == Win32Helper.WM_HOTKEY)
            {
                int id = unchecked((int)wParam.ToUInt64());
                switch (id)
                {
                    case HotKeyIdShowHide:
                        ShowHideRequested?.Invoke();
                        return 0;
                    case HotKeyIdNewNote:
                        NewNoteRequested?.Invoke();
                        return 0;
                    case HotKeyIdSearch:
                        SearchRequested?.Invoke();
                        return 0;
                }
            }
            else if (uMsg == Win32Helper.WM_NCDESTROY)
            {
                CleanupNativeResources();
            }
        }
        catch
        {
            // 严禁托管异常穿透 Comctl32 原生子类化栈帧引发进程崩溃
        }

        return DefSubclassProc(hWnd, uMsg, wParam, lParam);
    }

    private void CleanupNativeResources()
    {
        foreach (var id in _registered.Keys.ToList())
        {
            try { Win32Helper.UnregisterHotKey(_hwnd, id); } catch { }
        }
        _registered.Clear();

        if (_subclassAttached)
        {
            _subclassAttached = false;
            try { RemoveWindowSubclass(_hwnd, _subclassProc, SubclassId); } catch { }
        }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        CleanupNativeResources();
    }
}
