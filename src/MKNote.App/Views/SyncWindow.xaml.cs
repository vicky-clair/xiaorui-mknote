using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using MKNote.Core.Models;
using MKNote.Sync;
using Windows.Graphics;
using Windows.Storage.Pickers;
using WinRT.Interop;

namespace MKNote.App.Views;

/// <summary>
/// 端到端加密云端 / 群晖 NAS 同步配置窗口：支持群晖 WebDAV、群晖 SMB、通用 WebDAV 与本地同步盘配置、连接测试、后台并发增量同步、实时百分比进度与随时取消。
/// </summary>
public sealed partial class SyncWindow : Window
{
    private readonly AppSettings _settings;
    private readonly Func<SyncSettings, Task> _onSettingsSaved;
    private readonly Func<Task> _onSyncCompleted;
    private CancellationTokenSource? _activeCts;
    private bool _isClosed;
    // 若用户在窗口修改了 EndpointUrl 后仅点击“测试连接”尚未保存，则将新地址的 TOFU 指纹暂存于本窗口实例，绝不覆写旧端点配置（CQR-17）
    private string? _stagedEndpointUrl;
    private string? _stagedPinnedCertSha256;

    public SyncWindow(
        AppSettings settings,
        ElementTheme theme,
        Func<SyncSettings, Task> onSettingsSaved,
        Func<Task> onSyncCompleted)
    {
        InitializeComponent();
        _settings = settings;
        _onSettingsSaved = onSettingsSaved;
        _onSyncCompleted = onSyncCompleted;

        AppWindow.Resize(new SizeInt32(960, 700));
        if (App.AppIconPath is not null) AppWindow.SetIcon(App.AppIconPath);
        SystemBackdrop = new MicaBackdrop();
        RootGrid.RequestedTheme = theme;

        Closed += (_, _) =>
        {
            _isClosed = true;
            // 关闭窗口时立即取消进行中的同步/测试请求，避免后台残留传输
            _activeCts?.Cancel();
            _activeCts?.Dispose();
            _activeCts = null;
        };

        LoadFromSettings(settings.Sync ?? new SyncSettings());
    }

    private void LoadFromSettings(SyncSettings sync)
    {
        var provider = string.IsNullOrWhiteSpace(sync.Provider) || sync.Provider == "None" ? "SynologyWebDav" : sync.Provider;
        for (int i = 0; i < ProviderCombo.Items.Count; i++)
        {
            if (ProviderCombo.Items[i] is ComboBoxItem item && (item.Tag as string) == provider)
            {
                ProviderCombo.SelectedIndex = i;
                break;
            }
        }
        if (ProviderCombo.SelectedIndex < 0) ProviderCombo.SelectedIndex = 0;

        EndpointBox.Text = sync.EndpointUrl ?? "";
        RemotePathBox.Text = string.IsNullOrWhiteSpace(sync.RemotePath) ? "/MKNoteSync" : sync.RemotePath;
        UsernameBox.Text = sync.Username ?? "";
        PasswordBox.Password = App.Vault.UnprotectSecret(sync.ProtectedPasswordBase64);
        SelfSignedCertCheck.IsChecked = sync.AllowSelfSignedLanCert;
        E2eeToggle.IsOn = sync.EnableE2EE;
        E2eePassBox.Password = App.Vault.UnprotectSecret(sync.ProtectedE2eePassphraseBase64);

        var mode = EncryptedSyncService.NormalizeSyncMode(sync.SyncMode);
        for (int i = 0; i < SyncModeCombo.Items.Count; i++)
        {
            if (SyncModeCombo.Items[i] is ComboBoxItem item && (item.Tag as string) == mode)
            {
                SyncModeCombo.SelectedIndex = i;
                break;
            }
        }
        if (SyncModeCombo.SelectedIndex < 0) SyncModeCombo.SelectedIndex = 0;
        UpdateSyncModeHint();

        AutoSyncCombo.SelectedIndex = sync.AutoSyncMinutes switch
        {
            5 => 1,
            15 => 2,
            30 => 3,
            60 => 4,
            _ => 0
        };

        if (sync.LastSyncTimeUtc.HasValue)
        {
            SyncStatusText.Text = $"上次同步：{sync.LastSyncTimeUtc.Value.LocalDateTime:yyyy-MM-dd HH:mm:ss} · {sync.LastSyncSummary}";
        }

        UpdateProviderUi();
    }

    private string SelectedProvider =>
        (ProviderCombo.SelectedItem as ComboBoxItem)?.Tag as string ?? "SynologyWebDav";

    private string SelectedSyncMode =>
        (SyncModeCombo?.SelectedItem as ComboBoxItem)?.Tag as string ?? EncryptedSyncService.ModeBidirectional;

