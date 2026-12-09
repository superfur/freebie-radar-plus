import { useState } from "react";
import { Bell, Eye, Plus, ShieldBan, Sparkles, Trash2 } from "lucide-react";
import type { BlockPreset, BlockRule, Item, Source, Subscription } from "../types.ts";
import { PageHeading } from "./PageHeading.tsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { t } from "../lib/i18n.ts";

export function RulesPanel({
  subscriptions,
  rules,
  presets,
  totalBlocked,
  sources,
  blockedPreview,
  onAddSub,
  onRemoveSub,
  onJumpToSubscribed,
  onAddRule,
  onImportPresets,
  onToggleRule,
  onDeleteRule,
  onLoadBlockedPreview,
  sourceName,
  allowRegex = true,
}: {
  subscriptions: Subscription[];
  rules: BlockRule[];
  presets: BlockPreset[];
  totalBlocked: number;
  sources: Source[];
  blockedPreview: Item[] | null;
  onAddSub: (kw: string) => Promise<void>;
  onRemoveSub: (id: number) => Promise<void>;
  onJumpToSubscribed: (kw: string) => void;
  onAddRule: (pattern: string, mode: "keyword" | "regex", scope: string) => Promise<void>;
  onImportPresets: () => Promise<void>;
  onToggleRule: (id: number, enabled: boolean) => Promise<void>;
  onDeleteRule: (id: number) => Promise<void>;
  onLoadBlockedPreview: () => void;
  sourceName: (id: string) => string;
  allowRegex?: boolean;
}) {
  const [kw, setKw] = useState("");
  const [pattern, setPattern] = useState("");
  const [mode, setMode] = useState<"keyword" | "regex">("keyword");
  const [scope, setScope] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const addKeyword = async () => {
    if (busy || !kw.trim()) return;
    setBusy(true); setError("");
    try { await onAddSub(kw.trim()); setKw(""); }
    catch (e) { setError(e instanceof Error ? e.message : t("添加失败，请重试")); }
    finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeading title={t("关注与屏蔽")} description={t("关注词标出想看的内容，屏蔽词过滤不想看的内容。两者分别设置，不会相互覆盖。")} />

      {/* 关键词订阅 */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bell className="size-4 text-primary" /> {allowRegex ? t("全站关注关键词") : t("我的关注关键词")}
          </CardTitle>
          <CardDescription>
            {t("标题或摘要命中关注词时，列表自动亮起提醒，且可在推送页开启「订阅命中优先直推」。")}
          </CardDescription>
          <CardAction>
            <Badge variant="secondary" className="tabular-nums">
              {t("{n} 个", { n: subscriptions.length })}
            </Badge>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="flex gap-2">
            <Input
              value={kw}
              onChange={(e) => setKw(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void addKeyword(); }}
              placeholder={t("例如：epic / Claude / 域名…")}
              className="flex-1"
            />
            <Button
              type="button"
              disabled={busy || !kw.trim()}
              onClick={() => void addKeyword()}
            >
              <Plus /> {t("添加")}
            </Button>
          </div>

          {subscriptions.length ? (
            <div className="flex flex-wrap gap-2">
              {subscriptions.map((s) => (
                <div key={s.id} className="flex items-center rounded-md border">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onJumpToSubscribed(s.keyword)}
                    title={t("点击去资源流搜索")}
                  >
                    {s.keyword}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onRemoveSub(s.id)}
                    className="text-muted-foreground hover:text-destructive"
                    title={t("删除关注词")}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              {t("还没有关注词，加个「epic」或「会员」试试")}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 屏蔽词防火墙 */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldBan className="size-4 text-destructive" /> {t("屏蔽词防火墙")}
          </CardTitle>
          <CardDescription>
            {t("命中的条目在资源流隐藏，且")}<strong className="font-medium text-foreground">{t("不进每日精选和 Telegram 推送")}</strong>{t("；原数据留在库里，删掉规则后立刻恢复。")}
          </CardDescription>
          <CardAction className="flex flex-wrap items-center justify-end gap-2">
            <Badge variant={totalBlocked > 0 ? "alert" : "secondary"} className="tabular-nums">
              {t("当前拦截 {n} 条", { n: totalBlocked })}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onImportPresets();
                } finally {
                  setBusy(false);
                }
              }}
              title={t("包含：{v}", { v: presets.map((p) => p.pattern).join("、") })}
            >
              <Sparkles /> {t("导入常见噪音屏蔽词（{n} 条）", { n: presets.length })}
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-6">
          <FieldGroup className="gap-4">
            <div className="grid gap-4 sm:grid-cols-12 sm:items-end">
              <Field className="sm:col-span-5">
                <FieldLabel htmlFor="rule-pattern">{mode === "regex" ? t("安全正则") : t("关键词")}</FieldLabel>
                <Input
                  id="rule-pattern"
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value)}
                  placeholder={mode === "regex" ? t("正则表达式，如 ^(请问|求推荐)") : t("屏蔽词，如 汽车 / 测评 / 避坑")}
                />
              </Field>
              <Field className="sm:col-span-2 [&>[data-slot=native-select-wrapper]]:w-full">
                <NativeSelect
                  aria-label={t("关键词")}
                  value={mode}
                  onChange={(e) => setMode(e.target.value as "keyword" | "regex")}
                >
                  <NativeSelectOption value="keyword">{t("关键词")}</NativeSelectOption>
                  {allowRegex && <NativeSelectOption value="regex">{t("安全正则")}</NativeSelectOption>}
                </NativeSelect>
              </Field>
              <Field className="sm:col-span-3 [&>[data-slot=native-select-wrapper]]:w-full">
                <NativeSelect
                  aria-label={t("全部来源")}
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                >
                  <NativeSelectOption value="all">{t("全部来源")}</NativeSelectOption>
                  {sources.map((s) => (
                    <NativeSelectOption key={s.id} value={s.id}>
                      {t("仅 {name}", { name: s.name })}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Button
                type="button"
                disabled={!pattern.trim() || busy}
                onClick={async () => {
                  if (!pattern.trim()) return;
                  setBusy(true);
                  setError("");
                  try {
                    await onAddRule(pattern.trim(), allowRegex ? mode : "keyword", scope);
                    setPattern("");
                  } catch (e) {
                    setError(e instanceof Error ? e.message : t("添加失败，请重试"));
                  } finally {
                    setBusy(false);
                  }
                }}
                className="sm:col-span-2"
              >
                {t("添加屏蔽")}
              </Button>
            </div>
            {!allowRegex && <FieldDescription>{t("个人规则仅支持关键词，最多 100 条；只影响你自己的内容与推送。")}</FieldDescription>}
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>

          {rules.length ? (
            <div className="max-h-[420px] overflow-auto rounded-lg border">
              <Table>
                <TableBody>
                  {rules.map((r) => (
                    <TableRow key={r.id} className={r.enabled ? undefined : "text-muted-foreground"}>
                      <TableCell className="max-w-64 pl-4">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-mono font-medium">{r.pattern}</span>
                          <Badge variant="outline">{r.mode === "regex" ? t("正则") : t("词")}</Badge>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-48">
                        <Badge variant="secondary" className="max-w-full truncate">
                          {r.scope === "all" ? t("全部来源") : sourceName(r.scope)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground tabular-nums">{t("拦截 {n}", { n: r.hits })}</TableCell>
                      <TableCell className="pr-4">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant={r.enabled ? "secondary" : "outline"}
                            size="sm"
                            onClick={() => onToggleRule(r.id, !r.enabled)}
                          >
                            {r.enabled ? t("启用中") : t("已停用")}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => onDeleteRule(r.id)}
                            className="text-muted-foreground hover:text-destructive"
                            title={t("删除规则")}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              {t("还没有屏蔽词，可手动添加或点右上角导入常见噪音屏蔽词")}
            </div>
          )}
        </CardContent>

        <CardFooter className="flex-col items-stretch gap-4 border-t">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">{t("担心误伤好资源？随时核对最近被拦截的内容：")}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onLoadBlockedPreview}
            >
              <Eye /> {t("抽查被屏蔽的条目")}
            </Button>
          </div>
          {blockedPreview && (
            <div className="max-h-[220px] divide-y overflow-auto rounded-lg border">
              {blockedPreview.filter((it) => it.blockedBy).length === 0 ? (
                <div className="p-4 text-center text-sm text-muted-foreground">{t("前 80 条里没有命中屏蔽规则的条目")}</div>
              ) : (
                blockedPreview
                  .filter((it) => it.blockedBy)
                  .slice(0, 20)
                  .map((it) => (
                    <div key={it.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                      <a href={it.url} target="_blank" rel="noreferrer noopener" className="truncate hover:text-primary hover:underline">
                        {it.title}
                      </a>
                      <Badge variant="alert" className="font-mono">
                        {it.blockedBy}
                      </Badge>
                    </div>
                  ))
              )}
            </div>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}
