import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  CircleX,
  Clock,
  ExternalLink,
  FlaskConical,
  Info,
  RefreshCw,
  Save,
  Search,
  Filter,
  Sparkles,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldSeparator, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { KIND_LABEL, OBTAIN_LABEL, categoryLabel, timeAgo } from "../lib/sources.ts";
import type { AiPayload, AiSettings, AiSourceMode, AiStage, AiStats, Source } from "../types.ts";
import { t } from "../lib/i18n.ts";
import { AiProtocolField } from "./AiProtocolField.tsx";
import { FetchModelsButton, ModelPicker, ModelProfileFields, type DiscoveredModel } from "./AiModelFields.tsx";
import { SwitchRow } from "./SwitchRow.tsx";

// 写成函数而不是模块级常量：t() 要在渲染时求值，切换语言后才会跟着变
function stageMeta(stage: AiStage): { label: string; variant: "brand" | "secondary" | "code" | "deal" } {
  switch (stage) {
    case "sync":
      return { label: t("推送前同步"), variant: "brand" };
    case "queue":
      return { label: t("异步队列"), variant: "secondary" };
    case "backfill":
      return { label: t("历史补审"), variant: "code" };
    case "test":
      return { label: t("连通测试"), variant: "deal" };
  }
}

/** 結合伺服器單調 elapsedMs 與本機同步後增量，避免瀏覽器/伺服器時鐘偏移或輪詢失聯時出現假計時。 */
export function computeJobElapsedMs(
  job: { startedAt: string; elapsedMs?: number },
  syncedClientMs: number,
  nowClientMs: number,
  frozen = false,
): number {
  const delta = frozen ? 0 : Math.max(0, nowClientMs - syncedClientMs);
  if (typeof job.elapsedMs === "number" && Number.isFinite(job.elapsedMs) && job.elapsedMs >= 0) {
    return Math.max(0, job.elapsedMs + delta);
  }
  const startedMs = new Date(job.startedAt).getTime();
  if (Number.isNaN(startedMs)) return 0;
  return Math.max(0, (frozen ? syncedClientMs : nowClientMs) - startedMs);
}

/** 將瀏覽器目前時間校準到伺服器時鐘，避免跨主機時鐘差造成歷史紀錄誤顯示「1 小時前」。 */
export function computeCalibratedNowMs(
  serverNowIso: string | undefined,
  syncedClientMs: number,
  nowClientMs: number,
): number {
  if (!serverNowIso) return nowClientMs;
  const serverMs = Date.parse(serverNowIso);
  if (Number.isNaN(serverMs)) return nowClientMs;
  return serverMs + Math.max(0, nowClientMs - syncedClientMs);
}

function fmtDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

type TestResult = {
  ok: boolean;
  ms: number;
  model: string;
  results: {
    title: string;
    keep: boolean;
    category: string;
    kind?: string;
    obtain?: string;
    quality?: number | null;
    reason: string;
  }[];
  error?: string;
};

type BackfillMode = "pending" | "recent" | "rejected";

