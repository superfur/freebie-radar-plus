import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Check, ChevronRight, FlaskConical, RefreshCw, ShieldCheck } from "lucide-react";
import { categoryLabel, KIND_LABEL } from "../lib/sources.ts";
import { t } from "../lib/i18n.ts";
import type { Source } from "../types.ts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

type Audit = {
  scanned: number; updated: number; rerouted: number;
  samples: { id: number; title: string; sourceId: string; fromKind: string | null; toKind: string | null; fromCategory: string | null; toCategory: string | null }[];
};
type Preview = { ruleKind: string; finalKind: string; category: string; signals: Record<string, boolean>; hints: { fixedCategory?: string }; note: string };

export function ClassificationPanel({ sources, onChanged }: { sources: Source[]; onChanged: () => void }) {
  const [enabled, setEnabled] = useState(true);
  const [audit, setAudit] = useState<Audit | null>(null);
  /** 快照状态：ok / stale（>24h）/ missing。面板据此说清「这是什么时候算的」。 */
  const [auditState, setAuditState] = useState<"ok" | "stale" | "missing">("missing");
  const [auditAgeMs, setAuditAgeMs] = useState<number | null>(null);
  /** 后台审计进度：非 null 表示正在算（接口立刻返回，靠轮询看结果）。 */
  const [auditRunning, setAuditRunning] = useState<{ startedAt: string; scanned: number } | null>(null);
  const [title, setTitle] = useState("全美航班停飞4小时，普通旅客当天实际遇到了什么"); // i18n-ignore 数据：本地试跑用的示例标题，不是界面文案
  const [summary, setSummary] = useState("");
  const [sourceId, setSourceId] = useState("rss-smzdm");
  const [aiKind, setAiKind] = useState("news");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  type Loaded = {
    settings: { guardEnabled: boolean };
    audit: Audit | null;
    auditState: "ok" | "stale" | "missing";
    auditAgeMs: number | null;
    auditRunning: { startedAt: string; scanned: number } | null;
  };
  const applyLoaded = useCallback((data: Loaded) => {
    setEnabled(data.settings.guardEnabled);
    setAudit(data.audit);
    setAuditState(data.auditState ?? "missing");
    setAuditAgeMs(typeof data.auditAgeMs === "number" ? data.auditAgeMs : null);
    setAuditRunning(data.auditRunning ?? null);
  }, []);
  const fetchSnapshot = useCallback(async () => {
    const response = await fetch("/api/admin/classification");
    if (!response.ok) throw new Error(t("无法读取分类设置，请重试"));
    return (await response.json()) as Loaded;
  }, []);
  const load = useCallback(async () => { applyLoaded(await fetchSnapshot()); }, [applyLoaded, fetchSnapshot]);
  useEffect(() => { void load().catch((e: Error) => setError(e.message)); }, [load]);
  /** 触发后台审计后轮询快照：审计在服务端按批跑，这里只等结果，不再让 GET 同步计算全表。 */
  const startAudit = async () => {
    await call("/api/admin/classification/audit", {});
    for (let attempt = 0; attempt < 120; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const data = await fetchSnapshot();
      applyLoaded(data);
      if (!data.auditRunning) return;
    }
  };
  const perform = async (work: () => Promise<void>) => {
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : t("操作失败")); } finally { setBusy(false); }
  };
  const call = async (path: string, body: unknown, method = "POST") => {
    const response = await fetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json() as Record<string, unknown>;
    if (!response.ok) throw new Error(String(data.error ?? t("操作失败")));
    return data;
  };
  return <Card><fieldset disabled={busy} className="flex min-w-0 flex-col gap-6">
    <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
      <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4 text-muted-foreground" /><h3>{t("分类证据校验")}</h3></CardTitle>
      <CardDescription>{t("好价必须有促销或交易证据，福利必须有领取对象。来源倾向和 AI 输出都要过校验；固定分类在每个数据源的“编辑”里设置。")}</CardDescription>
      <CardAction className="max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-auto max-sm:justify-self-start">
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium">
          <span className={enabled ? "text-deal" : "text-muted-foreground"}>{enabled ? t("校验已开启") : t("校验已关闭")}</span>
          <Switch checked={enabled} aria-label={t("分类证据校验")} onCheckedChange={() => void perform(async () => {
            await call("/api/admin/classification", { guardEnabled: !enabled }, "PATCH");
            setPreview(null); await load(); setNotice(enabled ? t("已关闭证据校验，恢复宽松分类") : t("已开启证据校验；可检查并修正历史误分"));
          })} />
        </label>
      </CardAction>
    </CardHeader>
    <CardContent className="flex flex-col gap-4">
      {(error || notice) && <Alert variant={error ? "destructive" : "default"} role={error ? "alert" : "status"}>
        {error ? <AlertCircle /> : <Check />}
        <AlertDescription className={error ? undefined : "text-deal"}>{error || notice}</AlertDescription>
      </Alert>}
      <details className="group rounded-lg border">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 p-4 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
          {t("检查历史分类")}
          <span className="font-normal text-muted-foreground">
            {auditRunning
              ? t(" · 审计中，已扫描 {n} 条", { n: auditRunning.scanned })
              : audit
                ? t(" · 已扫描 {scanned} 条，{rerouted} 条分类待修正", { scanned: audit.scanned, rerouted: audit.rerouted }) +
                  (auditState === "stale" ? t(" · 快照已过期（约 {hours} 小时前）", { hours: Math.round((auditAgeMs ?? 0) / 3_600_000) }) : "")
                : t(" · 尚未审计")}
          </span>
        </summary>
        <div className="flex flex-col gap-4 border-t p-4">
          <p className="text-sm text-muted-foreground">{t("分批扫描全部有效资源；修正分类并重算分数，不调用付费 AI、不触发推送、不改变收藏和隐藏状态。新规则无法保证零误判，请先查看样本。")}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={auditRunning !== null} onClick={() => void perform(startAudit)}>
              {auditRunning ? <Spinner /> : <RefreshCw />} {auditRunning ? t("审计中…") : t("重新检查")}
            </Button>
            <Button type="button" size="sm" disabled={!audit?.rerouted} onClick={() => {
              if (!window.confirm(t("按当前分类规则修正全部有效资源？不会调用 AI 或推送。"))) return;
              void perform(async () => {
                // 服务端一次只处理一批（默认 500 行）并返回 nextAfterId：这里按游标续跑，直到没有剩余
                let afterId: number | undefined;
                let rerouted = 0;
                let updated = 0;
                for (;;) {
                  const result = await call("/api/admin/classification/reclassify", { afterId });
                  rerouted += Number(result.rerouted ?? 0);
                  updated += Number(result.updated ?? 0);
                  const next = Number(result.nextAfterId ?? 0);
                  if (result.hasMore !== true || !next) break;
                  afterId = next;
                }
                onChanged(); await load(); setNotice(t("已修正 {rerouted} 条分类，重算 {updated} 条分数", { rerouted, updated }));
              });
            }}>{t("修正历史误分（0 Token）")}</Button>
          </div>
          {audit && audit.samples.length > 0 && <ul className="max-h-72 divide-y overflow-auto rounded-lg border">
            {audit.samples.map((sample) => <li key={sample.id} className="flex flex-col gap-1 px-4 py-3 text-sm">
              <p className="font-medium">{sample.title}</p>
              <p className="text-muted-foreground">{sources.find((s) => s.id === sample.sourceId)?.name ?? sample.sourceId} · {t(KIND_LABEL[sample.fromKind ?? ""] ?? sample.fromKind ?? "")} / {t(categoryLabel(sample.fromCategory ?? "other"))} → <span className="font-medium text-primary">{t(KIND_LABEL[sample.toKind ?? ""] ?? sample.toKind ?? "")} / {t(categoryLabel(sample.toCategory ?? "other"))}</span></p>
            </li>)}
          </ul>}
        </div>
      </details>
      <details className="group rounded-lg border">
        <summary className="flex cursor-pointer list-none items-center gap-2 p-4 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
          {t("试算标题与误判反例（不调用 AI）")}
        </summary>
        <FieldGroup className="gap-4 border-t p-4">
          <Field>
            <FieldLabel htmlFor="cls-title">{t("标题")}</FieldLabel>
            <Input id="cls-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </Field>
          <Field>
            <FieldLabel htmlFor="cls-summary">{t("摘要（可选）")}</FieldLabel>
            <Textarea id="cls-summary" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} rows={2} />
          </Field>
          <div className="flex flex-wrap items-end gap-4">
            <Field className="w-auto max-w-full">
              <FieldLabel htmlFor="cls-source">{t("来源")}</FieldLabel>
              <NativeSelect id="cls-source" value={sourceId} onChange={(e) => setSourceId(e.target.value)} className="max-w-full"><NativeSelectOption value="">{t("普通未指定源")}</NativeSelectOption>{sources.map((s) => <NativeSelectOption key={s.id} value={s.id}>{s.name}</NativeSelectOption>)}</NativeSelect>
            </Field>
            <Field className="w-auto">
              <FieldLabel htmlFor="cls-aikind">{t("模拟 AI 判定")}</FieldLabel>
              <NativeSelect id="cls-aikind" value={aiKind} onChange={(e) => setAiKind(e.target.value)}><NativeSelectOption value="">{t("未给形态")}</NativeSelectOption>{Object.entries(KIND_LABEL).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}</NativeSelect>
            </Field>
            <Button type="button" disabled={!title.trim()} onClick={() => void perform(async () => { setPreview(await call("/api/admin/classification/preview", { title, summary, sourceId, aiKind }) as unknown as Preview); })}>{busy ? <Spinner /> : <FlaskConical />} {t("规则试算")}</Button>
          </div>
          {preview && <Alert role="status">
            <FlaskConical />
            <AlertTitle className="line-clamp-none">
              {t("规则：")}{t(KIND_LABEL[preview.ruleKind] ?? preview.ruleKind)}{t(" · 校验后：")}{t(KIND_LABEL[preview.finalKind] ?? preview.finalKind)}{t(" · 分类：")}{t(categoryLabel(preview.category))}
            </AlertTitle>
            <AlertDescription>
              <p>{t("领取证据 {claim} / 促销证据 {promotion} / 新闻叙述 {editorial} / 开源证据 {repository}", { claim: preview.signals.claim ? t("有") : t("无"), promotion: preview.signals.promotion ? t("有") : t("无"), editorial: preview.signals.editorial ? t("有") : t("无"), repository: preview.signals.repository ? t("有") : t("无") })}{preview.hints.fixedCategory ? t(" · 源固定分类 {v}", { v: t(categoryLabel(preview.hints.fixedCategory)) }) : ""}</p>
              <p className="text-xs">{preview.note}</p>
            </AlertDescription>
          </Alert>}
        </FieldGroup>
      </details>
    </CardContent>
  </fieldset></Card>;
}
