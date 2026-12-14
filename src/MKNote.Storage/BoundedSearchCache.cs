namespace MKNote.Storage;

/// <summary>
/// 线程安全的有界 LRU 检索明文缓存（GAR-05 / TASK-M2-01）：
/// 同时受最大条目数（MaxEntries）与总字符数预算（MaxTotalChars）双重约束，
/// 彻底消除大知识库下的无上限内存膨胀，同时维持单字 CJK 与纯符号检索 100% 零漏检。
/// </summary>
public sealed class BoundedSearchCache
{
    private readonly record struct CacheEntry(string NoteId, string Sha, string Text);

    private readonly int _maxEntries;
    private readonly long _maxTotalChars;
    private readonly object _sync = new();
    private readonly Dictionary<string, LinkedListNode<CacheEntry>> _map;
    private readonly LinkedList<CacheEntry> _lru = new();
    private long _totalChars;

    public BoundedSearchCache(int maxEntries = 512, long maxTotalChars = 16_000_000)
    {
        _maxEntries = Math.Max(1, maxEntries);
        _maxTotalChars = Math.Max(1024, maxTotalChars);
        _map = new Dictionary<string, LinkedListNode<CacheEntry>>(StringComparer.Ordinal);
    }

    public int Count
    {
        get { lock (_sync) return _map.Count; }
    }

    public long TotalChars
    {
        get { lock (_sync) return _totalChars; }
    }

    public bool TryGet(string noteId, string expectedSha, out string text)
    {
        lock (_sync)
        {
            if (_map.TryGetValue(noteId, out var node))
            {
                if (string.Equals(node.Value.Sha, expectedSha, StringComparison.Ordinal))
                {
                    _lru.Remove(node);
                    _lru.AddFirst(node);
                    text = node.Value.Text;
                    return true;
                }
                // SHA 已过时，顺手移除旧条目
                _lru.Remove(node);
                _map.Remove(noteId);
                _totalChars -= node.Value.Text.Length;
            }
        }
        text = string.Empty;
        return false;
    }

    public void Set(string noteId, string sha, string text)
    {
        if (string.IsNullOrEmpty(noteId)) return;
        text ??= string.Empty;

        lock (_sync)
        {
            // 若单篇超大文档自身超过预算上限一半，不进入常驻缓存，避免一次清空全部热点条目
            if (text.Length > _maxTotalChars / 2)
            {
                if (_map.Remove(noteId, out var oldNode))
                {
                    _lru.Remove(oldNode);
                    _totalChars -= oldNode.Value.Text.Length;
                }
                return;
            }

            if (_map.TryGetValue(noteId, out var existing))
            {
                _totalChars -= existing.Value.Text.Length;
                existing.Value = new CacheEntry(noteId, sha, text);
                _totalChars += text.Length;
                _lru.Remove(existing);
                _lru.AddFirst(existing);
            }
            else
            {
                var node = new LinkedListNode<CacheEntry>(new CacheEntry(noteId, sha, text));
                _lru.AddFirst(node);
                _map[noteId] = node;
                _totalChars += text.Length;
            }

            // 按 LRU 尾部顺序淘汰直至同时满足条目上限与字符数内存预算
            while ((_map.Count > _maxEntries || _totalChars > _maxTotalChars) && _lru.Last is { } tail)
            {
                _lru.RemoveLast();
                _map.Remove(tail.Value.NoteId);
                _totalChars -= tail.Value.Text.Length;
            }
        }
    }

    public void Remove(string noteId)
    {
        if (string.IsNullOrEmpty(noteId)) return;
        lock (_sync)
        {
            if (_map.Remove(noteId, out var node))
            {
                _lru.Remove(node);
                _totalChars -= node.Value.Text.Length;
            }
        }
    }

    public void Clear()
    {
        lock (_sync)
        {
            _map.Clear();
            _lru.Clear();
            _totalChars = 0;
        }
    }
}