export function AiPanel({
  data,
  sources,
  reload,
  onNotify,
  sourceName = (id: string) => id,
  onOpenItem,
}: {
  data: AiPayload | null;
  sources: Source[];
  reload: () => void;
  onNotify?: (msg: string) => void;
  sourceName?: (id: string) => string;
  onOpenItem?: (id: number) => void;
}) {
  const [form, setForm] = useState<AiSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [backfilling, setBackfilling] = useState(false);
  const [reclassifying, setReclassifying] = useState(false);
  const [deduping, setDeduping] = useState(false);
  const [dedupResult, setDedupResult] = useState<{ scanned: number; merged: number; clusters: number; skippedReason?: string } | null>(null);
  const [backfillMode, setBackfillMode] = useState<BackfillMode>("pending");
  const [backfillLimit, setBackfillLimit] = useState(200);
  const [backfill, setBackfill] = useState<{
    reviewed: number;
    rejected: number;
    skippedBlocked?: number;
    scanned: number;
    mode?: BackfillMode;
    error?: string;
  } | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showSamples, setShowSamples] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [liveStats, setLiveStats] = useState<AiStats | null>(null);
  const [liveSyncedAt, setLiveSyncedAt] = useState(() => Date.now());
  const [pollFailCount, setPollFailCount] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [sampleFilter, setSampleFilter] = useState<"all" | "kept" | "rejected">("all");
  const [sampleQuery, setSampleQuery] = useState("");
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<{ models: DiscoveredModel[]; error?: string } | null>(null);

  useEffect(() => {
    if (data?.settings && !form) setForm({ ...data.settings });
  }, [data, form]);

  useEffect(() => {
    if (data?.stats) {
      setLiveStats(data.stats);
      setLiveSyncedAt(Date.now());
      setPollFailCount(0);
    }
  }, [data?.stats]);

  useEffect(() => {
    if (!data?.settings) return;
    setForm((prev) =>
      prev
        ? {
            ...prev,
            enabled: data.settings.enabled,
            learnFromFeedback: data.settings.learnFromFeedback,
            preFilterEnabled: data.settings.preFilterEnabled,
            aiDedupEnabled: data.settings.aiDedupEnabled,
            aiDedupWindowHours: data.settings.aiDedupWindowHours,
            skipFreebieSources: data.settings.skipFreebieSources,
            sourceMode: data.settings.sourceMode,
            sourceIds: data.settings.sourceIds,
            customNoiseKeywords: data.settings.customNoiseKeywords,
          }
        : prev,
    );
  }, [
    data?.settings?.enabled,
    data?.settings?.learnFromFeedback,
    data?.settings?.preFilterEnabled,
    data?.settings?.aiDedupEnabled,
    data?.settings?.aiDedupWindowHours,
    data?.settings?.skipFreebieSources,
    data?.settings?.sourceMode,
    data?.settings?.sourceIds,
    data?.settings?.customNoiseKeywords,
  ]);

  const st = liveStats ?? data?.stats;
  const activeJobs = st?.telemetry?.active ?? [];
  const pollStale = pollFailCount >= 3;
  const isLiveActive = Boolean(backfilling || testing || st?.queue?.running || activeJobs.length > 0);

  // 有任务运行时 750ms 高频刷新进度与实时判定流；空闲时 5s 静默同步后台采集结果
  useEffect(() => {
    if (!data) return;
    let alive = true;
    const poll = async () => {
      try {
        const r = await fetch("/api/ai/live");
        if (!r.ok || !alive) {
          if (alive) setPollFailCount((n) => n + 1);
          return;
        }
        const j = (await r.json()) as { stats?: AiStats };
        if (j.stats && alive) {
          const now = Date.now();
          setLiveStats(j.stats);
          setLiveSyncedAt(now);
          setNowTick(now);
          setPollFailCount(0);
        }
      } catch {
        if (alive) setPollFailCount((n) => n + 1);
      }
    };
    if (isLiveActive) void poll();
    const timer = window.setInterval(() => void poll(), isLiveActive ? 750 : 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [Boolean(data), isLiveActive]);

  // 活动任务计时器：每秒平滑更新已运行秒数；轮询失联时冻结，避免过期进度条无限虚涨
  useEffect(() => {
    if (!isLiveActive || pollStale) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [isLiveActive, pollStale]);

  const recentFiltered = useMemo(() => {
    const list = st?.recent ?? [];
    const q = sampleQuery.trim().toLowerCase();
    return list.filter((r) => {
      if (sampleFilter === "kept" && !r.keep) return false;
      if (sampleFilter === "rejected" && r.keep !== false) return false;
      if (!q) return true;
      const src = r.sourceId ? sourceName(r.sourceId).toLowerCase() : "";
      return (
        r.title.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q) ||
        src.includes(q)
      );
    });
  }, [st?.recent, sampleFilter, sampleQuery, sourceName]);

  if (!data || !form || !st) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden /> {t("正在读取 AI 配置…")}
        </CardContent>
      </Card>
    );
  }

  const s = data.settings;
  const total = st.kept + st.rejected + st.pending;
  const keptPct = total ? Math.round((st.kept / total) * 100) : 0;
  const enabledSources = sources.filter((src) => src.enabled);

  async function save(patch: Partial<AiSettings>, toastText = t("AI 配置已保存")) {
    setSaving(true);
    try {
      const r = await fetch("/api/ai", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (r.ok) {
        const j = (await r.json()) as AiPayload;
        const saved = j.settings as unknown as Record<string, unknown>;
        setForm((prev) => {
          if (!prev) return { ...j.settings };
          const next: Record<string, unknown> = { ...prev };
          // 只回写本次 patch 提交的字段，其余未保存草稿（端点/模型/Key/提示词）保持用户输入。
          // 之前整块 setForm({ ...j.settings }) 会把草稿冲成服务端旧值——点任意一个自动保存开关就丢 Key。
          for (const key of Object.keys(patch)) {
            if (key in saved) next[key] = saved[key];
          }
          // 本次提交的明文 Key 已经落库：清空输入框，让 keyHint 占位提示接手
          if (typeof patch.apiKey === "string" && patch.apiKey.trim() && !patch.apiKey.startsWith("••••")) {
            next.apiKey = "";
          }
          return next as unknown as AiSettings;
        });
        reload();
        onNotify?.(toastText);
      } else {
        onNotify?.(t("保存失败"));
      }
    } finally {
      setSaving(false);
    }
  }

  async function fetchModels() {
    setDiscovering(true);
    setDiscovered({ models: [] });
    try {
      const r = await fetch("/api/ai/models", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          protocol: form?.protocol,
          baseUrl: form?.baseUrl ?? "",
          apiKey: (form?.apiKey ?? "").startsWith("••••") ? "" : (form?.apiKey ?? ""),
        }),
      });
      const j = (await r.json()) as { ok: boolean; models: DiscoveredModel[]; error?: string };
      setDiscovered({ models: j.models ?? [], error: j.ok ? undefined : (j.error ?? t("获取失败")) });
    } catch (err) {
      setDiscovered({ models: [], error: err instanceof Error ? err.message : String(err) });
    } finally {
      setDiscovering(false);
    }
  }

  async function runTest() {
    setTesting(true);
    setTest(null);
    try {
      const draft: Partial<AiSettings> = {
        protocol: form?.protocol,
        baseUrl: form?.baseUrl ?? "",
        model: form?.model ?? "",
        profile: form?.profile,
        reasoningLevel: form?.reasoningLevel ?? "",
        apiKey: (form?.apiKey ?? "").startsWith("••••") ? "" : (form?.apiKey ?? ""),
        timeoutSec: form?.timeoutSec,
        extraPrompt: form?.extraPrompt,
        systemPrompt: form?.systemPrompt,
        learnFromFeedback: form?.learnFromFeedback,
        feedbackLimit: form?.feedbackLimit,
      };
      const r = await fetch("/api/ai/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      setTest((await r.json()) as TestResult);
      // 不再 reload()：重新拉 /api/ai 只会把未保存的草稿覆盖成服务端旧值；
      // 测试不需要改配置，统计由 /api/ai/live 轮询（活动时 750ms）自行刷新。
    } finally {
      setTesting(false);
    }
  }

  async function runBackfill() {
    setBackfilling(true);
    setBackfill(null);
    try {
      const r = await fetch("/api/ai/backfill", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ limit: backfillLimit, mode: backfillMode }),
      });
      const j = (await r.json().catch(() => null)) as (typeof backfill & { alreadyRunning?: boolean }) | null;
      if (!r.ok) {
        const errMsg = j?.error ?? `HTTP ${r.status}`;
        setBackfill({ reviewed: 0, rejected: 0, scanned: 0, mode: backfillMode, error: errMsg });
        onNotify?.(errMsg);
        return;
      }
      if (j) setBackfill(j);
      reload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBackfill({ reviewed: 0, rejected: 0, scanned: 0, mode: backfillMode, error: msg });
    } finally {
      setBackfilling(false);
    }
  }

  async function runReclassify() {
    setReclassifying(true);
    try {
      const r = await fetch("/api/ai/reclassify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: "other" }),
      });
      const j = (await r.json()) as { scanned: number; updated: number; movedFromOther: number };
      reload();
      onNotify?.(t("已扫描 {n} 条「其它」，成功归类 {m} 条（零 Token）", { n: j.scanned, m: j.movedFromOther }));
    } finally {
      setReclassifying(false);
    }
  }

  async function runDedup() {
    setDeduping(true);
    setDedupResult(null);
    try {
      const r = await fetch("/api/ai/dedup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ limit: 80 }),
      });
      const j = (await r.json()) as { scanned: number; merged: number; clusters: number; skippedReason?: string };
      setDedupResult(j);
      reload();
      onNotify?.(
        j.skippedReason
          ? j.skippedReason
          : t("已比对 {n} 条，合并 {m} 条重复（当前共 {c} 个聚类）", { n: j.scanned, m: j.merged, c: j.clusters }),
      );
    } finally {
      setDeduping(false);
    }
  }

  const toggleSourceId = (id: string) => {
    const next = form.sourceIds.includes(id)
      ? form.sourceIds.filter((x) => x !== id)
      : [...form.sourceIds, id];
    setForm((prev) => (prev ? { ...prev, sourceIds: next } : prev));
    void save({ sourceIds: next });
  };

  const canTest = Boolean(s.localClaude || (form.baseUrl.trim() && form.model.trim()));

  return (
    <div className="flex flex-col gap-6">
      {/* 1. 状态与测试/补审工具 */}
      <Card>
        <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Bot className="size-4 text-muted-foreground" />
            <h2>{t("AI 语义审核引擎")}</h2>
            {s.ready ? (
              <Badge variant="deal">
                <CircleCheck /> {t("运行中")}
              </Badge>
            ) : (
              <Badge variant="code">
                <AlertTriangle /> {t("未启用")}
              </Badge>
            )}
            {st.queue && (
              <Badge variant="secondary" className="tabular-nums">
                {t("异步队列：")}{st.queue.queued}{t(" 待审")}{st.queue.running ? t("（运行中）") : ""}{t(" · 已处理 ")}{st.queue.processed}
                {st.queue.dropped > 0 ? t(" · 丢弃 {n}", { n: st.queue.dropped }) : ""}
              </Badge>
            )}
          </CardTitle>
          <CardDescription className="break-words">
            {s.baseUrl ? s.model + " @ " + s.baseUrl.replace(/^https?:\/\//, "") : t("还没有配置端点")}
            {s.localClaude ? t(" · 本机 Claude Code，不使用 API Key") : s.hasKey ? " · Key " + s.keyHint : t(" · 未设置 Key")}
            {t(" · 推送前等待/极速抢码时机请到「推送规则」设置")}
          </CardDescription>
          <CardAction className="max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-auto max-sm:justify-self-start">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={runTest}
              disabled={testing || !canTest}
              title={t("直接用下方表单的端点、模型与提示词草稿发起测试")}
            >
              {testing ? <Spinner aria-hidden /> : <FlaskConical />}
              {t("测试草稿配置")}
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {/* 补审 / 重审工具条 */}
          <Field orientation="responsive" className="rounded-lg border p-4">
            <FieldContent>
              <FieldTitle>{t("历史库补审 / 重审：")}</FieldTitle>
              <FieldDescription>{t("改完补充规则或提示词后，可立即拿历史条目复审验证")}</FieldDescription>
            </FieldContent>
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect
                size="sm"
                value={backfillMode}
                onChange={(e) => setBackfillMode(e.target.value as BackfillMode)}
              >
                <NativeSelectOption value="pending">{t("仅审未审条目 (pending)")}</NativeSelectOption>
                <NativeSelectOption value="recent">{t("重审近期已入库 (校准分类/评分)")}</NativeSelectOption>
                <NativeSelectOption value="rejected">{t("复核已被 AI 拦截 (防误杀)")}</NativeSelectOption>
              </NativeSelect>
              <NativeSelect
                size="sm"
                value={backfillLimit}
                onChange={(e) => setBackfillLimit(Number(e.target.value))}
                className="tabular-nums"
              >
                <NativeSelectOption value={50}>{t("50 条")}</NativeSelectOption>
                <NativeSelectOption value={200}>{t("200 条")}</NativeSelectOption>
                <NativeSelectOption value={500}>{t("500 条")}</NativeSelectOption>
              </NativeSelect>
              <Button
                type="button"
                size="sm"
                onClick={runBackfill}
                disabled={backfilling || !s.ready}
              >
                {backfilling ? <Spinner aria-hidden /> : <Sparkles />}
                {t("立即执行")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={runReclassify}
                disabled={reclassifying}
                title={t("补判未审条目、修硬矛盾（价格/撤销/交易），不改动 AI 已判的语义结论")}
              >
                {reclassifying ? <Spinner aria-hidden /> : null}
                {t("重整分类 (0 Token)")}
              </Button>
            </div>
          </Field>

          {test && (
            <Alert variant={test.ok ? "default" : "destructive"}>
              {test.ok ? <CircleCheck /> : <CircleX />}
              <AlertTitle className="line-clamp-none">
                {test.ok ? t("连通正常") : t("调用失败")} · {test.model} · {test.ms} ms
              </AlertTitle>
              <AlertDescription className="w-full">
                {test.error && <p className="break-words">{test.error}</p>}
                {test.results.length > 0 && (
                  <ul className="flex w-full flex-col divide-y">
                    {test.results.map((r) => (
                      <li key={r.title} className="flex flex-wrap items-center gap-2 py-2">
                        {r.keep ? <Check className="size-4 shrink-0 text-deal" /> : <CircleX className="size-4 shrink-0 text-alert" />}
                        <span className="min-w-0 flex-1 truncate font-medium text-foreground">{r.title}</span>
                        {r.kind && r.kind !== "noise" && (
                          <Badge variant="brand">{t(KIND_LABEL[r.kind] ?? r.kind)}</Badge>
                        )}
                        <Badge variant="secondary">{t(categoryLabel(r.category))}</Badge>
                        {r.obtain && (
                          <Badge variant="secondary">{t(OBTAIN_LABEL[r.obtain] ?? r.obtain)}</Badge>
                        )}
                        {typeof r.quality === "number" && (
                          <Badge variant="brand" className="tabular-nums">★{r.quality}</Badge>
                        )}
                        <span className="shrink-0 text-muted-foreground">{r.reason}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </AlertDescription>
            </Alert>
          )}

          {backfill && (
            <Alert variant={backfill.error ? "destructive" : "default"}>
              <Sparkles />
              <AlertDescription className="block">
                {t("执行完成（")}{backfill.mode ?? "pending"}{t("）：扫描 ")}{backfill.scanned}{t(" 条，判定 ")}{backfill.reviewed}{t(" 条（通过")}{" "}
                {backfill.reviewed - backfill.rejected}{t(" / 拦掉 ")}{backfill.rejected}{t("）")}
                {backfill.skippedBlocked ? (
                  <span>
                    {" "}
                    {t("· 已跳过 ")}{backfill.skippedBlocked}{t(" 条命中全局屏蔽词（省额度）")}
                  </span>
                ) : null}
                {backfill.reviewed === 0 && (backfill.skippedBlocked ?? 0) > 0 && !backfill.error ? (
                  <span className="ml-1">{t("— 当前没有未被屏蔽的待审条目")}</span>
                ) : null}
                {backfill.error && <span className="text-destructive"> · {backfill.error}</span>}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* 2. 实时审核台与执行流水 */}
      <Card>
        <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
          <CardTitle className="flex items-center gap-2">
            {isLiveActive ? (
              <span className="relative flex size-2.5 items-center justify-center">
                <span className="ai-pulse-ring absolute inline-flex size-full rounded-full bg-primary" />
                <span className="relative inline-flex size-2 rounded-full bg-primary" />
              </span>
            ) : (
              <span className="inline-flex size-2 rounded-full bg-deal" />
            )}
            <h3>{isLiveActive ? t("AI 实时审核进行中") : t("AI 执行监控")}</h3>
          </CardTitle>
          <CardDescription>
            {pollStale
              ? t("实时同步中断，进度已暂停更新")
              : isLiveActive
                ? t("每完成一批请求自动刷新结论与进度")
                : st.telemetry?.history?.length
                  ? t("最近记录 {n} 轮执行", { n: st.telemetry.history.length })
                  : t("等待下次采集或手动补审触发")}
          </CardDescription>
          {(st.telemetry?.history?.length ?? 0) > 0 && (
            <CardAction className="max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-auto max-sm:justify-self-start">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowHistory((v) => !v)}
                aria-expanded={showHistory}
              >
                {showHistory ? <ChevronUp /> : <ChevronDown />}
                {showHistory ? t("收起全部流水") : t("最近执行流水 ({n})", { n: st.telemetry?.history?.length ?? 0 })}
              </Button>
            </CardAction>
          )}
        </CardHeader>

        {(activeJobs.length > 0 || (st.telemetry?.history?.length ?? 0) > 0) && (
          <CardContent className="flex flex-col gap-4">
            {activeJobs.map((job) => {
              const pct = job.total > 0 ? Math.min(100, Math.round(((job.done + job.failed) / job.total) * 100)) : 0;
              const elapsed = computeJobElapsedMs(job, liveSyncedAt, nowTick, pollStale);
              const meta = stageMeta(job.stage);
              return (
                <div key={job.id} className="ai-enter flex flex-col gap-3 rounded-lg border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                      <span className="text-sm font-medium">
                        {job.sourceId ? `${sourceName(job.sourceId)} · ${job.label.replace(job.sourceId + " · ", "")}` : job.label}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">{job.model}</span>
                    </div>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
                      <span>
                        {t("第 ")}{Math.min(job.completedBatches + 1, job.totalBatches)}/{job.totalBatches}{t(" 批")}
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5" /> {fmtDuration(elapsed)}
                      </span>
                    </div>
                  </div>

                  <Progress value={Math.max(6, pct)} />

                  <div className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
                    <span>
                      {t("进度 ")}{job.done}/{job.total}{t("（")}{pct}%{t("）")}
                    </span>
                    <Badge variant="deal">{t("通过 ")}{job.kept}</Badge>
                    <Badge variant="alert">{t("拦截 ")}{job.rejected}</Badge>
                    {job.failed > 0 && <Badge variant="code">{t("失败 ")}{job.failed}</Badge>}
                  </div>

                  {job.recentEvents.length > 0 && (
                    <div className="flex flex-col gap-2 border-t pt-3">
                      <div className="text-xs font-medium text-muted-foreground">{t("刚落库的判定")}</div>
                      <ul className="divide-y rounded-lg border">
                        {job.recentEvents.slice(0, 4).map((ev, idx) => (
                          <li key={ev.title + idx} className="ai-enter flex items-center gap-2 px-3 py-2 text-sm">
                            {ev.keep ? <Check className="size-4 shrink-0 text-deal" /> : <CircleX className="size-4 shrink-0 text-alert" />}
                            <span className="min-w-0 flex-1 truncate font-medium">{ev.title}</span>
                            {typeof ev.quality === "number" && (
                              <Badge variant="brand" className="tabular-nums">★{ev.quality}</Badge>
                            )}
                            <span className="max-w-56 shrink-0 truncate text-xs text-muted-foreground">{ev.reason}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })}

            {(st.telemetry?.history?.length ?? 0) > 0 && (
              <div className="rounded-lg border">
                <Table>
                  <TableBody>
                    {(st.telemetry?.history ?? []).slice(0, showHistory ? 25 : 4).map((run) => {
                      const meta = stageMeta(run.stage);
                      const calibratedNow = computeCalibratedNowMs(st.telemetry?.serverNow, liveSyncedAt, nowTick);
                      const passRatio = run.reviewed > 0 ? Math.round((run.kept / run.reviewed) * 100) : 0;
                      return (
                        <TableRow key={run.id}>
                          <TableCell className="w-0">
                            <Badge variant={meta.variant}>{meta.label}</Badge>
                          </TableCell>
                          <TableCell className="max-w-64 truncate font-medium">
                            {run.sourceId ? sourceName(run.sourceId) : run.label}
                          </TableCell>
                          <TableCell className="w-0">
                            <div className="flex items-center gap-3">
                              <Progress
                                value={passRatio}
                                className="w-16"
                                title={t("留存 {n} / 拦截 {m}", { n: run.kept, m: run.rejected })}
                              />
                              <span className="tabular-nums">
                                {run.reviewed}{t(" 条（")}<span className="text-deal">{run.kept}</span>/<span className="text-muted-foreground">{run.rejected}</span>{t("）")}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="w-0 text-muted-foreground tabular-nums">
                            {run.skippedBlocked ? <>{t("屏蔽跳过 ")}{run.skippedBlocked}</> : null}
                          </TableCell>
                          <TableCell className="w-0">
                            {run.error ? (
                              <Badge variant="alert" className="block max-w-48 truncate" title={run.error}>
                                {run.error}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground tabular-nums">
                                {fmtDuration(run.durationMs)}
                                {run.ttfbAvgMs !== null ? t(" · 首字 {n}ms", { n: run.ttfbAvgMs }) : ""}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="w-0 text-right text-muted-foreground">{timeAgo(run.finishedAt, calibratedNow)}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        )}
      </Card>

      {/* 3. 判定分布 */}
      <Card>
        <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
          <CardTitle className="flex items-center gap-2">
            <Activity className="size-4 text-muted-foreground" />
            <h3>{t("判定分布")}</h3>
          </CardTitle>
          <CardDescription>
            {t("共 {n} 条待/已审活跃条目", { n: total })}
            {(st.blockedSkipped ?? 0) > 0 && (
              <>
                {" · "}
                {t("另有 ")}<span className="font-medium text-foreground tabular-nums">{st.blockedSkipped}</span>{t(" 条命中全局屏蔽词，已免送 AI 省额度")}
              </>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Progress value={keptPct} />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { value: st.kept, label: t("判定有效"), cls: "text-deal" },
              { value: st.rejected, label: t("判定噪音"), cls: "" },
              { value: st.pending, label: t("真正待送审"), cls: "" },
              { value: st.blockedSkipped ?? 0, label: t("屏蔽词跳过（省额度）"), cls: "text-muted-foreground" },
            ].map((stat) => (
              <div key={stat.label} className="flex flex-col gap-1 rounded-lg border p-4">
                <div className="text-sm text-muted-foreground">{stat.label}</div>
                <div className={"text-2xl font-semibold tabular-nums " + stat.cls}>{stat.value}</div>
              </div>
            ))}
          </div>
          {st.byCategory.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {st.byCategory.map((c) => (
                <Badge key={c.category} variant="secondary">
                  {t(categoryLabel(c.category))} <span className="tabular-nums">{c.n}</span>
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. 第一道规则初筛与送审范围控制 */}
      <Card>
        <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
          <CardTitle className="flex items-center gap-2">
            <Filter className="size-4 text-muted-foreground" />
            <h3>{t("规则初筛与送审范围（省额度 · 提速度）")}</h3>
          </CardTitle>
          <CardDescription>{t("采集入库后，先过规则初筛再决定是否送入 AI")}</CardDescription>
        </CardHeader>

        <CardContent>
          <FieldGroup className="gap-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <SwitchRow
                label={t("启用入口噪音预拦截（规则初筛）")}
                hint={t("自动跳过求助/问价/游戏更新补丁等明显非福利帖，不送 AI 也不主动直推")}
                value={form.preFilterEnabled}
                onChange={(v) => {
                  setForm((prev) => (prev ? { ...prev, preFilterEnabled: v } : prev));
                  void save({ preFilterEnabled: v }, v ? t("已开启规则初筛") : t("已关闭规则初筛（全量直通 AI）"));
                }}
              />
              <SwitchRow
                label={t("纯白嫖专源免送 AI 直通")}
                hint={t("Epic/Steam/GamerPower/CheapShark/ITAD/SharewareOnSale 等纯白嫖源直接判真福利省额度")}
                value={form.skipFreebieSources}
                onChange={(v) => {
                  setForm((prev) => (prev ? { ...prev, skipFreebieSources: v } : prev));
                  void save({ skipFreebieSources: v }, v ? t("纯白嫖专源已设为免审直通") : t("纯白嫖专源已恢复送 AI"));
                }}
              />
            </div>

            <div className="flex flex-col gap-4 rounded-lg border p-4">
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="ai-dedup-switch">{t("AI 语义去重（自动）")}</FieldLabel>
                  <FieldDescription>
{t("开启后全自动运行：入库审核通过时比对一次，Telegram 推送前再比对一次。同一活动/事件即使各家措辞完全不同，也只保留 1 条、只推 1 次。")}
                    {st?.dedup ? t(" 已合并 {n} 条、{c} 个聚类。", { n: st.dedup.mergedItems, c: st.dedup.clusterCount }) : ""}
                    {st?.dedup?.degraded && st.dedup.degraded.count > 0
                      ? t(" ⚠ 已降级 {n} 次（最近：{reason}），期间仅规则去重生效。", { n: st.dedup.degraded.count, reason: st.dedup.degraded.lastReason ?? t("未知") })
                      : ""}
                  </FieldDescription>
                </FieldContent>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={"text-sm " + (form.aiDedupEnabled ? "text-deal" : "text-muted-foreground")}>{form.aiDedupEnabled ? t("已开启") : t("已关闭")}</span>
                  <Switch
                    id="ai-dedup-switch"
                    checked={form.aiDedupEnabled}
                    aria-label={t("AI 语义去重（自动）")}
                    onCheckedChange={(next) => {
                      setForm((prev) => (prev ? { ...prev, aiDedupEnabled: next } : prev));
                      void save({ aiDedupEnabled: next }, next ? t("已开启 AI 语义去重") : t("已关闭 AI 语义去重"));
                    }}
                  />
                </div>
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm">
                  {t("对比窗口")}
                  <Input
                    type="number"
                    min={6}
                    max={168}
                    value={form.aiDedupWindowHours}
                    onChange={(e) => setForm((prev) => (prev ? { ...prev, aiDedupWindowHours: Number(e.target.value) } : prev))}
                    onBlur={() => void save({ aiDedupWindowHours: form.aiDedupWindowHours })}
                    className="w-20 tabular-nums"
                  />
                  {t("小时")}
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void runDedup()}
                  disabled={deduping || !s.ready}
                  title={t("对近 N 小时已入库条目跑一次语义聚类，历史重复也会被折叠")}
                >
                  {deduping ? <Spinner aria-hidden /> : <Zap />}
                  {t("立即聚类去重")}
                </Button>
              </div>
              {dedupResult && (
                <p className="text-sm text-muted-foreground">
                  {dedupResult.skippedReason
                    ? dedupResult.skippedReason
                    : t("已比对 {n} 条，合并 {m} 条重复，当前共 {c} 个聚类。", { n: dedupResult.scanned, m: dedupResult.merged, c: dedupResult.clusters })}
                </p>
              )}
            </div>

            <Alert role="note">
              <Info />
              <AlertDescription className="block">
                {t("自定义拦截词已与「")}<span className="font-medium text-foreground">{t("订阅与屏蔽")}</span>{t("」合并为统一规则：命中全局屏蔽词或正则的条目，同样会在入库送 AI 前直接跳过、节省审核额度。")}
              </AlertDescription>
            </Alert>

            <Field>
              <FieldLabel>{t("送审数据源范围")}</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                value={form.sourceMode}
                onValueChange={(value) => {
                  // 再点一次已选项会传空串：忽略，保持单选必有一项。
                  if (!value) return;
                  const key = value as AiSourceMode;
                  setForm((prev) => (prev ? { ...prev, sourceMode: key } : prev));
                  void save({ sourceMode: key });
                }}
                className="w-fit"
              >
                {[
                  { key: "all" as AiSourceMode, label: t("全部启用源") },
                  { key: "exclude" as AiSourceMode, label: t("排除指定源") },
                  { key: "only" as AiSourceMode, label: t("仅审指定源") },
                ].map((m) => (
                  <ToggleGroupItem key={m.key} value={m.key} className="px-3">
                    {m.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {form.sourceMode !== "all" && (
                <div className="flex max-h-44 flex-wrap gap-2 overflow-auto rounded-lg border p-3">
                  {enabledSources.map((src) => {
                    const active = form.sourceIds.includes(src.id);
                    return (
                      <Toggle
                        key={src.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        pressed={active}
                        onPressedChange={() => toggleSourceId(src.id)}
                        className="min-w-0"
                      >
                        {active && <Check />}
                        {src.name}
                      </Toggle>
                    );
                  })}
                </div>
              )}
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      {/* 4. 模型连接、性能并发与提示词自定义 */}
      <Card>
        <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
          <CardTitle>
            <h3>{t("模型连接、并发性能与审核口径")}</h3>
          </CardTitle>
          <CardAction className="max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-auto max-sm:justify-self-start">
            <Field orientation="horizontal" className="w-auto">
              <Checkbox
                id="ai-enabled"
                checked={form.enabled}
                onCheckedChange={(v) => {
                  const checked = v === true;
                  setForm((prev) => (prev ? { ...prev, enabled: checked } : prev));
                  void save({ enabled: checked }, checked ? t("已启用 AI 语义审核") : t("已关闭 AI 语义审核"));
                }}
              />
              <FieldLabel htmlFor="ai-enabled">{t("启用 AI 语义审核")}</FieldLabel>
            </Field>
          </CardAction>
        </CardHeader>

        <CardContent>
          <FieldGroup className="gap-6">
            {s.localClaude && (s.localModes ?? []).length > 1 && (
              <Field className="gap-2">
                <FieldLabel>{t("用哪个 Claude")}</FieldLabel>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  value={s.localMode ?? ""}
                  onValueChange={(mode) => {
                    if (!mode || mode === s.localMode) return;
                    void fetch("/api/plus/ai-mode", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode }) })
                      .then(async (res) => {
                        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? t("切换失败"));
                        toast(t("已切换"));
                        reload();
                      })
                      .catch((err: unknown) => toast(err instanceof Error ? err.message : t("切换失败")));
                  }}
                  className="w-fit"
                >
                  <ToggleGroupItem value="bridge">{t("命令行的订阅（实时）")}</ToggleGroupItem>
                  <ToggleGroupItem value="pull">{t("Claude 应用的订阅（定时）")}</ToggleGroupItem>
                </ToggleGroup>
                <FieldDescription>{t("两种用的是两个不同的登录。实时：新内容一入库就审；定时：由 Claude 应用里的定时任务分批来取，站点自己不调用 AI。切换立即生效。")}</FieldDescription>
              </Field>
            )}
            {s.localClaude && s.localMode === "pull" && (
              <Field className="gap-2">
                <FieldLabel>{t("审核模型")}</FieldLabel>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  value={s.localReviewModel || "auto"}
                  onValueChange={(value) => {
                    if (!value) return;
                    const model = value === "auto" ? "" : value;
                    if (model === (s.localReviewModel ?? "")) return;
                    void fetch("/api/plus/ai-review-model", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model }) })
                      .then(async (res) => {
                        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? t("切换失败"));
                        toast(t("已切换，下一次定时任务运行时生效"));
                        reload();
                      })
                      .catch((err: unknown) => toast(err instanceof Error ? err.message : t("切换失败")));
                  }}
                  className="w-fit"
                >
                  {(s.localReviewModels ?? []).map((model) => <ToggleGroupItem key={model || "auto"} value={model || "auto"}>{model || t("跟随任务")}</ToggleGroupItem>)}
                </ToggleGroup>
                <FieldDescription>{t("定时任务会把每一批判定交给这个模型去做。haiku 最快最省额度，sonnet 更稳，opus 最强也最费；「跟随任务」是不指定，用定时任务在 Claude 应用里设的模型。")}</FieldDescription>
              </Field>
            )}
            {s.localClaude && s.localMode === "pull" && (
              <Alert>
                <Bot />
                <AlertTitle>{t("由 Claude 应用的定时任务审核")}</AlertTitle>
                <AlertDescription>
                  {t("站点不调用 AI，也不使用任何 API Key。应用里的定时任务 radar-review 每次运行会取走待审条目并写回判定。")}
                  {" "}
                  {t("最近 {h} 小时内还有 {n} 条待审。", { h: s.localReview?.windowHours ?? 48, n: s.localReview?.pending ?? 0 })}
                  {" "}
                  {s.localReview?.last
                    ? t("上次写回：{time}，{saved} 条（拒绝 {rejected} 条）。", { time: new Date(s.localReview.last.at).toLocaleString("zh-CN", { hour12: false }), saved: s.localReview.last.saved, rejected: s.localReview.last.rejected })
                    : t("还没有写回过。")}
                </AlertDescription>
              </Alert>
            )}
            {s.localClaude && s.localMode !== "pull" && (
              <Alert>
                <Bot />
                <AlertTitle>{t("正在使用本机的 Claude Code")}</AlertTitle>
                <AlertDescription>{t("AI 请求经本机的桥接程序交给已登录的 Claude Code，不使用也不保存任何 API Key。模型在下面切换；每次调用约 10 到 30 秒，会消耗你的 Claude 额度。")}</AlertDescription>
              </Alert>
            )}
            {s.localClaude && s.localMode !== "pull" && (
              <Field className="gap-2">
                <FieldLabel>{t("模型")}</FieldLabel>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  value={form.model}
                  onValueChange={(model) => { if (model) setForm((prev) => (prev ? { ...prev, model } : prev)); }}
                  className="w-fit"
                >
                  {(s.localModels ?? []).map((model) => <ToggleGroupItem key={model} value={model}>{model}</ToggleGroupItem>)}
                </ToggleGroup>
                <FieldDescription>{t("haiku 最快最省额度，sonnet 判定更稳，opus 最强但最慢最费额度。选好后点下方「保存配置」生效。")}</FieldDescription>
              </Field>
            )}
            <div className={s.localClaude ? "hidden" : "grid gap-4 sm:grid-cols-2"}>
              <Field className="gap-2">
                <FieldLabel htmlFor="ai-base-url" className="min-h-8 items-center">{t("API 端点")}</FieldLabel>
                <Input
                  id="ai-base-url"
                  value={form.baseUrl}
                  onChange={(e) => setForm((prev) => (prev ? { ...prev, baseUrl: e.target.value } : prev))}
                  placeholder="https://api.openai.com/v1"
                  className="font-mono"
                />
              </Field>
              <Field className="min-w-0 gap-2">
                <div className="flex min-h-8 items-center justify-between gap-2">
                  <FieldLabel htmlFor="ai-model-name" className="truncate">
                    {t("模型名")}
                  </FieldLabel>
                  {/* 没有端点就没有可探测的目标：服务端会回 400，这里先挡住省一次空往返。 */}
                  <FetchModelsButton busy={discovering} disabled={!form.baseUrl.trim()} onClick={() => void fetchModels()} />
                </div>
                <Input
                  id="ai-model-name"
                  value={form.model}
                  onChange={(e) => setForm((prev) => (prev ? { ...prev, model: e.target.value } : prev))}
                  placeholder="mercury-3"
                  className="font-mono"
                />
                {discovered && (
                  <ModelPicker
                    models={discovered.models}
                    busy={discovering}
                    error={discovered.error}
                    onClose={() => setDiscovered(null)}
                    onPick={(m) => {
                      // 探测回来的档案是该模型的完整真相：整体替换而不是合并。
                      // 合并会把上一个模型手填的容量带过来，用户看到的是旧模型的数字。
                      setForm((prev) => {
                        if (!prev) return prev;
                        const profile = m.profile;
                        // 换模型后原来的档位可能已经不存在，悬空值会被服务端静默丢弃，这里一并清掉。
                        const stillThere = (profile.reasoningEfforts ?? []).some((r) => r.level === (prev.reasoningLevel ?? ""));
                        return { ...prev, model: m.id, profile, reasoningLevel: stillThere ? prev.reasoningLevel : "" };
                      });
                      setDiscovered(null);
                    }}
                  />
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="ai-api-key">
                  API Key {s.hasKey && <span className="font-normal text-muted-foreground">{t("（当前 ")}{s.keyHint}{t("）")}</span>}
                </FieldLabel>
                <Input
                  id="ai-api-key"
                  type="password"
                  value={(form.apiKey ?? "").startsWith("••••") ? "" : (form.apiKey ?? "")}
                  onChange={(e) => setForm((prev) => (prev ? { ...prev, apiKey: e.target.value } : prev))}
                  placeholder={s.hasKey ? t("已配置，留空保持不变") : "sk-..."}
                  className="font-mono"
                />
              </Field>
              <AiProtocolField value={form.protocol} onChange={(protocol) => setForm((prev) => (prev ? { ...prev, protocol } : prev))} />
            </div>

            {/* 模型档案：容量、视觉与思考档位；探测后会预填，也能手改 */}
            {!s.localClaude && <ModelProfileFields
              profile={form.profile ?? {}}
              reasoningLevel={form.reasoningLevel ?? ""}
              // 函数式更新：同一事件里 profile 与 reasoningLevel 可能各改一次，
              // 旧写法 setForm({ ...form }) 会让后一次把前一次的结果整体覆盖掉。
              onReasoningLevel={(reasoningLevel) => setForm((prev) => (prev ? { ...prev, reasoningLevel } : prev))}
              onChange={(profile) => setForm((prev) => (prev ? { ...prev, profile } : prev))}
              showThinking={form.protocol === "anthropic"}
            />}

            <FieldSeparator />

            {/* 性能参数 */}
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {([
                  { key: "maxItems", label: t("单次调用上限 (20~500)"), min: 20, max: 500, step: 10 },
                  { key: "batchSize", label: t("每批条数 (2~20)"), min: 2, max: 20 },
                  { key: "concurrency", label: t("并发批数 (1~8)"), min: 1, max: 8 },
                  { key: "timeoutSec", label: t("单批超时秒数 (5~60)"), min: 5, max: 60 },
                ] as const).map((f) => (
                  <Field key={f.key}>
                    <FieldLabel htmlFor={`ai-${f.key}`}>{f.label}</FieldLabel>
                    <Input
                      id={`ai-${f.key}`}
                      type="number"
                      min={f.min}
                      max={f.max}
                      step={"step" in f ? f.step : undefined}
                      value={form[f.key]}
                      onChange={(e) => setForm((prev) => (prev ? { ...prev, [f.key]: Number(e.target.value) } : prev))}
                      className="tabular-nums"
                    />
                  </Field>
                ))}
              </div>

              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("当前分波节奏：每次 HTTP 请求打包 ")}<span className="font-medium text-foreground tabular-nums">{form.batchSize}</span>{t(" 条 ×")}{" "}
                <span className="font-medium text-foreground tabular-nums">{form.concurrency}</span>{t(" 并发 = 每波")}{" "}
                <span className="font-medium text-foreground tabular-nums">{form.batchSize * form.concurrency}</span>{t(" 条 · 采集后先同步审核前")}{" "}
                <span className="font-medium text-foreground tabular-nums">{s.syncPrePushLimit ?? 20}</span>{t(" 条再推（可在「推送规则」调整），超出部分进异步队列每波最多")}{" "}
                <span className="font-medium text-foreground tabular-nums">{Math.min(Math.max(form.batchSize * form.concurrency, 12), 48)}</span>{t(" 条 · 上方「单次调用上限」仅限制直接批调用，「历史补审 50/200/500」则由右侧下拉单独控制。")}
              </p>
            </div>

            <FieldSeparator />

            {/* 偏好自适应 */}
            <div className="flex flex-col gap-4 rounded-lg border p-4">
              <Field orientation="responsive">
                <FieldContent>
                  <FieldTitle>{t("从收藏与关闭自动学习偏好")}</FieldTitle>
                  <FieldDescription>
                    {t("自动提取最近收藏（正样本 ")}{data.feedback?.positive ?? 0}{t(" 条）与手动关闭（负样本 ")}{data.feedback?.negative ?? 0}{t(" 条）作为审核参考")}
                  </FieldDescription>
                </FieldContent>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    {t("各取最近")}
                    <Input
                      type="number"
                      min={1}
                      max={15}
                      value={form.feedbackLimit}
                      onChange={(e) => setForm((prev) => (prev ? { ...prev, feedbackLimit: Number(e.target.value) } : prev))}
                      className="w-20 tabular-nums"
                    />
                    {t("条")}
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowSamples((v) => !v)}
                    aria-expanded={showSamples}
                  >
                    {showSamples ? <ChevronUp /> : <ChevronDown />}{t(" 查看样本")}
                  </Button>
                  <Toggle
                    type="button"
                    variant="outline"
                    size="sm"
                    pressed={form.learnFromFeedback}
                    onPressedChange={(next) => {
                      setForm((prev) => (prev ? { ...prev, learnFromFeedback: next } : prev));
                      void save({ learnFromFeedback: next }, next ? t("已开启偏好自适应") : t("已关闭偏好自适应"));
                    }}
                    className="px-3"
                  >
                    {form.learnFromFeedback && <Check />}
                    {form.learnFromFeedback ? t("自动学习中") : t("已关闭")}
                  </Toggle>
                </div>
              </Field>

              {showSamples && (
                <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <div className="text-sm font-medium text-deal">{t("注入的正样本（最近收藏）")}</div>
                    <ul className="flex flex-col gap-1 text-sm">
                      {(data.feedback?.positiveSamples ?? []).map((sample, idx) => (
                        <li key={idx} className="truncate">
                          · {sample}
                        </li>
                      ))}
                      {!(data.feedback?.positiveSamples?.length) && <li className="text-muted-foreground">{t("暂无收藏样本")}</li>}
                    </ul>
                  </div>
                  <div className="flex flex-col gap-2">
                    <div className="text-sm font-medium text-alert">{t("注入的负样本（最近关闭）")}</div>
                    <ul className="flex flex-col gap-1 text-sm">
                      {(data.feedback?.negativeSamples ?? []).map((sample, idx) => (
                        <li key={idx} className="truncate">
                          · {sample}
                        </li>
                      ))}
                      {!(data.feedback?.negativeSamples?.length) && <li className="text-muted-foreground">{t("暂无关闭样本")}</li>}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            {/* 补充审核规则（推荐） */}
            <Field>
              <FieldLabel htmlFor="ai-extra-prompt">
                {t("补充审核规则（推荐 · 自动追加在系统默认口径后，不破坏 JSON 格式）")}
              </FieldLabel>
              <Textarea
                id="ai-extra-prompt"
                value={form.extraPrompt}
                onChange={(e) => setForm((prev) => (prev ? { ...prev, extraPrompt: e.target.value } : prev))}
                rows={3}
                placeholder={t("例如：1. 需要企业认证/营业执照的活动判 keep=false；2. 开源免费 AI 接口/白嫖算力券优先给 quality=5...")}
                className="field-sizing-fixed"
              />
              <FieldDescription>{t("可随时追加偏好，如「需要绑信用卡的判 false」「AI 模型免费额度一律留」")}</FieldDescription>
            </Field>

            {showPrompt && (
              <Field>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <FieldLabel htmlFor="ai-system-prompt">
                    {t("完整系统主提示词")}
                    {s.promptIsDefault ? (
                      <span className="font-normal text-muted-foreground">{t("（当前使用内置默认，留空可随时吃满版本更新）")}</span>
                    ) : (
                      <span className="font-normal text-primary">{t("（已完全自定义覆盖）")}</span>
                    )}
                  </FieldLabel>
                  {!s.promptIsDefault && (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() => {
                        setForm((prev) => (prev ? { ...prev, systemPrompt: "" } : prev));
                        void save({ systemPrompt: "" }, t("已恢复内置主提示词"));
                      }}
                    >
                      {t("恢复默认主提示词")}
                    </Button>
                  )}
                </div>
                <Textarea
                  id="ai-system-prompt"
                  value={form.systemPrompt || (s.promptIsDefault ? s.defaultPrompt : "")}
                  onChange={(e) => setForm((prev) => (prev ? { ...prev, systemPrompt: e.target.value } : prev))}
                  rows={11}
                  className="field-sizing-fixed font-mono"
                />
              </Field>
            )}
          </FieldGroup>
        </CardContent>

        <CardFooter className="flex-wrap gap-2 border-t">
          <Button
            type="button"
            onClick={() =>
              save({
                enabled: form.enabled,
                protocol: form.protocol,
                baseUrl: form.baseUrl,
                model: form.model,
                profile: form.profile,
                reasoningLevel: form.reasoningLevel ?? "",
                apiKey: (form.apiKey ?? "").startsWith("••••") ? "" : (form.apiKey ?? ""),
                maxItems: form.maxItems,
                batchSize: form.batchSize,
                concurrency: form.concurrency,
                timeoutSec: form.timeoutSec,
                feedbackLimit: form.feedbackLimit,
                extraPrompt: form.extraPrompt,
                systemPrompt: form.systemPrompt,
              })
            }
            disabled={saving}
          >
            {saving ? <Spinner aria-hidden /> : <Save />}
            {t("保存配置")}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowPrompt((v) => !v)}
            aria-expanded={showPrompt}
          >
            <Zap />
            {showPrompt ? t("收起完整主提示词") : t("高级：自定义完整主提示词")}
          </Button>
          <Button type="button" variant="ghost" onClick={reload}>
            <RefreshCw />{t(" 刷新")}
          </Button>
        </CardFooter>
      </Card>

      {/* 5. 最近判定样本 */}
      <Card>
        <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
          <CardTitle>
            <h3>{t("最近判定样本")}</h3>
          </CardTitle>
          <CardDescription>{t("按实际 AI 判定时间倒序，展示最近 {n} 条", { n: st.recent.length })}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={sampleFilter}
              onValueChange={(value) => {
                // 再点已选项会传空串：忽略，保持必有一项被选中。
                if (value) setSampleFilter(value as typeof sampleFilter);
              }}
            >
              {[
                { key: "all" as const, label: t("全部 {n}", { n: st.recent.length }) },
                { key: "kept" as const, label: t("通过 {n}", { n: st.recent.filter((r) => r.keep).length }) },
                { key: "rejected" as const, label: t("拦截 {n}", { n: st.recent.filter((r) => r.keep === false).length }) },
              ].map((tabItem) => (
                <ToggleGroupItem key={tabItem.key} value={tabItem.key} className="px-3 tabular-nums">
                  {tabItem.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={sampleQuery}
                onChange={(e) => setSampleQuery(e.target.value)}
                placeholder={t("搜标题 / 理由 / 来源")}
                className="pl-9"
              />
            </div>
          </div>

          {recentFiltered.length > 0 ? (
            <ul className="divide-y rounded-lg border">
              {recentFiltered.map((r) => (
                <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                  {r.keep ? <Check className="mt-0.5 size-4 shrink-0 text-deal" /> : <CircleX className="mt-0.5 size-4 shrink-0 text-alert" />}
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex items-baseline justify-between gap-2">
                      {onOpenItem ? (
                        <Button
                          type="button"
                          variant="link"
                          onClick={() => onOpenItem(r.id)}
                          className="group h-auto min-w-0 flex-1 justify-start p-0 text-left text-foreground has-[>svg]:p-0"
                        >
                          <span className="truncate">{r.title}</span>
                          <ExternalLink className="size-3.5 opacity-0 transition-opacity group-hover:opacity-70" />
                        </Button>
                      ) : (
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.title}</span>
                      )}
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {r.reviewedAt ? timeAgo(r.reviewedAt) : ""}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {r.sourceId && <Badge variant="secondary">{sourceName(r.sourceId)}</Badge>}
                      {r.kind && r.kind !== "noise" && (
                        <Badge variant="brand">{t(KIND_LABEL[r.kind] ?? r.kind)}</Badge>
                      )}
                      {r.category && (
                        <Badge variant="secondary">{t(categoryLabel(r.category))}</Badge>
                      )}
                      {r.obtain && r.obtain !== "free" && (
                        <Badge variant="code">{t(OBTAIN_LABEL[r.obtain] ?? r.obtain)}</Badge>
                      )}
                      {typeof r.quality === "number" && (
                        <Badge variant="brand" className="tabular-nums">★{r.quality}</Badge>
                      )}
                      <span className="text-muted-foreground tabular-nums">{Math.round(r.score)}{t(" 分")}</span>
                      {r.reason && (
                        <span className={r.keep ? "text-muted-foreground" : "text-destructive"}>
                          · {r.reason}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty className="border">
              <EmptyHeader>
                <EmptyDescription>{st.recent.length ? t("没有匹配的样本") : t("还没有判定记录")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
