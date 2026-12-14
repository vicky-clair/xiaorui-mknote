using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using MKNote.Core.Localization;
using MKNote.Core.Models;
using Windows.Graphics;

namespace MKNote.App.Views;

public sealed class MarkdownShortcutRow
{
    public MarkdownShortcutItem Model { get; }
    public MarkdownShortcutRow(MarkdownShortcutItem model) => Model = model;

    public string Category => Model.Category;
    public string Title => Model.Title;
    public string Syntax => Model.Syntax;
    public string Description => Model.Description;
    public string DefaultShortcut => Model.DefaultShortcut;
    public bool Editable => Model.Editable;
    public string Placeholder => Model.Editable ? Strings.T("vim_ph_editable") : Strings.T("vim_ph_locked");

    public string CustomShortcut
    {
        get => Model.CustomShortcut;
        set => Model.CustomShortcut = value;
    }
}

/// <summary>
/// Markdown 语法速查与快捷键自定义弹窗：支持按分类搜索、自定义快捷键校验（阻止覆盖受保护全局热键）与一键恢复默认。
/// </summary>
public sealed partial class MarkdownGuideWindow : Window
{
    private readonly Func<List<MarkdownShortcutItem>, Task> _onSave;
    private List<MarkdownShortcutRow> _allRows = [];

    public MarkdownGuideWindow(AppSettings settings, ElementTheme theme, Func<List<MarkdownShortcutItem>, Task> onSave)
    {
        InitializeComponent();
        _onSave = onSave;
        AppWindow.Resize(new SizeInt32(900, 660));
        if (App.AppIconPath is not null) AppWindow.SetIcon(App.AppIconPath);
        SystemBackdrop = new MicaBackdrop();
        RootGrid.RequestedTheme = theme;

        var lang = settings.Language;
        Title = Strings.T("md_win_title", lang);
        HeaderTitle.Text = Strings.T("md_header", lang);
        HeaderDesc.Text = Strings.T("md_desc", lang);
        FilterBox.PlaceholderText = Strings.T("md_filter_ph", lang);
        ColFeatText.Text = Strings.T("md_col_feat", lang);
        ColSyntaxText.Text = Strings.T("md_col_syntax", lang);
        ColDescText.Text = Strings.T("md_col_desc", lang);
        ColDefText.Text = Strings.T("md_col_def", lang);
        ColCustomText.Text = Strings.T("md_col_custom", lang);
        ResetDefaultsBtn.Content = Strings.T("md_reset_btn", lang);
        CancelBtn.Content = Strings.T("dlg_cancel", lang);
        SaveBtn.Content = Strings.T("md_save_btn", lang);

        LoadRows(MarkdownShortcutCatalog.MergeWithSaved(settings.CustomMarkdownShortcuts));
    }

    private void LoadRows(List<MarkdownShortcutItem> items)
    {
        _allRows = items.Select(m => new MarkdownShortcutRow(new MarkdownShortcutItem
        {
            Id = m.Id,
            Category = m.Category,
            Title = m.Title,
            Syntax = m.Syntax,
            Description = m.Description,
            DefaultShortcut = m.DefaultShortcut,
            CustomShortcut = m.CustomShortcut,
            CommandAction = m.CommandAction,
            Editable = m.Editable
        })).ToList();
        ApplyFilter();
    }

    private void ApplyFilter()
    {
        if (ShortcutsList is null) return;
        var q = FilterBox?.Text?.Trim() ?? string.Empty;
        var selectedCat = (CategoryFilterBox?.SelectedItem as ComboBoxItem)?.Content as string ?? "全部分类";

        var filtered = _allRows.Where(r =>
        {
            if (selectedCat != "全部分类" && !string.Equals(r.Category, selectedCat, StringComparison.OrdinalIgnoreCase))
                return false;
            if (string.IsNullOrEmpty(q)) return true;
            return r.Title.Contains(q, StringComparison.OrdinalIgnoreCase)
                || r.Syntax.Contains(q, StringComparison.OrdinalIgnoreCase)
                || r.Description.Contains(q, StringComparison.OrdinalIgnoreCase)
                || r.DefaultShortcut.Contains(q, StringComparison.OrdinalIgnoreCase)
                || r.CustomShortcut.Contains(q, StringComparison.OrdinalIgnoreCase);
        }).ToList();

        ShortcutsList.ItemsSource = filtered;
    }

    private void FilterBox_TextChanged(object sender, TextChangedEventArgs e) => ApplyFilter();
    private void CategoryFilterBox_SelectionChanged(object sender, SelectionChangedEventArgs e) => ApplyFilter();

    private void ResetDefaults_Click(object sender, RoutedEventArgs e)
    {
        ValidationMsg.Text = "";
        LoadRows(MarkdownShortcutCatalog.GetDefaults());
    }

    private void Cancel_Click(object sender, RoutedEventArgs e) => Close();

    private async void Save_Click(object sender, RoutedEventArgs e)
    {
        ValidationMsg.Text = "";
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var r in _allRows.Where(x => x.Editable))
        {
            var err = ShortcutGuard.ValidateCustomShortcut(r.CustomShortcut, "markdown");
            if (err is not null)
            {
                ValidationMsg.Text = $"{r.Title}：{err}";
                return;
            }
            var norm = ShortcutGuard.Normalize(r.Model.EffectiveShortcut);
            if (!string.IsNullOrEmpty(norm) && !seen.Add(norm))
            {
                ValidationMsg.Text = string.Format(Strings.T("md_conflict_fmt"), r.Model.EffectiveShortcut);
                return;
            }
        }

        var toSave = _allRows
            .Select(r => r.Model)
            .Where(m => m.Editable && !string.IsNullOrWhiteSpace(m.CustomShortcut))
            .ToList();

        await _onSave(toSave);
        Close();
    }
}