    private void ProviderCombo_SelectionChanged(object sender, SelectionChangedEventArgs e) => UpdateProviderUi();

    private void SyncModeCombo_SelectionChanged(object sender, SelectionChangedEventArgs e) => UpdateSyncModeHint();

    private void UpdateSyncModeHint()
    {
        if (SyncModeHintText is null) return;
        SyncModeHintText.Text = SelectedSyncMode switch
        {
            EncryptedSyncService.ModeMergeKeepBoth =>
                "保守合并模式：两端新增与修改双向合并，冲突自动保留副本；彻底删除不会清理远端文件，最大限度防止误删。",
            EncryptedSyncService.ModeLocalMaster =>
                "单向镜像备份：严格以本机数据为准上传到远端，并自动清理远端多余或此前已删除的残留文件，绝不从远端拉回覆盖本机。",
            EncryptedSyncService.ModeRemoteMaster =>
                "云端恢复模式：从远端完整拉取笔记与图片覆盖本机，并同步应用远端删除记录；绝不向远端上传或删除远端文件。",
            _ =>
                "多设备默认模式：双向增量同步，双端同时改动自动保留冲突副本；本机彻底删除/清空回收站会通过加密墓碑同步清理远端，不会再次复活。"
        };
    }

    private void UpdateProviderUi()
    {
        if (RemotePathBox is null || GuideText is null || EndpointBox is null) return;
        var p = SelectedProvider;
        bool isWebDav = p is "SynologyWebDav" or "GenericWebDav";

        RemotePathBox.Visibility = isWebDav ? Visibility.Visible : Visibility.Collapsed;
        WebDavAuthPanel.Visibility = isWebDav ? Visibility.Visible : Visibility.Collapsed;
        SelfSignedCertCheck.Visibility = isWebDav ? Visibility.Visible : Visibility.Collapsed;
        BrowseFolderBtn.Visibility = isWebDav ? Visibility.Collapsed : Visibility.Visible;

        EndpointBox.PlaceholderText = p switch
        {
            "SynologyWebDav" => "例如：https://192.168.1.100:5006",
            "SynologySmb" => @"例如：\\192.168.1.100\homes\MKNoteSync 或 Z:\MKNoteSync",
            "GenericWebDav" => "例如：https://your-webdav-server.example/dav",
            _ => @"例如：D:\MKNoteSync"
        };

        GuideText.Text = SyncGuideProvider.GetGuide(p, _settings.Language);
    }

    private SyncSettings CollectSettings()
    {
        var autoMin = (AutoSyncCombo.SelectedItem as ComboBoxItem)?.Tag is string s && int.TryParse(s, out var m) ? m : 0;
        var endpoint = EndpointBox.Text.Trim();
        var allowSelfSigned = SelfSignedCertCheck.IsChecked == true;
        // 仅当服务器地址未变且仍启用局域网自签证书时保留已固定的 TOFU SHA-256 证书指纹（TASK-M1-06 / CQR-17）
        string pinnedCert = string.Empty;
        if (allowSelfSigned)
        {
            if (!string.IsNullOrEmpty(_stagedPinnedCertSha256) &&
                string.Equals(endpoint, _stagedEndpointUrl, StringComparison.OrdinalIgnoreCase))
            {
                pinnedCert = _stagedPinnedCertSha256;
            }
            else if (string.Equals(endpoint, _settings.Sync.EndpointUrl, StringComparison.OrdinalIgnoreCase))
            {
                pinnedCert = _settings.Sync.WebDavPinnedCertSha256;
            }
        }
        return new SyncSettings
        {
            Provider = SelectedProvider,
            EndpointUrl = endpoint,
            RemotePath = RemotePathBox.Text.Trim(),
            Username = UsernameBox.Text.Trim(),
            ProtectedPasswordBase64 = App.Vault.ProtectSecret(PasswordBox.Password),
            AllowSelfSignedLanCert = allowSelfSigned,
            WebDavPinnedCertSha256 = pinnedCert,
            EnableE2EE = E2eeToggle.IsOn,
            ProtectedE2eePassphraseBase64 = App.Vault.ProtectSecret(E2eePassBox.Password),
            SyncMode = SelectedSyncMode,
            AutoSyncMinutes = autoMin,
            LastSyncTimeUtc = _settings.Sync.LastSyncTimeUtc,
            LastSyncSummary = _settings.Sync.LastSyncSummary
        };
    }

    private async void BrowseFolder_Click(object sender, RoutedEventArgs e)
    {
        var picker = new FolderPicker();
        InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
        picker.FileTypeFilter.Add("*");
        var folder = await picker.PickSingleFolderAsync();
        if (folder is not null)
            EndpointBox.Text = folder.Path;
    }

