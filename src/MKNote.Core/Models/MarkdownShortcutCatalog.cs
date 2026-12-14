namespace MKNote.Core.Models;

/// <summary>
/// Strictly protects fixed OS & application-level shortcuts from being overwritten or shadowed
/// by user-customized Vim or Markdown shortcuts.
/// </summary>
public static class ShortcutGuard
{
    private static readonly HashSet<string> ReservedCanonicalShortcuts = new(StringComparer.OrdinalIgnoreCase)
    {
        "CTRL+C",
        "CTRL+V",
        "CTRL+X",
        "CTRL+Z",
        "CTRL+Y",
        "CTRL+A",
        "CTRL+S",
        "CTRL+F",
        "CTRL+K",
        "CTRL+E",
        "CTRL+J",
        "CTRL+P",
        "CTRL+R",
        "CTRL+SHIFT+A",
        "CTRL+SHIFT+V",
        "CTRL+ALT+M",
        "CTRL+ALT+N",
        "CTRL+ALT+F",
        "ALT+F4",
        "ESC",
        "ESCAPE",
        "<ESC>",
        "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"
    };

    public static string Normalize(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var s = raw.Trim();

        // Normalize Vim notation like <C-s> / <C-S-a> / <A-f4>
        if (s.StartsWith('<') && s.EndsWith('>') && s.Length > 2)
        {
            var inner = s[1..^1].Trim();
            if (inner.Equals("Esc", StringComparison.OrdinalIgnoreCase) || inner.Equals("Escape", StringComparison.OrdinalIgnoreCase))
                return "ESC";
            if (inner.StartsWith("C-S-", StringComparison.OrdinalIgnoreCase))
                return "CTRL+SHIFT+" + inner[4..].ToUpperInvariant();
            if (inner.StartsWith("C-A-", StringComparison.OrdinalIgnoreCase))
                return "CTRL+ALT+" + inner[4..].ToUpperInvariant();
            if (inner.StartsWith("C-", StringComparison.OrdinalIgnoreCase))
                return "CTRL+" + inner[2..].ToUpperInvariant();
            if (inner.StartsWith("A-", StringComparison.OrdinalIgnoreCase) || inner.StartsWith("M-", StringComparison.OrdinalIgnoreCase))
                return "ALT+" + inner[2..].ToUpperInvariant();
        }

        var parts = s.Split('+', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(p => p.ToUpperInvariant() switch
            {
                "CONTROL" or "CMD" or "MOD" => "CTRL",
                "ESCAPE" => "ESC",
                var other => other
            })
            .ToList();

        if (parts.Count == 1) return parts[0];

        var hasCtrl = parts.Contains("CTRL");
        var hasAlt = parts.Contains("ALT");
        var hasShift = parts.Contains("SHIFT");
        var main = parts.LastOrDefault(p => p is not ("CTRL" or "ALT" or "SHIFT")) ?? "";

        var ordered = new List<string>(4);
        if (hasCtrl) ordered.Add("CTRL");
        if (hasAlt) ordered.Add("ALT");
        if (hasShift) ordered.Add("SHIFT");
        if (!string.IsNullOrEmpty(main)) ordered.Add(main);
        return string.Join("+", ordered);
    }

    public static bool IsReservedAppShortcut(string? candidate)
    {
        var norm = Normalize(candidate);
        if (string.IsNullOrEmpty(norm)) return false;
        return ReservedCanonicalShortcuts.Contains(norm);
    }

    public static string? ValidateCustomShortcut(string? candidate, string mode = "shortcut")
    {
        if (string.IsNullOrWhiteSpace(candidate)) return null; // empty resets to default
        if (IsReservedAppShortcut(candidate))
            return $"「{candidate.Trim()}」是应用或系统保留的固定快捷键，禁止修改或占用。";

        if (mode == "markdown")
        {
            var norm = Normalize(candidate);
            if (!norm.Contains("CTRL+") && !norm.Contains("ALT+"))
                return "Markdown 快捷键必须包含 Ctrl 或 Alt 修饰键（例如 Ctrl+B、Ctrl+Alt+1）。";
        }
        return null;
    }

    /// <summary>
    /// 解析并校验系统级全局热键字符串（如 "Ctrl+Alt+M"），输出 Win32 RegisterHotKey 所需的 (modifiers, virtualKey)。
    /// 不复用 IsReservedAppShortcut（该表包含默认全局热键），仅拦截缺失修饰键或危险系统组合（如 Alt+F4 / Ctrl+Alt+Delete）。
    /// </summary>
    public static bool TryParseGlobalHotKey(string? raw, out uint modifiers, out uint virtualKey, out string? error)
    {
        modifiers = 0;
        virtualKey = 0;
        error = null;

        if (string.IsNullOrWhiteSpace(raw))
        {
            error = "全局热键不能为空。";
            return false;
        }

        var parts = raw.Split('+', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        string? mainKey = null;
        foreach (var part in parts)
        {
            switch (part.ToUpperInvariant())
            {
                case "CTRL":
                case "CONTROL":
                    modifiers |= 0x0002; // MOD_CONTROL
                    break;
                case "ALT":
                    modifiers |= 0x0001; // MOD_ALT
                    break;
                case "SHIFT":
                    modifiers |= 0x0004; // MOD_SHIFT
                    break;
                case "WIN":
                case "META":
                case "SUPER":
                    modifiers |= 0x0008; // MOD_WIN
                    break;
                default:
                    if (mainKey is not null)
                    {
                        error = $"全局热键只能包含一个主键：{raw.Trim()}";
                        return false;
                    }
                    mainKey = part.ToUpperInvariant();
                    break;
            }
        }

        if (modifiers == 0)
        {
            error = $"全局热键「{raw.Trim()}」必须至少包含一个修饰键（Ctrl / Alt / Shift / Win）。";
            return false;
        }
        if (string.IsNullOrEmpty(mainKey))
        {
            error = $"全局热键「{raw.Trim()}」缺少主键。";
            return false;
        }

        if (!TryMapVirtualKey(mainKey, out virtualKey))
        {
            error = $"不支持的全局热键主键：「{mainKey}」。";
            return false;
        }

        // 禁止仅 Shift 搭配字母/数字/空格（会劫持全系统大写字母与正常文本输入，CQR-21）
        bool isBareShift = modifiers == 0x0004;
        bool isTypingKey = (virtualKey is >= 'A' and <= 'Z') || (virtualKey is >= '0' and <= '9') || virtualKey == 0x20;
        if (isBareShift && isTypingKey)
        {
            error = $"禁止将裸 Shift 组合「{raw.Trim()}」注册为全局热键，请至少搭配 Ctrl / Alt / Win 修饰键。";
            return false;
        }

        // 拦截极高危系统组合键（Alt+F4 / Ctrl+Alt+Delete / Alt+Tab / Alt+Shift+Tab / Ctrl+Shift+Esc / Win+L）
        if (modifiers == 0x0001 && virtualKey == 0x73) // Alt+F4
        {
            error = "禁止将 Alt+F4 注册为全局热键。";
            return false;
        }
        if (modifiers == (0x0002 | 0x0001) && virtualKey == 0x2E) // Ctrl+Alt+Delete
        {
            error = "禁止将 Ctrl+Alt+Delete 注册为全局热键。";
            return false;
        }
        if ((modifiers == 0x0001 || modifiers == (0x0001 | 0x0004)) && virtualKey == 0x09) // Alt+Tab / Alt+Shift+Tab
        {
            error = "禁止将 Alt+Tab 系统切换键注册为全局热键。";
            return false;
        }
        if (modifiers == (0x0002 | 0x0004) && virtualKey == 0x1B) // Ctrl+Shift+Esc
        {
            error = "禁止将 Ctrl+Shift+Esc 任务管理器快捷键注册为全局热键。";
            return false;
        }
        if (modifiers == 0x0008 && virtualKey == 'L') // Win+L
        {
            error = "禁止将 Win+L 系统锁屏键注册为全局热键。";
            return false;
        }

        return true;
    }

    private static bool TryMapVirtualKey(string key, out uint vk)
    {
        vk = 0;
        if (key.Length == 1)
        {
            char c = key[0];
            if (c is >= 'A' and <= 'Z' or >= '0' and <= '9')
            {
                vk = c;
                return true;
            }
        }
        if (key.StartsWith('F') && int.TryParse(key[1..], out int fn) && fn is >= 1 and <= 12)
        {
            vk = (uint)(0x6F + fn); // VK_F1 (0x70) .. VK_F12 (0x7B)
            return true;
        }
        vk = key switch
        {
            "SPACE" => 0x20,
            "TAB" => 0x09,
            "INSERT" or "INS" => 0x2D,
            "DELETE" or "DEL" => 0x2E,
            "HOME" => 0x24,
            "END" => 0x23,
            "PAGEUP" or "PGUP" => 0x21,
            "PAGEDOWN" or "PGDN" => 0x22,
            _ => 0u
        };
        return vk != 0;
    }
}

public sealed class MarkdownShortcutItem
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Category { get; set; } = "基础排版";
    public string Title { get; set; } = string.Empty;
    public string Syntax { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string DefaultShortcut { get; set; } = string.Empty;
    public string CustomShortcut { get; set; } = string.Empty;
    /// <summary>在 markdownEditor.ts 中分发的编辑器命令标识（例如 "bold"、"h1"、"codeblock"）。</summary>
    public string CommandAction { get; set; } = string.Empty;
    public bool Editable { get; set; } = true;

    public string EffectiveShortcut => string.IsNullOrWhiteSpace(CustomShortcut) ? DefaultShortcut : CustomShortcut.Trim();
}

public static class MarkdownShortcutCatalog
{
    public static List<MarkdownShortcutItem> GetDefaults() =>
    [
        // 标题与结构（基本语法）
        new() { Id = "md_h1", Category = "标题与结构", Title = "一级标题 (H1)", Syntax = "# 标题文本", Description = "将当前行设为一级大标题（支持 H1-H6）", DefaultShortcut = "Ctrl+1", CommandAction = "h1", Editable = true },
        new() { Id = "md_h2", Category = "标题与结构", Title = "二级标题 (H2)", Syntax = "## 标题文本", Description = "将当前行设为二级标题", DefaultShortcut = "Ctrl+2", CommandAction = "h2", Editable = true },
        new() { Id = "md_h3", Category = "标题与结构", Title = "三级标题 (H3)", Syntax = "### 标题文本", Description = "将当前行设为三级标题", DefaultShortcut = "Ctrl+3", CommandAction = "h3", Editable = true },
        new() { Id = "md_quote", Category = "标题与结构", Title = "引用块 (Blockquote)", Syntax = "> 引用内容", Description = "将当前行切换为引用格式", DefaultShortcut = "Ctrl+Shift+Q", CommandAction = "quote", Editable = true },
        new() { Id = "md_hr", Category = "标题与结构", Title = "分隔线 (Horizontal Rule)", Syntax = "---", Description = "插入水平分隔线（支持 --- / *** / ___）", DefaultShortcut = "Ctrl+Alt+H", CommandAction = "hr", Editable = true },
        new() { Id = "md_linebreak", Category = "标题与结构", Title = "强制换行 (Line Break)", Syntax = "第一行<br>\\n第二行", Description = "插入硬换行标签 <br>（段间空行分段）", DefaultShortcut = "Ctrl+Alt+B", CommandAction = "linebreak", Editable = true },

        // 行内样式（基本语法）
        new() { Id = "md_bold", Category = "行内样式", Title = "加粗 (Bold)", Syntax = "**文本**", Description = "对选中文本或光标处加粗", DefaultShortcut = "Ctrl+B", CommandAction = "bold", Editable = true },
        new() { Id = "md_italic", Category = "行内样式", Title = "斜体 (Italic)", Syntax = "*文本*", Description = "对选中文本或光标处设为斜体", DefaultShortcut = "Ctrl+I", CommandAction = "italic", Editable = true },
        new() { Id = "md_strike", Category = "行内样式", Title = "删除线 (Strikethrough)", Syntax = "~~文本~~", Description = "添加删除线标记（实时预览与阅读视图均生效）", DefaultShortcut = "Ctrl+Shift+X", CommandAction = "strike", Editable = true },
        new() { Id = "md_highlight", Category = "行内样式", Title = "荧光高亮", Syntax = "==重点内容==", Description = "行内荧光高亮标记", DefaultShortcut = "Ctrl+Shift+H", CommandAction = "highlight", Editable = true },
        new() { Id = "md_code", Category = "行内样式", Title = "行内代码 (Code)", Syntax = "`code`", Description = "将选中文本包裹为行内代码", DefaultShortcut = "Ctrl+`", CommandAction = "code", Editable = true },
        new() { Id = "md_escape", Category = "行内样式", Title = "转义字符 (Escaping)", Syntax = "\\* 普通星号", Description = "使用反斜杠 \\ 取消 Markdown 特殊符号解析", DefaultShortcut = "语法输入", CommandAction = "", Editable = false },

        // 代码块与列表
        new() { Id = "md_codeblock", Category = "代码块与列表", Title = "围栏代码块 (Fenced Code)", Syntax = "```lang\\n代码\\n```", Description = "插入带语法高亮与一键复制按钮的多行代码块", DefaultShortcut = "Ctrl+Shift+C", CommandAction = "codeblock", Editable = true },
        new() { Id = "md_bullet", Category = "代码块与列表", Title = "无序列表 (Unordered)", Syntax = "- 列表项", Description = "插入或切换无序项目符号列表", DefaultShortcut = "Ctrl+Shift+U", CommandAction = "bullet", Editable = true },
        new() { Id = "md_ordered", Category = "代码块与列表", Title = "有序列表 (Ordered)", Syntax = "1. 列表项", Description = "插入编号有序列表", DefaultShortcut = "Ctrl+Shift+O", CommandAction = "ordered", Editable = true },
        new() { Id = "md_todo", Category = "代码块与列表", Title = "任务列表 (Task List)", Syntax = "- [ ] 待办事项", Description = "插入可勾选的任务复选框（- [x] 已完成）", DefaultShortcut = "Ctrl+L", CommandAction = "todo", Editable = true },

        // 扩展语法（速查表全量支持）
        new() { Id = "md_table", Category = "扩展语法", Title = "表格 (Table)", Syntax = "| 列1 | 列2 |\\n| --- | --- |", Description = "插入标准 GFM 表格（支持左右对齐）", DefaultShortcut = "Ctrl+Alt+T", CommandAction = "table", Editable = true },
        new() { Id = "md_footnote", Category = "扩展语法", Title = "脚注 (Footnote)", Syntax = "正文[^1]\\n[^1]: 说明", Description = "插入自动编号脚注，阅读视图支持文末汇总与双向跳转", DefaultShortcut = "Ctrl+Alt+U", CommandAction = "footnote", Editable = true },
        new() { Id = "md_headingid", Category = "扩展语法", Title = "自定义标题 ID", Syntax = "### 标题 {#custom-id}", Description = "为标题绑定自定义锚点 ID，支持 [跳转](#custom-id)", DefaultShortcut = "Ctrl+Alt+I", CommandAction = "headingid", Editable = true },
        new() { Id = "md_deflist", Category = "扩展语法", Title = "定义列表 (Definition List)", Syntax = "术语\\n: 术语定义", Description = "插入术语与定义列表，阅读视图渲染为语义化 <dl> 卡片", DefaultShortcut = "Ctrl+Alt+D", CommandAction = "deflist", Editable = true },
        new() { Id = "md_emoji", Category = "扩展语法", Title = "Emoji 表情短代码", Syntax = ":smile: → 😄", Description = "输入 : 自动补全 150+ 离线 Emoji，实时预览与阅读均渲染", DefaultShortcut = "Ctrl+Alt+J", CommandAction = "emoji", Editable = true },
        new() { Id = "md_autolink", Category = "扩展语法", Title = "自动链接与图片", Syntax = "https://... / ![alt](img)", Description = "直接粘贴网址自动转可点击超链接，图片支持行内预览", DefaultShortcut = "语法输入", CommandAction = "", Editable = false },

        // 双链与进阶知识库语法
        new() { Id = "md_wikilink", Category = "双链与进阶语法", Title = "双向链接 (Wikilink)", Syntax = "[[笔记标题]]", Description = "插入双向链接并自动加入知识图谱", DefaultShortcut = "Ctrl+Shift+L", CommandAction = "wikilink", Editable = true },
        new() { Id = "md_link", Category = "双链与进阶语法", Title = "超链接 (Link)", Syntax = "[名称](https://...)", Description = "插入标准 Markdown 网页链接或页内锚点 #id", DefaultShortcut = "Ctrl+Alt+K", CommandAction = "link", Editable = true },
        new() { Id = "md_callout", Category = "双链与进阶语法", Title = "提示卡片 (Callout)", Syntax = "> [!tip] 标题\\n> 内容", Description = "插入可视化提示卡片（支持 note/tip/warning/danger）", DefaultShortcut = "Ctrl+Alt+C", CommandAction = "callout", Editable = true },
        new() { Id = "md_math", Category = "双链与进阶语法", Title = "LaTeX 数学公式块", Syntax = "$$\\nE = mc^2\\n$$", Description = "插入 KaTeX 渲染的块级数学公式（行内可用 $x^2$）", DefaultShortcut = "Ctrl+Alt+M", CommandAction = "math", Editable = false },
        new() { Id = "md_mermaid", Category = "双链与进阶语法", Title = "Mermaid 流程图", Syntax = "```mermaid\\nflowchart LR\\n  A-->B\\n```", Description = "插入可实时渲染的 Mermaid 流程图", DefaultShortcut = "Ctrl+Alt+G", CommandAction = "mermaid", Editable = true },

        // 应用固定快捷键（受保护，不可修改）
        new() { Id = "md_fixed_read", Category = "固定快捷键（不可修改）", Title = "切换行内预览 / 阅读模式", Syntax = "内置视图切换", Description = "固定应用快捷键，受保护禁止修改", DefaultShortcut = "Ctrl+E", CommandAction = "", Editable = false },
        new() { Id = "md_fixed_search", Category = "固定快捷键（不可修改）", Title = "全库精确搜索", Syntax = "全局搜索栏", Description = "固定应用快捷键，受保护禁止修改", DefaultShortcut = "Ctrl+K", CommandAction = "", Editable = false },
        new() { Id = "md_fixed_capture", Category = "固定快捷键（不可修改）", Title = "应用内截图并加密插入", Syntax = "区域截屏", Description = "固定应用快捷键，受保护禁止修改", DefaultShortcut = "Ctrl+Shift+A", CommandAction = "", Editable = false },
        new() { Id = "md_fixed_save", Category = "固定快捷键（不可修改）", Title = "手动创建版本快照", Syntax = "立即落盘并存档", Description = "固定应用快捷键，受保护禁止修改", DefaultShortcut = "Ctrl+S", CommandAction = "", Editable = false }
    ];

    public static List<MarkdownShortcutItem> MergeWithSaved(IEnumerable<MarkdownShortcutItem>? saved)
    {
        var defaults = GetDefaults();
        if (saved is null) return defaults;

        var byId = saved.ToDictionary(s => s.Id, StringComparer.OrdinalIgnoreCase);
        foreach (var d in defaults)
        {
            if (d.Editable && byId.TryGetValue(d.Id, out var custom) &&
                !ShortcutGuard.IsReservedAppShortcut(custom.CustomShortcut))
            {
                d.CustomShortcut = custom.CustomShortcut;
            }
        }
        return defaults;
    }
}
