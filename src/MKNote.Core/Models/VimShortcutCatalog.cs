namespace MKNote.Core.Models;

/// <summary>
/// 单条 Vim 快捷键映射配置模型。
/// </summary>
public sealed class VimKeyMapping
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Category { get; set; } = "自定义映射";
    public string Description { get; set; } = string.Empty;
    /// <summary>所属模式：normal | insert | visual | ex | global。</summary>
    public string Mode { get; set; } = "normal";
    public string DefaultKeys { get; set; } = string.Empty;
    public string CustomKeys { get; set; } = string.Empty;
    /// <summary>按下 CustomKeys 时执行的目标 Vim 命令（例如 "&lt;Esc&gt;"、"dd"、"^"、"$"）。</summary>
    public string ActionTarget { get; set; } = string.Empty;
    public bool Editable { get; set; } = true;

    public string EffectiveKeys => string.IsNullOrWhiteSpace(CustomKeys) ? DefaultKeys : CustomKeys.Trim();
}

/// <summary>
/// 内置 Vim 快捷键默认目录与用户自定义映射合并器（全面覆盖光标移动、插入/替换/可视模式、文本对象、寄存器、标记、宏、缩进、查找替换、行号跳转与标签页管理）。
/// </summary>
public static class VimShortcutCatalog
{
    public static List<VimKeyMapping> GetDefaults() =>
    [
        // 模式切换
        new() { Id = "vim_esc_jk", Category = "模式切换", Description = "插入模式快速返回普通模式", Mode = "insert", DefaultKeys = "jk", ActionTarget = "<Esc>", Editable = true },
        new() { Id = "vim_ins_i", Category = "模式切换", Description = "在光标前进入插入模式", Mode = "normal", DefaultKeys = "i", ActionTarget = "i", Editable = true },
        new() { Id = "vim_ins_a", Category = "模式切换", Description = "在光标后进入插入模式", Mode = "normal", DefaultKeys = "a", ActionTarget = "a", Editable = true },
        new() { Id = "vim_ins_I", Category = "模式切换", Description = "跳至行首非空字符进入插入模式", Mode = "normal", DefaultKeys = "I", ActionTarget = "I", Editable = true },
        new() { Id = "vim_ins_A", Category = "模式切换", Description = "跳至行尾进入插入模式", Mode = "normal", DefaultKeys = "A", ActionTarget = "A", Editable = true },
        new() { Id = "vim_ins_o", Category = "模式切换", Description = "在下方新开一行并插入", Mode = "normal", DefaultKeys = "o", ActionTarget = "o", Editable = true },
        new() { Id = "vim_ins_O", Category = "模式切换", Description = "在上方新开一行并插入", Mode = "normal", DefaultKeys = "O", ActionTarget = "O", Editable = true },
        new() { Id = "vim_rep_R", Category = "模式切换", Description = "进入连续替换模式 (Replace)", Mode = "normal", DefaultKeys = "R", ActionTarget = "R", Editable = true },
        new() { Id = "vim_vis_v", Category = "模式切换", Description = "字符可视选择模式 (Visual)", Mode = "normal", DefaultKeys = "v", ActionTarget = "v", Editable = true },
        new() { Id = "vim_vis_V", Category = "模式切换", Description = "整行可视选择模式 (Visual Line)", Mode = "normal", DefaultKeys = "V", ActionTarget = "V", Editable = true },
        new() { Id = "vim_vis_blk", Category = "模式切换", Description = "块/矩阵可视选择模式 (Visual Block)", Mode = "normal", DefaultKeys = "Ctrl+V", ActionTarget = "", Editable = false },
        new() { Id = "vim_esc", Category = "模式切换", Description = "退出插入/可视/替换模式返回普通模式（固定保护）", Mode = "insert", DefaultKeys = "Esc / Ctrl+C", ActionTarget = "<Esc>", Editable = false },

        // 光标移动
        new() { Id = "vim_mv_hjkl", Category = "光标移动", Description = "左 / 下 / 上 / 右移动光标（支持数字前缀如 4j 及折行 gj/gk）", Mode = "normal", DefaultKeys = "h / j / k / l", ActionTarget = "", Editable = false },
        new() { Id = "vim_mv_hml", Category = "光标移动", Description = "移动光标至当前可视页顶部 / 中间 / 底部", Mode = "normal", DefaultKeys = "H / M / L", ActionTarget = "", Editable = false },
        new() { Id = "vim_mv_w", Category = "光标移动", Description = "向后跳至下个单词开头（W 含标点）", Mode = "normal", DefaultKeys = "w", ActionTarget = "w", Editable = true },
        new() { Id = "vim_mv_b", Category = "光标移动", Description = "向前跳至上个单词开头（B 含标点）", Mode = "normal", DefaultKeys = "b", ActionTarget = "b", Editable = true },
        new() { Id = "vim_mv_e", Category = "光标移动", Description = "跳至单词结尾（E 含标点；ge/gE 跳至上个词尾）", Mode = "normal", DefaultKeys = "e", ActionTarget = "e", Editable = true },
        new() { Id = "vim_mv_0", Category = "光标移动", Description = "跳至当前行首（^ 跳至首个非空白字符）", Mode = "normal", DefaultKeys = "0", ActionTarget = "^", Editable = true },
        new() { Id = "vim_mv_end", Category = "光标移动", Description = "跳至当前行尾（g_ 跳至最后一个非空白字符）", Mode = "normal", DefaultKeys = "$", ActionTarget = "$", Editable = true },
        new() { Id = "vim_mv_pct", Category = "光标移动", Description = "跳转至配对括号 () / {} / [] / （） / 【】", Mode = "normal", DefaultKeys = "%", ActionTarget = "", Editable = false },
        new() { Id = "vim_mv_gg", Category = "光标移动", Description = "跳至文档顶部第 1 行（如 5gg 跳至第 5 行）", Mode = "normal", DefaultKeys = "gg", ActionTarget = "gg", Editable = true },
        new() { Id = "vim_mv_G", Category = "光标移动", Description = "跳至文档底部最后一行（如 5G 跳至第 5 行）", Mode = "normal", DefaultKeys = "G", ActionTarget = "G", Editable = true },
        new() { Id = "vim_mv_f", Category = "光标移动", Description = "行内查找字符：fx/Fx/tx/Tx，用 ; 重复、, 反向重复", Mode = "normal", DefaultKeys = "f / F / t / T", ActionTarget = "", Editable = false },
        new() { Id = "vim_mv_para", Category = "光标移动", Description = "跳转到上一段 / 下一段空行边界", Mode = "normal", DefaultKeys = "{ / }", ActionTarget = "", Editable = false },
        new() { Id = "vim_mv_view", Category = "光标移动", Description = "滚动屏幕使光标居中 / 置顶 / 置底", Mode = "normal", DefaultKeys = "zz / zt / zb", ActionTarget = "", Editable = false },
        new() { Id = "vim_mv_scroll", Category = "光标移动", Description = "向下/向上滚动半屏（Ctrl+F/B 全屏；Ctrl+E/Y 单行）", Mode = "normal", DefaultKeys = "Ctrl+D / Ctrl+U", ActionTarget = "", Editable = false },

        // 插入模式编辑
        new() { Id = "vim_ins_bs", Category = "插入模式", Description = "插入模式下删除光标前字符 / 前一个单词", Mode = "insert", DefaultKeys = "Ctrl+H / Ctrl+W", ActionTarget = "", Editable = false },
        new() { Id = "vim_ins_nl", Category = "插入模式", Description = "插入模式下另起一行", Mode = "insert", DefaultKeys = "Ctrl+J", ActionTarget = "", Editable = false },
        new() { Id = "vim_ins_ind", Category = "插入模式", Description = "插入模式下向右 / 向左缩进当前行", Mode = "insert", DefaultKeys = "Ctrl+T / Ctrl+D", ActionTarget = "", Editable = false },
        new() { Id = "vim_ins_reg", Category = "插入模式", Description = "插入指定寄存器内容（如 Ctrl+R + 粘贴剪贴板）", Mode = "insert", DefaultKeys = "Ctrl+R {reg}", ActionTarget = "", Editable = false },
        new() { Id = "vim_ins_once", Category = "插入模式", Description = "临时执行单条普通模式命令后自动返回插入模式", Mode = "insert", DefaultKeys = "Ctrl+O {cmd}", ActionTarget = "", Editable = false },

        // 编辑与删除
        new() { Id = "vim_ed_r", Category = "编辑与删除", Description = "替换光标处单个字符（支持次数如 3rx）", Mode = "normal", DefaultKeys = "r{char}", ActionTarget = "", Editable = false },
        new() { Id = "vim_ed_J", Category = "编辑与删除", Description = "合并下一行到当前行（J 加空格 / gJ 无空格）", Mode = "normal", DefaultKeys = "J / gJ", ActionTarget = "", Editable = false },
        new() { Id = "vim_ed_case", Category = "编辑与删除", Description = "大小写切换 ~、操作符 g~ / gu(小写) / gU(大写)", Mode = "normal", DefaultKeys = "~ / gu / gU", ActionTarget = "", Editable = false },
        new() { Id = "vim_ed_dd", Category = "编辑与删除", Description = "剪切当前整行（支持次数如 3dd）", Mode = "normal", DefaultKeys = "dd", ActionTarget = "dd", Editable = true },
        new() { Id = "vim_ed_D", Category = "编辑与删除", Description = "从光标处剪切至行尾（同 d$）", Mode = "normal", DefaultKeys = "D", ActionTarget = "D", Editable = true },
        new() { Id = "vim_ed_C", Category = "编辑与删除", Description = "从光标处删除至行尾并进入插入模式（同 c$）", Mode = "normal", DefaultKeys = "C", ActionTarget = "C", Editable = true },
        new() { Id = "vim_ed_dw", Category = "编辑与删除", Description = "剪切单词（支持 diw / daw / di\" / di( 等文本对象）", Mode = "normal", DefaultKeys = "dw", ActionTarget = "dw", Editable = true },
        new() { Id = "vim_ed_cc", Category = "编辑与删除", Description = "清空当前行并进入插入模式（同 S）", Mode = "normal", DefaultKeys = "cc", ActionTarget = "cc", Editable = true },
        new() { Id = "vim_ed_ciw", Category = "编辑与删除", Description = "修改光标所在的整个词（支持 caw / ci\" / cib / ciB / cit）", Mode = "normal", DefaultKeys = "ciw", ActionTarget = "ciw", Editable = true },
        new() { Id = "vim_ed_s", Category = "编辑与删除", Description = "删除当前字符并进入插入模式", Mode = "normal", DefaultKeys = "s", ActionTarget = "s", Editable = true },
        new() { Id = "vim_ed_x", Category = "编辑与删除", Description = "剪切光标处字符（X 删除前一个字符；xp 交换相邻字符）", Mode = "normal", DefaultKeys = "x", ActionTarget = "x", Editable = true },
        new() { Id = "vim_ed_dot", Category = "编辑与删除", Description = "重复执行上一次编辑命令", Mode = "normal", DefaultKeys = ".", ActionTarget = "", Editable = false },

        // 可视选择
        new() { Id = "vim_vis_obj", Category = "可视选择", Description = "文本对象选择：iw/aw 单词、ib/ab 括号、iB/aB 花括号、it/at 标签、i\"/a\" 引号", Mode = "visual", DefaultKeys = "iw / ib / iB / it", ActionTarget = "", Editable = false },
        new() { Id = "vim_vis_o", Category = "可视选择", Description = "在选区开头与结尾之间切换活动光标端", Mode = "visual", DefaultKeys = "o / O", ActionTarget = "", Editable = false },
        new() { Id = "vim_vis_ops", Category = "可视选择", Description = "对选区执行 复制(y) / 剪切(d) / 缩进(> <) / 大小写(~ u U)", Mode = "visual", DefaultKeys = "y / d / > / < / ~", ActionTarget = "", Editable = false },

        // 复制粘贴与撤销
        new() { Id = "vim_cp_yy", Category = "复制与撤销", Description = "复制当前整行（支持 2yy / yw / yiw / yaw / Y / y$）", Mode = "normal", DefaultKeys = "yy", ActionTarget = "yy", Editable = true },
        new() { Id = "vim_cp_p", Category = "复制与撤销", Description = "在光标后/下一行粘贴（gp 粘贴后光标移至末尾）", Mode = "normal", DefaultKeys = "p", ActionTarget = "p", Editable = true },
        new() { Id = "vim_cp_P", Category = "复制与撤销", Description = "在光标前/上一行粘贴（gP 粘贴后光标移至末尾）", Mode = "normal", DefaultKeys = "P", ActionTarget = "P", Editable = true },
        new() { Id = "vim_cp_u", Category = "复制与撤销", Description = "撤销上一步修改 (Undo)", Mode = "normal", DefaultKeys = "u", ActionTarget = "u", Editable = true },
        new() { Id = "vim_cp_redo", Category = "复制与撤销", Description = "重做已撤销的修改 (Redo，固定保护)", Mode = "normal", DefaultKeys = "Ctrl+R", ActionTarget = "<C-r>", Editable = false },

        // 寄存器与标记
        new() { Id = "vim_reg_use", Category = "寄存器与标记", Description = "读写命名寄存器 \"xy / \"xp，系统剪贴板 \"+y / \"+p，黑洞 \"_", Mode = "normal", DefaultKeys = "\"xy / \"+y / \"+p", ActionTarget = "", Editable = false },
        new() { Id = "vim_reg_show", Category = "寄存器与标记", Description = "查看当前非空寄存器内容", Mode = "ex", DefaultKeys = ":reg", ActionTarget = "", Editable = false },
        new() { Id = "vim_mk_set", Category = "寄存器与标记", Description = "设置标记 ma，用 `a 跳至精确位置、'a 跳至行首、`` 跳回原位", Mode = "normal", DefaultKeys = "ma / `a / 'a", ActionTarget = "", Editable = false },
        new() { Id = "vim_mk_jump", Category = "寄存器与标记", Description = "跳转历史回退 / 前进（:marks / :jumps 查看列表）", Mode = "normal", DefaultKeys = "Ctrl+O / Ctrl+I", ActionTarget = "", Editable = false },

        // 宏、缩进与折叠
        new() { Id = "vim_mac_rec", Category = "宏与缩进", Description = "录制宏 qa → 停止 q → 执行 @a / 重复 @@（支持次数 3@a）", Mode = "normal", DefaultKeys = "qa / q / @a / @@", ActionTarget = "", Editable = false },
        new() { Id = "vim_ind_line", Category = "宏与缩进", Description = "当前行向右 / 向左缩进（支持 3>> / >% / >ib / == / gg=G）", Mode = "normal", DefaultKeys = ">> / << / ==", ActionTarget = "", Editable = false },
        new() { Id = "vim_fold", Category = "宏与缩进", Description = "Markdown 代码块/章节折叠：za 切换、zo 展开、zc 折叠、zr/zm 全部展开/折叠", Mode = "normal", DefaultKeys = "za / zo / zc / zr", ActionTarget = "", Editable = false },

        // Ex 命令与搜索
        new() { Id = "vim_ex_goto", Category = "命令与搜索", Description = "跳转到指定行号（如 :15、:$ 跳至末行、:+5 向下 5 行、:-3 向上 3 行）", Mode = "ex", DefaultKeys = ":行号 / :$", ActionTarget = "", Editable = false },
        new() { Id = "vim_ex_w", Category = "命令与搜索", Description = "立即保存并创建本地版本快照（:sav 另存/导出）", Mode = "ex", DefaultKeys = ":w / :sav", ActionTarget = ":w<CR>", Editable = false },
        new() { Id = "vim_ex_q", Category = "命令与搜索", Description = "关闭当前标签页（:wq / :x / ZZ 保存并关闭；:wqa 保存并关闭全部）", Mode = "ex", DefaultKeys = ":q / :wq / ZZ / ZQ", ActionTarget = "", Editable = false },
        new() { Id = "vim_ex_range", Category = "命令与搜索", Description = "行范围删除/复制与正则删行（:3,5d / :.,$d / :g/词/d / :g!/词/d）", Mode = "ex", DefaultKeys = ":3,5d / :g/词/d", ActionTarget = "", Editable = false },
        new() { Id = "vim_ex_sub", Category = "命令与搜索", Description = "全文或行范围查找替换（支持 g 全局 / i 忽略大小写 / c 逐个确认）", Mode = "ex", DefaultKeys = ":%s/旧/新/g", ActionTarget = "", Editable = false },
        new() { Id = "vim_ex_find", Category = "命令与搜索", Description = "向下/向上搜索文档关键词（n/N 切换，* / # 搜索光标词，:noh 清除高亮）", Mode = "ex", DefaultKeys = "/词 / ?词 / * / #", ActionTarget = "", Editable = false },
        new() { Id = "vim_ex_noh", Category = "命令与搜索", Description = "清除搜索高亮标记", Mode = "ex", DefaultKeys = ":noh", ActionTarget = ":noh<CR>", Editable = false },
        new() { Id = "vim_ex_help", Category = "命令与搜索", Description = "打开 Vim 快捷键指南（支持 :h 关键词 直接筛选）", Mode = "ex", DefaultKeys = ":h 关键词", ActionTarget = "", Editable = false },

        // 标签与行号
        new() { Id = "vim_tab_nav", Category = "标签与行号", Description = "切换下/上一个标签页或第 N 个标签页（:tabn / :tabp / :bn / :bp）", Mode = "normal", DefaultKeys = "gt / gT / #gt", ActionTarget = "", Editable = false },
        new() { Id = "vim_tab_ex", Category = "标签与行号", Description = "新建/关闭/仅保留当前标签页、移动标签与列出缓冲区", Mode = "ex", DefaultKeys = ":tabnew / :tabc / :tabo / :ls", ActionTarget = "", Editable = false },
        new() { Id = "vim_sp_ex", Category = "标签与行号", Description = "Markdown 下切换左右分屏实时预览视图", Mode = "ex", DefaultKeys = ":sp / :vs", ActionTarget = "", Editable = false },
        new() { Id = "vim_set_nu", Category = "标签与行号", Description = "开启或关闭文档绝对行号（同步保存到偏好设置）", Mode = "ex", DefaultKeys = ":set nu / :set nonu", ActionTarget = "", Editable = false },
        new() { Id = "vim_set_rnu", Category = "标签与行号", Description = "开启或关闭 Vim 相对行号（同步保存到偏好设置）", Mode = "ex", DefaultKeys = ":set rnu / :set nornu", ActionTarget = "", Editable = false },

        // 应用全局快捷操作（固定保护，不可修改）
        new() { Id = "app_search", Category = "固定全局快捷键", Description = "聚焦顶部全库精确搜索框（固定保护）", Mode = "global", DefaultKeys = "Ctrl+K", ActionTarget = "", Editable = false },
        new() { Id = "app_capture", Category = "固定全局快捷键", Description = "区域屏幕截图并加密插入当前笔记（固定保护）", Mode = "global", DefaultKeys = "Ctrl+Shift+A", ActionTarget = "", Editable = false },
        new() { Id = "app_md_read", Category = "固定全局快捷键", Description = "切换 Markdown 行内预览 / 阅读模式（固定保护）", Mode = "global", DefaultKeys = "Ctrl+E", ActionTarget = "", Editable = false },
        new() { Id = "app_list_nav", Category = "固定全局快捷键", Description = "Vim 模式下切换笔记列表下/上一篇（固定保护）", Mode = "global", DefaultKeys = "Ctrl+J / Ctrl+P", ActionTarget = "", Editable = false }
    ];

    public static List<VimKeyMapping> MergeWithSaved(IEnumerable<VimKeyMapping>? saved)
    {
        var defaults = GetDefaults();
        if (saved is null) return defaults;

        var savedList = saved.ToList();
        var byId = savedList.ToDictionary(s => s.Id, StringComparer.OrdinalIgnoreCase);
        foreach (var d in defaults)
        {
            if (byId.TryGetValue(d.Id, out var custom) && d.Editable &&
                !ShortcutGuard.IsReservedAppShortcut(custom.CustomKeys))
            {
                d.CustomKeys = custom.CustomKeys;
            }
        }

        // Also include user-added custom bindings not in default catalog (excluding reserved app hotkeys)
        var defaultIds = defaults.Select(d => d.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var extra in savedList.Where(s => !defaultIds.Contains(s.Id) && !ShortcutGuard.IsReservedAppShortcut(s.EffectiveKeys)))
        {
            defaults.Add(extra);
        }

        return defaults;
    }
}