    private void CancelSync_Click(object sender, RoutedEventArgs e)
    {
        if (_activeCts is null || _activeCts.IsCancellationRequested) return;
        CancelSyncBtn.IsEnabled = false;
        SyncStatusText.Text = "正在取消当前操作...";
        _activeCts.Cancel();
    }

    private async void TestConnection_Click(object sender, RoutedEventArgs e)
    {
        var cfg = CollectSettings();
        var plainPwd = PasswordBox.Password;
        _activeCts?.Dispose();
        _activeCts = new CancellationTokenSource();
        var ct = _activeCts.Token;

        SetBusy(true, "正在测试连接与读写权限...");
        try
        {
            await Task.Run(async () =>
            {
                using var transport = EncryptedSyncService.CreateTransport(cfg, plainPwd);
                await transport.TestConnectionAsync(ct).ConfigureAwait(false);
            }, ct);
            if (_isClosed) return;
            if (!string.IsNullOrEmpty(cfg.WebDavPinnedCertSha256))
            {
                bool sameSavedEndpoint = string.Equals(cfg.EndpointUrl, _settings.Sync.EndpointUrl, StringComparison.OrdinalIgnoreCase);
                if (sameSavedEndpoint &&
                    !string.Equals(cfg.WebDavPinnedCertSha256, _settings.Sync.WebDavPinnedCertSha256, StringComparison.OrdinalIgnoreCase))
                {
                    _settings.Sync.WebDavPinnedCertSha256 = cfg.WebDavPinnedCertSha256;
                    await App.Vault.SaveSettingsAsync(_settings);
                    if (_isClosed) return;
                    SyncStatusText.Text = $"✅ 连接成功！已首次固定局域网证书指纹（SHA-256: {cfg.WebDavPinnedCertSha256[..12]}…）。";
                }
                else if (!sameSavedEndpoint)
                {
                    _stagedEndpointUrl = cfg.EndpointUrl;
                    _stagedPinnedCertSha256 = cfg.WebDavPinnedCertSha256;
                    SyncStatusText.Text = $"✅ 连接成功！已暂存新地址证书指纹（SHA-256: {cfg.WebDavPinnedCertSha256[..12]}…），点击保存后生效。";
                }
                else
                {
                    SyncStatusText.Text = "✅ 连接成功！已验证远端目录可正常读取与写入。";
                }
            }
            else
            {
                SyncStatusText.Text = "✅ 连接成功！已验证远端目录可正常读取与写入。";
            }
        }
        catch (OperationCanceledException)
        {
            if (!_isClosed) SyncStatusText.Text = "⚠️ 已取消连接测试。";
        }
        catch (Exception ex)
        {
            if (!_isClosed) SyncStatusText.Text = $"❌ 连接失败：{FormatExceptionMessage(ex)}";
        }
        finally
        {
            if (!_isClosed) SetBusy(false);
        }
    }

