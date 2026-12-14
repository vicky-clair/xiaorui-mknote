using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using MKNote.App.Services;
using MKNote.App.Views;
using MKNote.Core.Interfaces;
using MKNote.Migration;
using MKNote.Security;
using MKNote.Storage;
using Windows.Graphics;

namespace MKNote.App;

/// <summary>
/// MKNote Next 桌面应用入口：负责严格单实例检测、全局异常防崩溃兜底、本地加密库与迁移服务初始化。
/// </summary>
public partial class App : Application
{
    public static IVaultRepository Vault { get; private set; } = null!;
    public static VaultMigrationService Migration { get; private set; } = null!;
    public static MainWindow? MainAppWindow { get; private set; }
    public static bool LaunchedViaAutoStart { get; private set; }

    /// <summary>进程级共享同步互斥锁（协调自动同步、手动同步窗口与自动备份，防止三路并发竞态，CQR-08）。</summary>
    public static SemaphoreSlim SyncLock { get; } = new(1, 1);

    /// <summary>当前是否存在正在进行的手动或自动同步任务。</summary>
    public static bool IsSyncRunning => SyncLock.CurrentCount == 0;

    /// <summary>获取多分辨率应用图标（AppIcon.ico）的运行时绝对路径。</summary>
    public static string? AppIconPath
    {
        get
        {
            var path = Path.Combine(AppContext.BaseDirectory, "Assets", "AppIcon.ico");
            return File.Exists(path) ? path : null;
        }
    }

    private static SingleInstanceGuard? _instanceGuard;

