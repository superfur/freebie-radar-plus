import { useMemo, useState } from "react";
import { Flame, Newspaper, Radar, RefreshCw, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { KIND_LABEL, categoryLabelForKind, timeAgo } from "../lib/sources.ts";
import type { HotReport, HotScope } from "../types.ts";
import { t } from "../lib/i18n.ts";

const WINDOWS = [
  { hours: 24, label: t("24 小时") },
  { hours: 72, label: t("3 天") },
  { hours: 168, label: t("7 天") },
];

const SCOPES: { key: HotScope; label: string }[] = [
  { key: "all", label: t("全部") },
  { key: "deals", label: t("福利/好价") },
  { key: "news", label: t("重要新闻") },
  { key: "info", label: t("行业资讯") },
];

function Delta({ delta }: { delta: number }) {
  if (delta === 0) return <span className="text-xs text-muted-foreground tabular-nums">{t("持平")}</span>;
  const up = delta > 0;
  return (
    <span className={"inline-flex items-center gap-0.5 text-xs tabular-nums " + (up ? "text-deal" : "text-muted-foreground")}>
      {up ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
      {up ? "+" : ""}
      {delta}
    </span>
  );
}

/**
 * 今日热点：同事件去重后的热词云 + 可点击分类热度 + 「最值得抢」与「重要新闻/资讯」严格分栏。
 */
export function HotPanel({
  report,
  loading,
  error,
  hours,
  scope,
  onHours,
  onScope,
  onReload,
  onSearchWord,
  onJumpCategory,
  onOpenItem,
  sourceName,
}: {
  report: HotReport | null;
  loading: boolean;
  error: string | null;
  hours: number;
  scope: HotScope;
  onHours: (h: number) => void;
  onScope: (s: HotScope) => void;
  onReload: () => void;
  onSearchWord: (word: string) => void;
  onJumpCategory: (category: string) => void;
  onOpenItem: (id: number) => void;
  sourceName: (id: string) => string;
}) {
  const [hovered, setHovered] = useState<string | null>(null);

  const words = report?.words ?? [];
  const max = words[0]?.n ?? 1;
  const min = words[words.length - 1]?.n ?? 1;
  const scale = (n: number) => {
    if (max === min) return 20;
    return Math.round(13 + ((n - min) / (max - min)) * 17);
  };
  const catMax = Math.max(1, ...(report?.categories ?? []).map((c) => c.n));

  const windowLabel = useMemo(() => WINDOWS.find((w) => w.hours === hours)?.label ?? t("{h} 小时", { h: hours }), [hours]);
  const totalDelta = report ? report.scanned - report.prevScanned : 0;
  const topNews = report?.topNews ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <Flame className="size-5 text-primary" />
            {t("今日热点")}
          </h3>
          <p className="text-sm text-muted-foreground">{t("已做跨源事件去重，点词或分类直接跳回资源流")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={scope}
            onValueChange={(v) => { const next = SCOPES.find((s) => s.key === v); if (next) onScope(next.key); }}
          >
            {SCOPES.map((s) => (
              <ToggleGroupItem key={s.key} value={s.key}>
                {s.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={String(hours)}
            onValueChange={(v) => { if (v) onHours(Number(v)); }}
          >
            {WINDOWS.map((w) => (
              <ToggleGroupItem key={w.hours} value={String(w.hours)}>
                {w.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={onReload}
            title={t("重新统计")}
          >
            <RefreshCw className={loading ? "animate-spin" : undefined} />
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading && !report && (
        <div className="flex items-center gap-2 rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          <Spinner /> {t("正在统计 {w} 热词…", { w: windowLabel })}
        </div>
      )}

      {report && (
        <div key={`${report.windowHours}-${report.scope}`} className="list-enter flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              {
                label: t("独立事件数"),
                value: report.scanned,
                note: report.rawScanned && report.rawScanned > report.scanned
                  ? t("{w}（原始 {n} 条已去重）", { w: windowLabel, n: report.rawScanned })
                  : windowLabel,
              },
              { label: t("上一窗口"), value: report.prevScanned, note: t("同长度对比") },
              { label: t("热词数"), value: report.words.length, note: t("已过滤虚词") },
              { label: t("最值得抢"), value: report.top.length, note: t("仅真福利与特价好价") },
            ].map((m) => (
              <Card key={m.label} className="gap-2">
                <CardHeader>
                  <CardDescription>{m.label}</CardDescription>
                  <CardTitle className="text-2xl tabular-nums">{m.value}</CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">{m.note}</CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{t("热词云")}</CardTitle>
              <CardDescription>
                {t("字号 = 独立事件提及次数")} · <Delta delta={totalDelta} /> {t("为与上一窗口相比的事件增减")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {words.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">{t("这个窗口还没有足够的数据")}</div>
              ) : (
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2 leading-none">
                  {words.map((w) => {
                    const size = scale(w.n);
                    const hot = w.delta >= 2;
                    return (
                      // 字号随数据变化，属于数据可视化，不走 Button 的固定尺寸
                      <button
                        key={w.w}
                        type="button"
                        onMouseEnter={() => setHovered(w.w)}
                        onMouseLeave={() => setHovered(null)}
                        onClick={() => onSearchWord(w.w)}
                        title={t("{w}：本窗口 {n} 次，上一窗口 {prev} 次（点击搜索）", { w: w.w, n: w.n, prev: w.prev })}
                        className={
                          "inline-block rounded-md px-1.5 py-1 leading-none outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 " +
                          (hovered === w.w
                            ? "bg-accent text-accent-foreground"
                            : hot
                              ? "font-semibold text-foreground"
                              : w.delta > 0
                                ? "text-foreground"
                                : "text-muted-foreground")
                        }
                        style={{ fontSize: size + "px", fontWeight: size >= 22 ? 600 : 500 }}
                      >
                        {w.w}
                        {hot && <span className="ml-0.5 text-xs font-semibold text-deal">↑</span>}
                        <span className="ml-1 align-super text-xs font-normal text-muted-foreground tabular-nums">{w.n}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid min-w-0 gap-6 lg:grid-cols-2">
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle>{t("分类热度")}</CardTitle>
                <CardDescription>{t("点击直达对应分类")}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                {report.categories.slice(0, 10).map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => onJumpCategory(c.key)}
                    className="group flex w-full flex-col gap-2 rounded-md p-2 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="transition-colors group-hover:text-primary">
                        {t(categoryLabelForKind(c.key, scope === "news" ? "news" : scope === "info" ? "info" : null))}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="font-medium tabular-nums">{c.n}</span>
                        <Delta delta={c.delta} />
                      </span>
                    </div>
                    <Progress value={Math.round((c.n / catMax) * 100)} />
                  </button>
                ))}
                {!report.categories.length && <div className="text-sm text-muted-foreground">{t("暂无分类数据")}</div>}
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="size-4 text-deal" />
                  {t("这个窗口最值得抢")}
                </CardTitle>
                <CardDescription>{t("仅白嫖福利与特价好价 · 已去重")}</CardDescription>
              </CardHeader>
              <CardContent>
                {report.top.length ? (
                  <div className="divide-y rounded-lg border">
                    {report.top.map((it, i) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => onOpenItem(it.id)}
                        className="flex w-full items-start gap-3 px-3 py-3 text-left outline-none transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      >
                        <span className={"w-5 shrink-0 text-sm tabular-nums " + (i < 3 ? "font-semibold text-deal" : "text-muted-foreground")}>
                          {i + 1}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className="truncate text-sm font-medium">{it.title}</span>
                          <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span>{sourceName(it.source_id)}</span>
                            {it.category && <span>· {t(categoryLabelForKind(it.category, it.kind))}</span>}
                            {it.kind && it.kind !== "freebie" && <span>· {t(KIND_LABEL[it.kind] ?? it.kind)}</span>}
                            {it.quality ? <span className="text-deal">{t("· 质量 {v}", { v: it.quality })}</span> : null}
                            {(it.dupCount ?? 1) > 1 ? (
                              <Badge variant="brand">
                                {t("{n} 源同步", { n: it.dupCount ?? 1 })}
                              </Badge>
                            ) : null}
                          </span>
                        </span>
                        <Badge variant={it.score >= 80 ? "deal" : "secondary"} className="tabular-nums">
                          {it.score}
                        </Badge>
                      </button>
                    ))}
                  </div>
                ) : (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Radar />
                      </EmptyMedia>
                      <EmptyDescription>{t("这个窗口还没有真福利或特价好价")}</EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                )}
              </CardContent>
            </Card>
          </div>

          {topNews.length > 0 && (
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Newspaper className="size-4 text-primary" />
                  {t("重要新闻与行业资讯精选")}
                </CardTitle>
                <CardDescription>{t("已按同事件折叠，不混入「最值得抢」")}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="divide-y rounded-lg border">
                  {topNews.map((it, i) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => onOpenItem(it.id)}
                      className="flex w-full items-start gap-3 px-3 py-3 text-left outline-none transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    >
                      <span className="w-5 shrink-0 text-sm text-muted-foreground tabular-nums">{i + 1}</span>
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="truncate text-sm font-medium">{it.title}</span>
                        <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <span>{sourceName(it.source_id)}</span>
                          {it.kind && <span>· {t(KIND_LABEL[it.kind] ?? it.kind)}</span>}
                          {it.category && <span>· {t(categoryLabelForKind(it.category, it.kind))}</span>}
                          {it.quality ? <span className="text-primary">{t("· 质量 {v}", { v: it.quality })}</span> : null}
                          {(it.dupCount ?? 1) > 1 ? (
                            <Badge variant="brand">
                              {t("{n} 篇同事件", { n: it.dupCount ?? 1 })}
                            </Badge>
                          ) : null}
                        </span>
                      </span>
                      <Badge variant="secondary" className="tabular-nums">{it.score}</Badge>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <p className="text-xs text-muted-foreground">
            {t("统计范围：{w}内 status=active 且未被 AI 判为噪音的条目 · 更新于 {time}", { w: windowLabel, time: timeAgo(report.to) })}
          </p>
        </div>
      )}
    </div>
  );
}
