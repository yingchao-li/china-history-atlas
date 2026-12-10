import { Badge } from "@/components/ui/badge";
import { useSources } from "@/hooks/useAtlasData";

export default function SourcesPage() {
  const q = useSources();
  const v = q.data?.validation as Record<string, unknown> | undefined;
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-auto" data-testid="sources-page">
      <div className="mx-auto max-w-[1100px] p-6">
        <h1 className="font-serif-year text-[24px] font-bold">数据来源与局限</h1>
        <p className="mt-1 max-w-[72ch] text-[13px] leading-relaxed text-ink-soft">
          所有图层都带有来源、时间精度、空间精度、置信度和重建方法。下表的“访问”一栏记录了构建环境实测的可访问性；无法获取或不允许再分发的数据不会被替代或补画。
        </p>
        {v && (
          <p className="mt-3 text-[13px]">
            数据验证：错误 <b>{String(v.error_count)}</b>，警告 <b>{String(v.warning_count)}</b>（详见 docs/VALIDATION_REPORT.md）。
          </p>
        )}
        <div className="mt-4 divide-y divide-rule rounded-[6px] border border-rule bg-panel">
          {(q.data?.sources ?? []).map((s) => (
            <article key={s.id} className="grid grid-cols-[220px_1fr] gap-4 p-4">
              <div>
                <h2 className="font-serif-year text-[15px] font-bold leading-snug">{s.name}</h2>
                <div className="mt-1 flex flex-wrap gap-1">
                  {s.redistributable ? <Badge tone="malachite">可再分发</Badge> : <Badge tone="danger">不可再分发</Badge>}
                  {s.has_territories && <Badge tone="azurite">已接入疆域</Badge>}
                  {s.access.startsWith("ok") ? <Badge>已下载</Badge> : <Badge tone="warn">未获取</Badge>}
                </div>
                {s.url && s.url.startsWith("http") && (
                  <a href={s.url} target="_blank" rel="noreferrer" className="mt-1 block break-all text-[12px] text-azurite underline">{s.url}</a>
                )}
              </div>
              <dl className="grid grid-cols-[92px_1fr] gap-y-0.5 text-[12.5px]">
                <dt className="text-ink-soft">作者</dt><dd>{s.author}</dd>
                <dt className="text-ink-soft">许可证</dt><dd>{s.licence}</dd>
                <dt className="text-ink-soft">时间覆盖</dt><dd>{s.temporal_coverage}</dd>
                <dt className="text-ink-soft">空间分辨率</dt><dd>{s.spatial_resolution}</dd>
                <dt className="text-ink-soft">格式</dt><dd>{s.format}</dd>
                <dt className="text-ink-soft">可信程度</dt><dd>{s.reliability}</dd>
                <dt className="text-ink-soft">用途</dt><dd>{s.role}</dd>
                <dt className="text-ink-soft">访问</dt><dd>{s.access}</dd>
                <dt className="text-ink-soft">已知问题</dt>
                <dd><ul className="list-disc pl-4">{s.known_issues.map((k) => <li key={k}>{k}</li>)}</ul></dd>
              </dl>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