    private async void SyncNow_Click(object sender, RoutedEventArgs e)
    {
        var cfg = CollectSettings();
        if (cfg.SyncMode is EncryptedSyncService.ModeLocalMaster or EncryptedSyncService.ModeRemoteMaster)
        {
            var confirmText = cfg.SyncMode == EncryptedSyncService.ModeLocalMaster
                ? "当前策略为「以本地为主（单向镜像备份）」：\n本机内容将覆盖远端，且远端存在但本机已不存在的残留文件将被清理。是否继续？"
                : "当前策略为「以远端为主（从云端恢复）」：\n远端笔记将覆盖本机同名笔记并同步应用远端删除记录（不修改远端数据）。是否继续？";
            var confirmDlg = new ContentDialog
            {
                Title = "确认单向同步策略",
                Content = confirmText,
                PrimaryButtonText = "确认执行",
                CloseButtonText = "取消",
                XamlRoot = RootGrid.XamlRoot
            };
            if (await confirmDlg.ShowAsync() != ContentDialogResult.Primary)
                return;
        }

        if (!await App.SyncLock.WaitAsync(0))
        {
            SyncStatusText.Text = "⏳ 后台已有同步任务正在执行，请稍候再试。";
            return;
        }

        var plainPwd = PasswordBox.Password;
        var e2eePass = E2eePassBox.Password;
        _activeCts?.Dispose();
        _activeCts = new CancellationTokenSource();
        var ct = _activeCts.Token;

        SetBusy(true, "正在初始化端到端加密同步...");
        try
        {
            var svc = new EncryptedSyncService();
            var progress = new Progress<SyncProgressInfo>(info =>
            {
                DispatcherQueue.TryEnqueue(() =>
                {
                    if (_isClosed || _activeCts is null) return;
                    SyncStatusText.Text = info.Message;
                    SyncProgress.IsIndeterminate = info.IsIndeterminate;
                    if (!info.IsIndeterminate && info.Total > 0)
                    {
                        SyncProgress.Value = info.Percent;
                        SyncPercentText.Text = $"{info.Percent:0}%";
                        SyncPercentText.Visibility = Visibility.Visible;
                    }
                    else
                    {
                        SyncPercentText.Visibility = Visibility.Collapsed;
                    }
                });
            });

            // 全部加解密与网络传输均在后台线程池执行，绝不阻塞 WinUI 界面线程
            var report = await Task.Run(
                () => svc.SynchronizeWithProgressAsync(App.Vault, cfg, plainPwd, e2eePass, progress, ct),
                ct);

            cfg.LastSyncTimeUtc = report.CompletedAtUtc;
            bool noChanges = report.UploadedNotes == 0 && report.DownloadedNotes == 0 &&
                             report.UploadedBlobs == 0 && report.DownloadedBlobs == 0 &&
                             report.SyncedCategories == 0 && report.ConflictCopiesCreated == 0 &&
                             report.DeletedRemoteNotes == 0 && report.DeletedLocalNotes == 0;

            cfg.LastSyncSummary = noChanges
                ? $"已是最新（跳过未变更 {report.SkippedUnchangedNotes} 篇）" + (report.UsedE2EE ? " (E2EE)" : "")
                : $"上传 {report.UploadedNotes} 篇 / 下载 {report.DownloadedNotes} 篇 / 媒体 +{report.UploadedBlobs}/↓{report.DownloadedBlobs}"
                    + (report.DeletedRemoteNotes > 0 ? $" / 清理远端 {report.DeletedRemoteNotes} 篇" : "")
                    + (report.DeletedLocalNotes > 0 ? $" / 同步删除本地 {report.DeletedLocalNotes} 篇" : "")
                    + (report.SkippedUnchangedNotes > 0 ? $" / 跳过 {report.SkippedUnchangedNotes} 篇" : "")
                    + (report.ConflictCopiesCreated > 0 ? $" / 冲突副本 {report.ConflictCopiesCreated} 篇" : "")
                    + (report.UsedE2EE ? " (E2EE)" : "");

            await _onSettingsSaved(cfg);
            await _onSyncCompleted();

            if (!_isClosed)
                SyncStatusText.Text = $"✅ 同步完成（{report.CompletedAtUtc.LocalDateTime:HH:mm:ss}，耗时 {report.ElapsedSeconds:0.0}s）：{cfg.LastSyncSummary}";
        }
        catch (OperationCanceledException)
        {
            if (!_isClosed)
                SyncStatusText.Text = "⚠️ 已取消同步（已上传的文件不会丢失，下次同步将自动增量续传）。";
        }
        catch (Exception ex)
        {
            if (!_isClosed)
                SyncStatusText.Text = $"❌ 同步失败：{FormatExceptionMessage(ex)}";
        }
        finally
        {
            App.SyncLock.Release();
            if (!_isClosed) SetBusy(false);
        }
    }

    private async void SaveAndClose_Click(object sender, RoutedEventArgs e)
    {
        var cfg = CollectSettings();
        await _onSettingsSaved(cfg);
        Close();
    }

    private void SetBusy(bool busy, string? status = null)
    {
        TestConnBtn.IsEnabled = !busy;
        SyncNowBtn.IsEnabled = !busy;
        SaveCloseBtn.IsEnabled = !busy;
        CancelSyncBtn.Visibility = busy ? Visibility.Visible : Visibility.Collapsed;
        CancelSyncBtn.IsEnabled = busy;
        SyncProgress.Visibility = busy ? Visibility.Visible : Visibility.Collapsed;
        if (busy)
        {
            SyncProgress.IsIndeterminate = true;
            SyncProgress.Value = 0;
        }
        else
        {
            SyncPercentText.Visibility = Visibility.Collapsed;
            _activeCts?.Dispose();
            _activeCts = null;
        }
        if (status is not null) SyncStatusText.Text = status;
    }

    private static string FormatExceptionMessage(Exception ex)
    {
        if (ex is AggregateException agg && agg.InnerExceptions.Count > 0)
            ex = agg.InnerExceptions[0];
        if (ex.InnerException is not null && !ex.Message.Contains(ex.InnerException.Message, StringComparison.Ordinal))
            return $"{ex.Message}（{ex.InnerException.Message}）";
        return ex.Message;
    }
}
