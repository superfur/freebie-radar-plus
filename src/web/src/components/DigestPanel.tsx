import { useState } from "react";
import { CalendarDays, ChevronDown, ChevronUp, Play, Sparkles } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Item } from "../types.ts";
import { t } from "../lib/i18n.ts";
import { CompactRow } from "./ItemView.tsx";

export function DigestPanel({
  digests,
  detail,
  pickedDate,
  onPickDate,
  onRunDaily,
  onRunWeekly,
  canAdmin = true,
  canLike = false,
  sourceName,
  onPatch,
  onOpen,
  onQuickBlock,
  onCopyCode,
}: {
  digests: { date: string; created_at: string; pushed_at: string | null; kind: string; count: number }[];
  detail: {
    data: { date: string; text: string; count: number; created_at: string; pushed_at: string | null; items: Item[] } | null;
    loading: boolean;
    error: string | null;
  };
  pickedDate: string | null;
  onPickDate: (d: string) => void;
  onRunDaily: () => Promise<void>;
  onRunWeekly: () => Promise<void>;
  canAdmin?: boolean;
  /** 与列表同口径：公开站登录用户、自建站显示点赞；公开站访客不显示 */
  canLike?: boolean;
  sourceName: (id: string) => string;
  onPatch: (id: number, body: Record<string, unknown>) => void;
  onOpen: (item: Item) => void;
  onQuickBlock: (item: Item) => void;
  onCopyCode: (code: string) => void;
}) {
  const [running, setRunning] = useState(false);
  const [weeklyRunning, setWeeklyRunning] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const active = pickedDate ?? digests[0]?.date ?? null;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          {digests.length ? (
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={2}
              value={active ?? ""}
              onValueChange={(v) => { if (v) onPickDate(v); }}
              className="flex-wrap"
            >
              {digests.map((d) => (
                <ToggleGroupItem key={d.date} value={d.date} className="tabular-nums">
                  {d.kind === "weekly" ? <span className="text-muted-foreground">{t("周报")}</span> : null}
                  {d.date}
                  {d.pushed_at ? <span className="text-muted-foreground">{t("· 已推")}</span> : null}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : (
            <span className="text-sm text-muted-foreground">{t("还没有生成过每日精选")}</span>
          )}

          {canAdmin && (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={running}
                onClick={async () => {
                  setRunning(true);
                  try {
                    await onRunDaily();
                  } finally {
                    setRunning(false);
                  }
                }}
              >
                {running ? <Spinner /> : <Play />}
                {t("立即生成今日精选")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={weeklyRunning}
                onClick={async () => {
                  setWeeklyRunning(true);
                  try {
                    await onRunWeekly();
                  } finally {
                    setWeeklyRunning(false);
                  }
                }}
                title={t("汇总近 7 天 AI 判为真福利且未过期的条目，附本周热词与分类分布")}
              >
                {weeklyRunning ? <Spinner /> : <CalendarDays />}
                {t("生成本周周报")}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {!digests.length && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Sparkles />
            </EmptyMedia>
            <EmptyTitle>{t("还没有日报记录")}</EmptyTitle>
            <EmptyDescription>
              {t("点右上角「立即生成今日精选」，会按照你在「推送规则」里设好的价格、分类与 AI 条件生成今日精选并自动记录。")}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {detail.loading && (
        <div className="flex items-center gap-2 rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          <Spinner /> {t("加载日报中…")}
        </div>
      )}
      {detail.error && (
        <Alert variant="destructive">
          <AlertDescription>{detail.error}</AlertDescription>
        </Alert>
      )}

      {detail.data && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t("{date} 精选摘要", { date: detail.data.date })}</CardTitle>
              <CardDescription className="tabular-nums">
                {t("共 {n} 条 · 生成于 {time}", { n: detail.data.count, time: detail.data.created_at.replace("T", " ").slice(5, 16) })}
                {detail.data.pushed_at ? " · " + t("已发 Telegram") : " · " + t("仅落库")}
              </CardDescription>
              <CardAction>
                <Badge variant={detail.data.pushed_at ? "deal" : "secondary"} className="tabular-nums">{detail.data.count}</Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <div className="relative">
                <pre
                  className={
                    "rounded-lg bg-muted p-4 font-sans text-sm leading-relaxed whitespace-pre-wrap " +
                    (textOpen ? "" : "max-h-44 overflow-hidden")
                  }
                >
                  {detail.data.text}
                </pre>
                {!textOpen && <span className="pointer-events-none absolute inset-x-0 bottom-0 h-12 rounded-b-lg bg-gradient-to-t from-muted to-transparent" aria-hidden="true" />}
              </div>
            </CardContent>
            <CardFooter>
              <Button type="button" variant="ghost" size="sm" onClick={() => setTextOpen((v) => !v)}>
                {textOpen ? <ChevronUp /> : <ChevronDown />}
                {textOpen ? t("收起") : t("展开全文")}
              </Button>
            </CardFooter>
          </Card>

          <div className="overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm">
            {detail.data.items.map((item) => (
              <CompactRow
                key={item.id}
                item={item}
                sourceName={sourceName}
                onPatch={onPatch}
                onOpen={onOpen}
                onQuickBlock={onQuickBlock}
                onCopyCode={onCopyCode}
                canLike={canLike}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