    public App()
    {
        InitializeComponent();

        // Global crash resilience handlers — log errors and keep recovery journal intact
        UnhandledException += (_, e) =>
        {
            LogCrash("WinUI.UnhandledException", e.Exception);
            e.Handled = true;
        };
        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
        {
            if (e.ExceptionObject is Exception ex)
                LogCrash("AppDomain.UnhandledException", ex);
        };
        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            LogCrash("TaskScheduler.UnobservedTaskException", e.Exception);
            e.SetObserved();
        };
    }

    protected override async void OnLaunched(LaunchActivatedEventArgs args)
    {
        LaunchedViaAutoStart = Environment.GetCommandLineArgs()
            .Any(a => a.Equals("--autostart", StringComparison.OrdinalIgnoreCase));

        // Strict Single-Instance enforcement (Win32 Mutex + NamedPipe wakeup even from system tray)
        _instanceGuard = new SingleInstanceGuard();
        if (!_instanceGuard.TryAcquirePrimaryInstance())
        {
            SingleInstanceGuard.SignalExistingInstanceToWake();
            _instanceGuard.Dispose();
            Environment.Exit(0);
            return;
        }

        _instanceGuard.StartListeningForWakeups(() =>
        {
            MainAppWindow?.DispatcherQueue.TryEnqueue(() => MainAppWindow.BringToFront());
        });

        try
        {
            Vault = new SqliteVaultRepository();
            if (VaultKeyManager.RequiresPortablePassphrase(Vault.VaultRootPath))
            {
                var unlocked = await PromptAndUnlockPortableVaultAsync(Vault);
                if (!unlocked)
                {
                    _instanceGuard?.Dispose();
                    Environment.Exit(0);
                    return;
                }
            }
            else
            {
                await Vault.InitializeAsync();
            }

            Migration = new VaultMigrationService(Vault);

            MainAppWindow = new MainWindow();
            MainAppWindow.Closed += (_, _) => _instanceGuard?.Dispose();
            MainAppWindow.Activate();
        }
        catch (Exception ex)
        {
            // 启动阶段加密库/密钥异常绝不可静默吞掉导致无窗口进程霸占单实例 Mutex（CQR-10）
            LogCrash("App.OnLaunched", ex);
            try
            {
                await ShowStartupFailureWindowAsync(ex);
            }
            catch { }
            finally
            {
                _instanceGuard?.Dispose();
                Environment.Exit(1);
            }
        }
    }

    /// <summary>向用户展示启动初始化失败原因与恢复指引，关闭后干净退出并释放单实例互斥锁。</summary>
    private static Task ShowStartupFailureWindowAsync(Exception ex)
    {
        var tcs = new TaskCompletionSource();
        var win = new Window
        {
            Title = "启动失败 — MKNote Next",
            SystemBackdrop = new MicaBackdrop()
        };
        win.AppWindow.Resize(new SizeInt32(500, 290));
        if (AppIconPath is not null) win.AppWindow.SetIcon(AppIconPath);

        var title = new TextBlock
        {
            Text = "⚠️ 本地加密知识库初始化失败",
            FontSize = 18,
            FontWeight = Microsoft.UI.Text.FontWeights.SemiBold
        };
        var msg = new TextBlock
        {
            Text = $"{ex.Message}\n\n为保护您的历史数据，应用已停止加载，绝不会自动重置或删除现有文件。请排查密钥或从备份恢复后重新启动。",
            TextWrapping = TextWrapping.Wrap,
            Opacity = 0.88
        };
        var closeBtn = new Button
        {
            Content = "关闭并退出",
            HorizontalAlignment = HorizontalAlignment.Right
        };
        closeBtn.Click += (_, _) => win.Close();

        var root = new StackPanel { Spacing = 14, Padding = new Thickness(24) };
        root.Children.Add(title);
        root.Children.Add(msg);
        root.Children.Add(closeBtn);
        win.Content = root;
        win.Closed += (_, _) => tcs.TrySetResult();
        win.Activate();
        return tcs.Task;
    }

    /// <summary>
    /// 当便携库已启用 MKP2 强口令保护时，在打开主工作区前弹出原生 WinUI 3 解锁窗口校验口令并初始化加密库。
    /// </summary>
    private static Task<bool> PromptAndUnlockPortableVaultAsync(IVaultRepository vault)
    {
        var tcs = new TaskCompletionSource<bool>();
        var unlockWin = new Window
        {
            Title = "解锁便携加密库 (MKP2) — MKNote Next",
            SystemBackdrop = new MicaBackdrop()
        };
        unlockWin.AppWindow.Resize(new SizeInt32(440, 290));
        if (AppIconPath is not null) unlockWin.AppWindow.SetIcon(AppIconPath);

        var titleTxt = new TextBlock { Text = "🔐 解锁便携加密知识库", FontSize = 18, FontWeight = Microsoft.UI.Text.FontWeights.SemiBold };
        var descTxt = new TextBlock
        {
            Text = "当前便携库已启用 MKP2 强口令保护（PBKDF2-SHA512 + AES-256-GCM），请输入主口令解锁。",
            FontSize = 12.5,
            Opacity = 0.72,
            TextWrapping = TextWrapping.Wrap
        };
        var pwdBox = new PasswordBox { PlaceholderText = "请输入便携库主口令..." };
        var errTxt = new TextBlock { Foreground = new SolidColorBrush(Microsoft.UI.Colors.IndianRed), FontSize = 12, TextWrapping = TextWrapping.Wrap };
        var unlockBtn = new Button { Content = "解锁并打开", Style = (Style)Application.Current.Resources["AccentButtonStyle"], HorizontalAlignment = HorizontalAlignment.Right };

        async Task TryUnlockAsync()
        {
            if (string.IsNullOrEmpty(pwdBox.Password))
            {
                errTxt.Text = "请输入便携库主口令。";
                return;
            }
            unlockBtn.IsEnabled = false;
            errTxt.Text = "正在派生密钥并解锁...";
            try
            {
                var pass = pwdBox.Password;
                await Task.Run(() => vault.InitializeAsync(pass));
                tcs.TrySetResult(true);
                unlockWin.Close();
            }
            catch (Exception ex)
            {
                errTxt.Text = ex.Message;
                unlockBtn.IsEnabled = true;
                pwdBox.Focus(FocusState.Programmatic);
            }
        }

        unlockBtn.Click += async (_, _) => await TryUnlockAsync();
        pwdBox.KeyDown += async (_, e) =>
        {
            if (e.Key == Windows.System.VirtualKey.Enter)
                await TryUnlockAsync();
        };
        unlockWin.Closed += (_, _) => tcs.TrySetResult(false);

        var panel = new StackPanel { Spacing = 12, Padding = new Thickness(24, 20, 24, 20) };
        panel.Children.Add(titleTxt);
        panel.Children.Add(descTxt);
        panel.Children.Add(pwdBox);
        panel.Children.Add(errTxt);
        panel.Children.Add(unlockBtn);
        unlockWin.Content = panel;
        unlockWin.Activate();
        return tcs.Task;
    }

    /// <summary>
    /// 解析本地脱敏日志目录：便携模式收口至 &lt;AppDir&gt;\Data\Logs（严禁污染宿主机 %LOCALAPPDATA%），
    /// 标准安装模式存于 %LOCALAPPDATA%\MKNoteNext\Logs（TASK-M1-05 / ADR-007）。
    /// </summary>
    public static string ResolveLogDirectory()
    {
        try
        {
            if (Vault is not null && Vault.IsPortableMode)
                return Path.Combine(Vault.VaultRootPath, "Logs");

            var baseDir = AppContext.BaseDirectory;
            var portableFlag = Path.Combine(baseDir, "portable.flag");
            var portableData = Path.Combine(baseDir, "Data");
            if (File.Exists(portableFlag) || Directory.Exists(portableData))
                return Path.Combine(portableData, "Logs");
        }
        catch { }

        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MKNoteNext", "Logs");
    }

    private static void LogCrash(string source, Exception ex)
    {
        try
        {
            var dir = ResolveLogDirectory();
            Directory.CreateDirectory(dir);
            var logPath = Path.Combine(dir, $"crash_{DateTime.Now:yyyyMMdd}.log");
            File.AppendAllText(logPath, $"[{DateTime.Now:O}] {source}: {ex}\r\n\r\n");
        }
        catch { }
    }
}
