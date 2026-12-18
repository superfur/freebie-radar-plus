import { useEffect, useId, useState, type ReactNode } from "react";
import {
  AlertCircle,
  BellRing,
  Bot,
  Check,
  Clock,
  Eye,
  Filter,
  Languages,
  ListOrdered,
  Moon,
  RotateCcw,
  Route,
  Send,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import {
  CATEGORY_DESC,
  CATEGORY_GROUPS,
  CATEGORY_LABEL,
  categoriesForPreset,
  KIND_LABEL,
  KIND_ORDER,
  OBTAIN_LABEL,
  OBTAIN_ORDER,
  categoryLabel,
  type ChannelConfig,
} from "../lib/sources.ts";
import { t } from "../lib/i18n.ts";
import type {
  AiFallbackMode,
  PushLogItem,
  PushPayload,
  PushPreview,
  PushSettings,
  PushRoute,
  PushSourceMode,
  Source,
} from "../types.ts";
import { SwitchRow } from "./SwitchRow.tsx";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/**
 * 单选卡片组（shadcn「choice card」写法）。仓库里没有 ui/radio-group，这里直接用 Radix RadioGroup
 * 组合：方向键在选项间移动、Tab 进出整组，选中项描边 + ring。
 */
function ChoiceCards<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { key: T; title: string; desc: string }[];
  className?: string;
}) {
  return (
    <RadioGroupPrimitive.Root
      value={value}
      onValueChange={(v) => {
        if (v) onChange(v as T);
      }}
      className={"grid gap-3 " + (className ?? "")}
    >
      {options.map((opt) => (
        <RadioGroupPrimitive.Item
          key={opt.key}
          value={opt.key}
          className="group flex flex-col items-start gap-1.5 rounded-lg border bg-background p-4 text-left shadow-xs transition-[color,box-shadow] outline-none hover:bg-accent/50 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-[state=checked]:border-primary data-[state=checked]:bg-primary/5 data-[state=checked]:ring-1 data-[state=checked]:ring-primary"
        >
          <span className="flex w-full items-center justify-between gap-2 text-sm font-medium">
            {opt.title}
            <Check className="size-4 shrink-0 text-primary opacity-0 group-data-[state=checked]:opacity-100" />
          </span>
          <span className="text-sm text-muted-foreground">{opt.desc}</span>
        </RadioGroupPrimitive.Item>
      ))}
    </RadioGroupPrimitive.Root>
  );
}

/** 多选胶囊（形态 / 分类 / 获取方式 / 数据源）：shadcn Toggle outline/sm，选中带勾。 */
function ChipToggle({
  pressed,
  onPressedChange,
  title,
  children,
}: {
  pressed: boolean;
  onPressedChange: () => void;
  title?: string;
  children: ReactNode;
}) {
  return (
    <Toggle variant="outline" size="sm" pressed={pressed} onPressedChange={onPressedChange} title={title}>
      {pressed && <Check />}
      {children}
    </Toggle>
  );
}

/** 失焦/回车提交数值字段：空串或非法输入返回 null（回填当前值、不提交），避免 Number("") 夹到 min 误存。 */
export function numericFieldOnBlur(raw: string): number | null {
  if (raw.trim() === "") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/** 支持拖动滑杆（松手提交）与直接输入精确数值（失焦/回车提交）。 */
function NumberField({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  suffix = "",
  onCommit,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const id = useId();
  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const clampAndCommit = (raw: number) => {
    const clamped = Math.min(Math.max(Number.isFinite(raw) ? Math.round(raw) : value, min), max);
    setDraft(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };
  const commitInput = (raw: string) => {
    const parsed = numericFieldOnBlur(raw);
    if (parsed === null) { setDraft(String(value)); return; }
    clampAndCommit(parsed);
  };
  const parsedDraft = draft.trim() === "" ? Number.NaN : Number(draft);

  return (
    <Field className="gap-2">
      <div className="flex items-center justify-between gap-4">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <div className="flex shrink-0 items-center gap-2">
          <Input
            id={id}
            type="number"
            min={min}
            max={max}
            step={step}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={(e) => commitInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitInput((e.target as HTMLInputElement).value);
            }}
            className="w-20 text-right tabular-nums"
          />
          {suffix && <span className="text-sm whitespace-nowrap text-muted-foreground">{suffix}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(parsedDraft) ? Math.min(Math.max(parsedDraft, min), max) : value}
        onChange={(e) => setDraft(e.target.value)}
        onPointerUp={() => commitInput(draft)}
        onKeyUp={() => commitInput(draft)}
        aria-label={label}
        className="w-full accent-primary"
      />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}

const PRICE_CAPS: { label: string; value: number | null }[] = [
  { label: t("不限价格"), value: null },
  { label: t("只推白嫖"), value: 0 },
  { label: t("≤ 5 元"), value: 5 },
  { label: t("≤ 10 元"), value: 10 },
  { label: t("≤ 30 元"), value: 30 },
  { label: t("≤ 100 元"), value: 100 },
];

const AGE_OPTIONS: { label: string; hours: number }[] = [
  { label: t("24 小时内"), hours: 24 },
  { label: t("72 小时内（默认）"), hours: 72 },
  { label: t("7 天内"), hours: 168 },
  { label: t("30 天内"), hours: 720 },
  { label: t("不限时间"), hours: 0 },
];

const REJECT_LABELS: { key: string; label: string }[] = [
  { key: "hidden", label: t("个人已关闭") },
  { key: "blocked", label: t("屏蔽词") },
  { key: "duplicate", label: t("跨源去重") },
  { key: "stale", label: t("超新帖时效") },
  { key: "source", label: t("数据源限制") },
  { key: "lang", label: t("语言不符") },
  { key: "kind", label: t("内容形态") },
  { key: "category", label: t("分类不符") },
  { key: "price", label: t("超价格上限") },
  { key: "ai", label: t("AI 审核拦截") },
  { key: "obtain", label: t("获取方式") },
  { key: "route", label: t("未命中路由") },
  { key: "lowScore", label: t("低于推送分") },
];

type PushSubTab = "filters" | "timing" | "logs";

export function PushPanel({
  payload,
  preview,
  logs,
  sources,
  channels,
  onSave,
  onPreview,
  onFlush,
  onTest,
}: {
  payload: PushPayload | null;
  preview: PushPreview | null;
  logs: PushLogItem[];
  sources: Source[];
  /** 运行时频道（站点设置里可改），「套用频道」按 categories − exclude 取生效分类 */
  channels: ChannelConfig[];
  onSave: (patch: Partial<PushSettings>) => Promise<void>;
  onPreview: () => Promise<void>;
  onFlush: () => Promise<void>;
  onTest: () => Promise<void>;
}) {
  const [subTab, setSubTab] = useState<PushSubTab>("filters");
  const [busy, setBusy] = useState<string | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const s = payload?.settings;
  const stats = payload?.stats;

  const [quietFrom, setQuietFrom] = useState("23:30");
  const [quietTo, setQuietTo] = useState("08:00");
  const [customHeaderDraft, setCustomHeaderDraft] = useState("");
  const [customPriceDraft, setCustomPriceDraft] = useState("");
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [routeDraft, setRouteDraft] = useState<PushRoute | null>(null);
  const [routeKeywordsInput, setRouteKeywordsInput] = useState("");
  const [routePriceInput, setRoutePriceInput] = useState("");

  useEffect(() => {
    if (!s) return;
    if (s.quietHours) {
      const [a, b] = s.quietHours.split("-");
      if (a) setQuietFrom(a);
      if (b) setQuietTo(b);
    }
    setCustomHeaderDraft(s.customHeader ?? "");
    setCustomPriceDraft(s.maxPrice !== null && ![0, 5, 10, 30, 100].includes(s.maxPrice) ? String(s.maxPrice) : "");
  }, [s?.quietHours, s?.customHeader, s?.maxPrice]);

  const save = async (patch: Partial<PushSettings>) => {
    setBusy("save");
    setOperationError(null);
    try {
      await onSave(patch);
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : t("保存失败，请重试"));
    } finally {
      setBusy(null);
    }
  };

  if (!s)
    return (
      <Card>
        <CardContent className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner /> {t("正在加载推送规则…")}
        </CardContent>
      </Card>
    );

  const toggleCategory = (cat: string) => {
    const exists = s.categories.includes(cat);
    const next = exists ? s.categories.filter((c) => c !== cat) : [...s.categories, cat];
    void save({ categories: next });
  };

  const toggleSourceId = (id: string) => {
    const exists = s.sourceIds.includes(id);
    const next = exists ? s.sourceIds.filter((x) => x !== id) : [...s.sourceIds, id];
    void save({ sourceIds: next });
  };

  const enabledSources = sources.filter((src) => src.enabled);

  return (
    <fieldset disabled={busy !== null} className="flex min-w-0 flex-col gap-6">
      {operationError && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertDescription>{operationError}</AlertDescription>
        </Alert>
      )}
      {/* 总开关 + 实时状态 */}
      <Card>
        <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
          <CardTitle className="flex items-center gap-2">
            <BellRing className="size-4 text-muted-foreground" />
            {s.deliverVia === "webhook" ? "Webhook" : "Telegram"} {t("自动推送")}
          </CardTitle>
          <CardDescription>
            {s.enabled
              ? payload?.quiet
                ? t("开启中 · 处于免打扰时段（{action}）", { action: s.quietAction === "drop" ? t("直接跳过") : t("转攒批队列") })
                : t("实时监控中 · {mode}", { mode: s.pushTiming === "wait_ai" ? t("先过 AI 再推") : t("极速抢码先推后审") })
              : t("已暂停推送，仅本地收集入库")}
          </CardDescription>
          <CardAction className="flex flex-wrap justify-end gap-2 max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-auto max-sm:justify-start max-sm:justify-self-start">
            {payload?.defaults && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => { if (window.confirm(t("恢复默认会重置全部推送规则并关闭推送，继续吗？"))) void save({ ...payload.defaults, enabled: false }); }}
                title={t("恢复全部推送规则为默认值")}
              >
                <RotateCcw /> {t("恢复默认")}
              </Button>
            )}
            <Button
              type="button"
              variant={s.enabled ? "outline" : "default"}
              size="sm"
              onClick={() => save({ enabled: !s.enabled })}
            >
              <Settings2 /> {s.enabled ? t("推送已开启（点击暂停）") : t("推送已关闭（点击开启）")}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">{t("本小时额度")}</span>
              <span className="text-2xl font-semibold tabular-nums">
                {stats?.pushedLastHour ?? 0}/{s.maxPerHour}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">{t("24小时已推")}</span>
              <span className="text-2xl font-semibold tabular-nums">{stats?.pushedLast24h ?? 0}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">{t("攒批队列")}</span>
              <span className="text-2xl font-semibold tabular-nums">{stats?.queued ?? 0}</span>
            </div>
            {(stats?.failures ?? 0) > 0 && (
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t("推送失败")}</span>
                <span className="text-2xl font-semibold tabular-nums text-destructive">{stats?.failures ?? 0}</span>
              </div>
            )}
            {/* 「已放弃」与「永久失败」必须显示：这两个数以前没有任何出口，
                配置性错误（bot 被踢 / 文本超限）导致整批发不出去时，面板上只剩 「推送失败」而不见条目。 */}
            {(stats?.givenUp ?? 0) > 0 && (
              <div className="flex flex-col gap-1" title={t("连续重试 {n} 次仍未成功，已停止重试，行仍留在 push_pending 里", { n: 8 })}>
                <span className="text-xs text-muted-foreground">{t("已放弃重试")}</span>
                <span className="text-2xl font-semibold tabular-nums text-destructive">{stats?.givenUp ?? 0}</span>
              </div>
            )}
            {(stats?.permanentlyFailed ?? 0) > 0 && (
              <div className="flex flex-col gap-1" title={t("Telegram 返回 4xx（bot 被踢 / chat_id 错误 / 正文超长），重试无意义，已标永久失败")}>
                <span className="text-xs text-muted-foreground">{t("永久失败")}</span>
                <span className="text-2xl font-semibold tabular-nums text-destructive">{stats?.permanentlyFailed ?? 0}</span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {!payload?.ready && (
        <Alert>
          <TriangleAlert />
          <AlertDescription>
            {t("当前渠道尚未就绪。个人用户请先在「我的」保存渠道凭据；自建站请检查服务端推送配置。规则可以先保存，但不会发送消息。")}
          </AlertDescription>
        </Alert>
      )}

      {/* 子页签导航 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={subTab} onValueChange={(v) => setSubTab(v as PushSubTab)} className="max-w-full overflow-x-auto">
          <TabsList>
            {[
              { key: "filters" as PushSubTab, label: t("推送时机与筛选"), icon: Filter },
              { key: "timing" as PushSubTab, label: t("阈值、格式与免打扰"), icon: Clock },
              { key: "logs" as PushSubTab, label: t("试算预览与记录 ({n})", { n: logs.length }), icon: Sparkles },
            ].map((tab) => (
              <TabsTrigger key={tab.key} value={tab.key}>
                <tab.icon />
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          {busy === "save" && <Spinner />}
          {busy === "save" ? t("保存中…") : t("改动即时热生效（无需重启服务）")}
        </span>
      </div>

      {subTab === "filters" && (
        <div className="flex flex-col gap-6">
          {/* 1. AI 协同与推送时机（统一归属到推送规则中） */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bot className="size-4 text-muted-foreground" /> {t("推送时机与 AI 协同策略")}
              </CardTitle>
              <CardDescription>{t("模型连接、规则初筛与提示词请在「AI 引擎」页配置")}</CardDescription>
            </CardHeader>
            <CardContent>
            <FieldGroup>

            {/* 当前这套设置下，一条新条目会怎么走：把「阈值 / 上限 / 时间窗 / 兜底」四件事讲清楚 */}
            <div className="rounded-lg border bg-muted/50 p-4">
              <div className="mb-3 text-sm font-medium">{t("按当前设置，一条新条目会这样走")}</div>
              <ol className="flex flex-col gap-2 text-sm text-muted-foreground">
                <li className="flex gap-3">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-medium text-foreground tabular-nums">1</span>
                  <span>{t("采集入库后先过规则初筛（求助/更新公告/自定义噪音词直接丢掉，不送 AI）。")}</span>
                </li>
                <li className="flex gap-3">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-medium text-foreground tabular-nums">2</span>
                  <span>
                    {s.pushTiming === "wait_ai"
                      ? t("每轮最多 {n} 条当场等 AI 结论，其余进后台队列{suffix}。", { n: s.syncPrePushLimit, suffix: s.pushAfterBackfill ? t("，审完通过再补推") : t("，审完不补推") })
                      : t("先按规则立刻判定推送，需要审的进后台队列，AI 结论稍后补齐。")}
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-medium text-foreground tabular-nums">3</span>
                  <span>
                    <span className="font-medium text-foreground">{t("质量门槛")}</span>{t("：分数 ≥ {instant} 走即时；≥ {batch} 走攒批。", { instant: s.instantScore, batch: s.batchScore })}
                    {s.instantOnCodes ? t("含兑换码、") : ""}
                    {s.instantOnUrgent ? t("标题带限量/限时、") : ""}
                    {s.prioritizeSubscribed ? t("命中订阅词") : t("无额外直推条件")}{t("可直接即时。")}
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-medium text-foreground tabular-nums">4</span>
                  <span>
                    <span className="font-medium text-foreground">{t("数量上限")}</span>{t("：每小时最多 {hour} 条（即时+攒批共用）， 每轮即时最多 {n} 条；超出的自动转进攒批队列，不会丢。", { hour: s.maxPerHour, n: s.maxPerInstant })}
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-medium text-foreground tabular-nums">5</span>
                  <span>
                    <span className="font-medium text-foreground">{t("时间窗")}</span>：
                    {s.batchIntervalMin === 0 ? t("攒批已关闭，队列只在手动「立即发攒批」时发出。") : t("攒批每 {min} 分钟发一次，每批最多 {max} 条。", { min: s.batchIntervalMin, max: s.maxPerBatch })}
                    {s.quietEnabled ? t(" {hours} 免打扰，{action}。", { hours: s.quietHours, action: s.quietAction === "drop" ? t("期间不推也不攒") : t("期间只攒不发") }) : t(" 未开启免打扰。")}
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-medium text-foreground tabular-nums">6</span>
                  <span>
                    <span className="font-medium text-foreground">{t("兜底")}</span>：
                    {s.aiFallbackMode === "strict"
                      ? t("必须 AI 明确判真福利才推，AI 没结论就不推。")
                      : s.aiFallbackMode === "rule_fallback"
                        ? t("AI 明确拒绝的拦掉；AI 还没结论时，含兑换码或高分信号才放行。")
                        : t("完全忽略 AI 结论，只按屏蔽词/分数/价格/获取方式过滤。")}
                  </span>
                </li>
              </ol>
            </div>

            <ChoiceCards
              value={s.pushTiming}
              onChange={(v) => {
                if (v === "wait_ai" || v === "instant_first") void save({ pushTiming: v });
              }}
              className="sm:grid-cols-2"
              options={[
                {
                  key: "wait_ai",
                  title: t("推送前先过 AI（推荐）"),
                  desc: t("新条目先同步等待 AI 验真再发 Telegram，多等 1~3 秒，精准拦掉新闻/更新公告"),
                },
                {
                  key: "instant_first",
                  title: t("极速抢码先推后审"),
                  desc: t("高分/兑换码 0 延迟立刻发出，AI 随后在后台异步补齐结论与分类"),
                },
              ]}
            />

            {s.pushTiming === "wait_ai" && (
              <NumberField
                label={t("推送前同步等待审核条数上限")}
                hint={t("单轮采集最多同步等多少条过 AI 后立刻判定推送；超出条数转入后台队列，审完后按下方开关决定是否补推")}
                value={s.syncPrePushLimit}
                min={5}
                max={60}
                step={1}
                suffix={t(" 条/轮")}
                onCommit={(v) => void save({ syncPrePushLimit: v })}
              />
            )}

            <FieldSet>
              <FieldLegend variant="label">{t("AI 兜底与过滤模式（当某条尚无 AI 结论或被 AI 拒绝时）")}</FieldLegend>
              <ChoiceCards
                value={s.aiFallbackMode}
                onChange={(v) => void save({ aiFallbackMode: v })}
                className="md:grid-cols-3"
                options={[
                  {
                    key: "strict" as AiFallbackMode,
                    title: t("严进模式（宁缺毋滥）"),
                    desc: t("启用 AI 时必须明确判为真福利才推；超时/未审到不推（AI 未启用时按规则放行）"),
                  },
                  {
                    key: "rule_fallback" as AiFallbackMode,
                    title: t("均衡兜底（推荐）"),
                    desc: t("AI 明确拒绝的拦掉；未出结果时，含兑换码或高分福利信号才放行"),
                  },
                  {
                    key: "ignore_ai" as AiFallbackMode,
                    title: t("仅用规则（忽略 AI）"),
                    desc: t("不以 AI 结论拦推送，只按屏蔽词、评分、价格与获取方式过滤"),
                  },
                ]}
              />
            </FieldSet>

            <div className="grid gap-3 lg:grid-cols-3">
              <SwitchRow
                label={t("后台补审通过后自动补推")}
                hint={t("超出同步上限或极速模式补审确认真福利时，自动补入推送管道（不会重复推已发条目）")}
                value={s.pushAfterBackfill}
                onChange={(v) => void save({ pushAfterBackfill: v })}
              />
              <SwitchRow
                label={t("订阅命中优先直推")}
                hint={t("命中「我的订阅」关键词立刻单条直发")}
                value={s.prioritizeSubscribed}
                onChange={(v) => void save({ prioritizeSubscribed: v })}
              />
              <SwitchRow
                label={t("同步应用到每日精选")}
                hint={t("每日早报也遵守价格、分类、源与 AI 条件")}
                value={s.applyToDigest}
                onChange={(v) => void save({ applyToDigest: v })}
              />
            </div>
            </FieldGroup>
            </CardContent>
          </Card>

          {/* 2. 多维推送筛选条件 */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <SlidersHorizontal className="size-4 text-muted-foreground" /> {t("推送内容筛选条件")}
              </CardTitle>
            </CardHeader>
            <CardContent>
            <FieldGroup>

              {/* 最高价格上限 */}
              <Field>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <FieldLabel htmlFor="push-custom-price">{t("最高推送价格")}</FieldLabel>
                  <Badge variant="brand" className="tabular-nums">
                    {s.maxPrice === null ? t("不限") : s.maxPrice === 0 ? t("完全白嫖") : t("≤ {n} 元", { n: s.maxPrice })}
                  </Badge>
                </div>
                {/* 当前值是自定义金额时没有任何预设处于选中态（ToggleGroup value 为空串） */}
                <ToggleGroup
                  type="single"
                  variant="outline"
                  spacing={2}
                  value={PRICE_CAPS.find((p) => p.value === s.maxPrice) ? String(s.maxPrice) : ""}
                  onValueChange={(v) => {
                    const cap = PRICE_CAPS.find((p) => String(p.value) === v);
                    if (v && cap) void save({ maxPrice: cap.value });
                  }}
                  className="flex-wrap"
                >
                  {PRICE_CAPS.map((p) => (
                    <ToggleGroupItem key={String(p.value)} value={String(p.value)}>
                      {p.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <div className="flex max-w-sm items-center gap-2">
                  <Input
                    id="push-custom-price"
                    type="number"
                    min={0}
                    max={10000}
                    step={1}
                    value={customPriceDraft}
                    onChange={(e) => setCustomPriceDraft(e.target.value)}
                    placeholder={t("自定义金额(元)")}
                    className="min-w-0 flex-1 tabular-nums"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      const n = Number(customPriceDraft);
                      if (customPriceDraft.trim() !== "" && Number.isFinite(n) && n >= 0) {
                        void save({ maxPrice: n });
                      }
                    }}
                  >
                    {t("应用")}
                  </Button>
                </div>
              </Field>

              <FieldSeparator />

              <div className="grid gap-7 md:grid-cols-2">
                {/* 语言过滤 */}
                <Field>
                  <FieldLabel>
                    <Languages className="size-4 text-muted-foreground" /> {t("语言过滤")}
                  </FieldLabel>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    value={s.langMode}
                    onValueChange={(v) => {
                      if (v === "all" || v === "zh" || v === "en") void save({ langMode: v });
                    }}
                    className="w-fit"
                  >
                    {[
                      { key: "all" as const, label: t("中英都推") },
                      { key: "zh" as const, label: t("仅中文源") },
                      { key: "en" as const, label: t("仅英文源") },
                    ].map((o) => (
                      <ToggleGroupItem key={o.key} value={o.key}>
                        {o.label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  <FieldDescription>
                    {t("自动按标题中文占比识别；英文条目可附带 EN 标签并折算人民币价格。")}
                  </FieldDescription>
                </Field>

                {/* 新帖时效上限 */}
                <Field>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <FieldLabel htmlFor="push-max-age">{t("新帖时效闸门")}</FieldLabel>
                    <Badge variant="brand" className="tabular-nums">
                      {s.maxAgeHours <= 0 ? t("不限") : `${s.maxAgeHours}h`}
                    </Badge>
                  </div>
                  <NativeSelect
                    id="push-max-age"
                    value={AGE_OPTIONS.some((o) => o.hours === s.maxAgeHours) ? s.maxAgeHours : "custom"}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) void save({ maxAgeHours: v });
                    }}
                  >
                    {AGE_OPTIONS.map((o) => (
                      <NativeSelectOption key={o.hours} value={o.hours}>
                        {o.label}
                      </NativeSelectOption>
                    ))}
                    {!AGE_OPTIONS.some((o) => o.hours === s.maxAgeHours) && (
                      <NativeSelectOption value="custom">{t("自定义：{h} 小时内", { h: s.maxAgeHours })}</NativeSelectOption>
                    )}
                  </NativeSelect>
                  <FieldDescription>
                    {t("拦截发布时间过久的老帖重复当新羊毛推，避免老论坛顶帖刷屏。")}
                  </FieldDescription>
                </Field>
              </div>

              <FieldSeparator />

            {/* 内容形态白名单 */}
            <Field>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldLabel>{t("只推哪些内容形态（不勾选表示全部有效形态）")}</FieldLabel>
                {(s.kinds?.length ?? 0) > 0 && (
                  <Button type="button" variant="link" size="sm" onClick={() => save({ kinds: [] })}>
                    {t("恢复全部形态")}
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {KIND_ORDER.map((key) => {
                  const checked = (s.kinds ?? []).includes(key);
                  return (
                    <ChipToggle
                      key={key}
                      pressed={checked}
                      onPressedChange={() =>
                        save({
                          kinds: checked ? (s.kinds ?? []).filter((x) => x !== key) : [...(s.kinds ?? []), key],
                        })
                      }
                    >
                      {t(KIND_LABEL[key] ?? key)}
                    </ChipToggle>
                  );
                })}
              </div>
            </Field>

            <FieldSeparator />

            {/* 分类白名单：分组与主页频道一致，可直接套用频道默认集合 */}
            <Field>
              <FieldLabel>{t("只推哪些分类（不勾选表示全部分类都推）")}</FieldLabel>
              <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-muted-foreground">{t("套用主页频道：")}</span>
                  {channels.map((ch) => {
                    // 刻意对齐主页口径：套用 = categoriesForPreset —— 也就是 categories − exclude，
                    // 不是 ch.categories。所以「真福利」从 17 项收窄到 15 项（去掉 lottery/opensource），
                    // 按钮文字也跟着用 tab 上的「开源项目」「黑五/好价」。已保存的推送分类不会被改写，
                    // 只有点这个按钮才会换成新集合（影响已记入 CHANGELOG）。
                    const applied = categoriesForPreset(ch.key, channels);
                    const same =
                      s.categories.length === applied.length &&
                      applied.every((c) => s.categories.includes(c));
                    return (
                      <Button
                        key={ch.key}
                        type="button"
                        variant={same ? "secondary" : "outline"}
                        size="sm"
                        aria-pressed={same}
                        onClick={() => save({ categories: applied })}
                      >
                        {same && <Check />}
                        {t(ch.label)}
                      </Button>
                    );
                  })}
                  {s.categories.length > 0 && (
                    <Button type="button" variant="link" size="sm" onClick={() => save({ categories: [] })}>
                      {t("恢复全部分类")}
                    </Button>
                  )}
              </div>
              <div className="flex flex-col gap-3 rounded-lg border p-4">
                {CATEGORY_GROUPS.map((group) => (
                  <div key={group.key} className="flex flex-col gap-2 sm:flex-row sm:items-start">
                    <span className="shrink-0 text-sm text-muted-foreground sm:w-20 sm:pt-1.5">{t(group.label)}</span>
                    <div className="flex flex-wrap gap-2">
                      {group.categories.map((key) => (
                        <ChipToggle
                          key={key}
                          title={CATEGORY_DESC[key]}
                          pressed={s.categories.includes(key)}
                          onPressedChange={() => toggleCategory(key)}
                        >
                          {t(CATEGORY_LABEL[key] ?? key)}
                        </ChipToggle>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Field>

            <FieldSeparator />

            {/* 获取方式白名单 */}
            <Field>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldLabel>{t("只推这些获取方式（都不选表示不限制）")}</FieldLabel>
                {s.obtainModes.length > 0 && (
                  <Button type="button" variant="link" size="sm" onClick={() => save({ obtainModes: [] })}>
                    {t("不限获取方式")}
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {(["free", "conditional", "paid", "lottery", "trial", "promo"] as const).map((key) => {
                  const checked = s.obtainModes.includes(key);
                  return (
                    <ChipToggle
                      key={key}
                      pressed={checked}
                      onPressedChange={() =>
                        save({
                          obtainModes: checked ? s.obtainModes.filter((x) => x !== key) : [...s.obtainModes, key],
                        })
                      }
                    >
                      {t(OBTAIN_LABEL[key] ?? key)}
                    </ChipToggle>
                  );
                })}
              </div>
              <FieldDescription>
                {t("抽奖、试用、推广容易混入营销内容，默认只推「直接白嫖」。")}
              </FieldDescription>
            </Field>
            </FieldGroup>
            </CardContent>
          </Card>

          {/* 3. 多频道推送路由 */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Route className="size-4 text-muted-foreground" /> {t("多频道专题路由（可选）")}
              </CardTitle>
              <CardDescription>
                {t("启用任意路由后，将按路由条件分流匹配（可同时推「黑五 VPS」与「开源项目」，未启用路由时走全局筛选）")}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const next: PushRoute = {
                      id: `free-${Date.now()}`,
                      name: t("真福利直推"),
                      enabled: true,
                      kinds: ["freebie"],
                      categories: [],
                      obtainModes: ["free", "conditional"],
                      keywords: [],
                      maxPrice: 0,
                      minScore: 65,
                      instant: true,
                      header: t("🎁 真福利精选"),
                    };
                    void save({ routes: [...(s.routes ?? []), next] });
                  }}
                >
                  {t("+ 真福利路由")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    save({
                      routes: [
                        ...(s.routes ?? []),
                        {
                          id: `vps-${Date.now()}`,
                          name: t("黑五/VPS 好价"),
                          enabled: true,
                          kinds: ["deal", "freebie"],
                          categories: ["vps", "cloud", "domain"],
                          obtainModes: ["free", "conditional", "paid"],
                          keywords: ["黑五", "vps", "kvm", "年付"], // i18n-ignore 数据：源配置里的匹配关键词，不是界面文案
                          maxPrice: null,
                          minScore: 55,
                          instant: true,
                          header: t("🖥 VPS 好价"),
                        },
                      ],
                    })
                  }
                >
                  {t("+ 黑五/VPS 路由")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    save({
                      routes: [
                        ...(s.routes ?? []),
                        {
                          id: `os-${Date.now()}`,
                          name: t("开源项目精选"),
                          enabled: true,
                          kinds: ["opensource"],
                          categories: [],
                          obtainModes: [],
                          keywords: [],
                          maxPrice: null,
                          minScore: 60,
                          instant: false,
                          header: t("📦 开源雷达"),
                        },
                      ],
                    })
                  }
                >
                  {t("+ 开源项目路由")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    save({
                      routes: [
                        ...(s.routes ?? []),
                        {
                          id: `news-${Date.now()}`,
                          name: t("新闻资讯早报"),
                          enabled: true,
                          kinds: ["info"],
                          categories: ["finance", "ai", "dev", "opensource", "security", "hardware", "news"],
                          obtainModes: [],
                          keywords: [],
                          maxPrice: null,
                          minScore: 55,
                          instant: false,
                          header: t("📰 新闻资讯"),
                        },
                      ],
                    })
                  }
                >
                  {t("+ 新闻资讯路由")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const next: PushRoute = {
                      id: `custom-${Date.now()}`,
                      name: t("自定义专题路由"),
                      enabled: true,
                      kinds: [],
                      categories: [],
                      obtainModes: [],
                      keywords: [],
                      maxPrice: null,
                      minScore: 60,
                      instant: false,
                      header: "",
                    };
                    void save({ routes: [...(s.routes ?? []), next] }).then(() => {
                      setEditingRouteId(next.id);
                      setRouteDraft(next);
                      setRouteKeywordsInput("");
                      setRoutePriceInput("");
                    });
                  }}
                >
                  {t("+ 新建自定义路由")}
                </Button>
              </div>
              {(s.routes?.length ?? 0) > 0 && (
                <div className="divide-y rounded-lg border">
                  {(s.routes ?? []).map((rt, idx) => {
                    const isEditing = editingRouteId === rt.id && routeDraft;
                    return (
                      <div key={rt.id} className="flex flex-col gap-4 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium">{rt.name}</span>
                              <Badge variant="secondary">{rt.instant ? t("可即时") : t("仅攒批")}</Badge>
                              <Badge variant="outline" className="tabular-nums">{t("≥{n}分", { n: rt.minScore })}</Badge>
                            </div>
                            {(rt.kinds.length > 0 || rt.categories.length > 0 || rt.keywords.length > 0) && (
                              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                {rt.kinds.length > 0 && (
                                  <span>{t("形态：{list}", { list: rt.kinds.map((k) => t(KIND_LABEL[k] ?? k)).join("/") })}</span>
                                )}
                                {rt.categories.length > 0 && (
                                  <span>{t("分类：{list}", { list: rt.categories.map((c) => t(categoryLabel(c))).join("/") })}</span>
                                )}
                                {rt.keywords.length > 0 && <span>{t("词：{list}", { list: rt.keywords.join("/") })}</span>}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingRouteId(null);
                                  setRouteDraft(null);
                                } else {
                                  setEditingRouteId(rt.id);
                                  setRouteDraft({ ...rt });
                                  setRouteKeywordsInput(rt.keywords.join(", "));
                                  setRoutePriceInput(rt.maxPrice === null ? "" : String(rt.maxPrice));
                                }
                              }}
                            >
                              {isEditing ? t("收起") : t("编辑")}
                            </Button>
                            {/* 启停是开关语义：用 Toggle（aria-pressed）承载，文字照旧 */}
                            <Toggle
                              variant="outline"
                              size="sm"
                              pressed={rt.enabled}
                              onPressedChange={() =>
                                save({
                                  routes: (s.routes ?? []).map((x, i) => (i === idx ? { ...x, enabled: !x.enabled } : x)),
                                })
                              }
                            >
                              {rt.enabled && <Check />}
                              {rt.enabled ? t("已启用") : t("已停用")}
                            </Toggle>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingRouteId(null);
                                  setRouteDraft(null);
                                }
                                void save({
                                  routes: (s.routes ?? []).filter((_, i) => i !== idx),
                                });
                              }}
                            >
                              {t("删除")}
                            </Button>
                          </div>
                        </div>

                        {isEditing && routeDraft && (
                          <FieldGroup className="gap-6 border-t pt-4">
                            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                              <Field>
                                <FieldLabel htmlFor={`route-name-${rt.id}`}>{t("路由名称")}</FieldLabel>
                                <Input
                                  id={`route-name-${rt.id}`}
                                  value={routeDraft.name}
                                  onChange={(e) => setRouteDraft({ ...routeDraft, name: e.target.value })}
                                />
                              </Field>
                              <Field>
                                <FieldLabel htmlFor={`route-header-${rt.id}`}>{t("消息前缀头（可选）")}</FieldLabel>
                                <Input
                                  id={`route-header-${rt.id}`}
                                  value={routeDraft.header ?? ""}
                                  onChange={(e) => setRouteDraft({ ...routeDraft, header: e.target.value })}
                                  placeholder={t("如：🖥 VPS 好价")}
                                />
                              </Field>
                              <Field>
                                <FieldLabel htmlFor={`route-score-${rt.id}`}>{t("最低评分 (0-100)")}</FieldLabel>
                                <Input
                                  id={`route-score-${rt.id}`}
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={routeDraft.minScore}
                                  onChange={(e) =>
                                    setRouteDraft({ ...routeDraft, minScore: Number(e.target.value) || 0 })
                                  }
                                  className="tabular-nums"
                                />
                              </Field>
                              <Field>
                                <FieldLabel htmlFor={`route-price-${rt.id}`}>{t("最高价（元，空=不限，0=仅免费）")}</FieldLabel>
                                <Input
                                  id={`route-price-${rt.id}`}
                                  value={routePriceInput}
                                  onChange={(e) => setRoutePriceInput(e.target.value)}
                                  placeholder={t("留空不限")}
                                  className="tabular-nums"
                                />
                              </Field>
                            </div>

                            <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
                              <Field>
                                <FieldLabel htmlFor={`route-kw-${rt.id}`}>{t("主题关键词（逗号分隔，空=不限，命中任意一个即匹配）")}</FieldLabel>
                                <Input
                                  id={`route-kw-${rt.id}`}
                                  value={routeKeywordsInput}
                                  onChange={(e) => setRouteKeywordsInput(e.target.value)}
                                  placeholder={t("例如：黑五, vps, kvm, claude")}
                                />
                              </Field>
                              <div>
                                <Toggle
                                  variant="outline"
                                  pressed={routeDraft.instant}
                                  onPressedChange={() => setRouteDraft({ ...routeDraft, instant: !routeDraft.instant })}
                                >
                                  {routeDraft.instant ? <Zap /> : <Clock />}
                                  {routeDraft.instant ? t("方式：满足条件可即时推送") : t("方式：仅进入定时攒批汇总")}
                                </Toggle>
                              </div>
                            </div>

                            <Field>
                              <FieldLabel>{t("允许形态（不选表示全部有效形态）")}</FieldLabel>
                              <div className="flex flex-wrap gap-2">
                                {KIND_ORDER.map((k) => {
                                  const on = routeDraft.kinds.includes(k);
                                  return (
                                    <ChipToggle
                                      key={k}
                                      pressed={on}
                                      onPressedChange={() =>
                                        setRouteDraft({
                                          ...routeDraft,
                                          kinds: on ? routeDraft.kinds.filter((x) => x !== k) : [...routeDraft.kinds, k],
                                        })
                                      }
                                    >
                                      {t(KIND_LABEL[k] ?? k)}
                                    </ChipToggle>
                                  );
                                })}
                              </div>
                            </Field>

                            <Field>
                              <FieldLabel>{t("允许获取方式（不选表示不限）")}</FieldLabel>
                              <div className="flex flex-wrap gap-2">
                                {OBTAIN_ORDER.map((o) => {
                                  const on = routeDraft.obtainModes.includes(o);
                                  return (
                                    <ChipToggle
                                      key={o}
                                      pressed={on}
                                      onPressedChange={() =>
                                        setRouteDraft({
                                          ...routeDraft,
                                          obtainModes: on
                                            ? routeDraft.obtainModes.filter((x) => x !== o)
                                            : [...routeDraft.obtainModes, o],
                                        })
                                      }
                                    >
                                      {t(OBTAIN_LABEL[o] ?? o)}
                                    </ChipToggle>
                                  );
                                })}
                              </div>
                            </Field>

                            <Field>
                              <FieldLabel>{t("允许分类（不选表示全部分类）")}</FieldLabel>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm text-muted-foreground">{t("套用频道：")}</span>
                                {channels.map((ch) => (
                                  <Button
                                    key={ch.key}
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setRouteDraft({ ...routeDraft, categories: categoriesForPreset(ch.key, channels) })}
                                  >
                                    {t(ch.label)}
                                  </Button>
                                ))}
                                {routeDraft.categories.length > 0 && (
                                  <Button
                                    type="button"
                                    variant="link"
                                    size="sm"
                                    onClick={() => setRouteDraft({ ...routeDraft, categories: [] })}
                                  >
                                    {t("清空")}
                                  </Button>
                                )}
                              </div>
                              <div className="flex flex-col gap-3 rounded-lg border p-4">
                                {CATEGORY_GROUPS.map((group) => (
                                  <div key={group.key} className="flex flex-col gap-2 sm:flex-row sm:items-start">
                                    <span className="shrink-0 text-sm text-muted-foreground sm:w-20 sm:pt-1.5">{t(group.label)}</span>
                                    <div className="flex flex-wrap gap-2">
                                      {group.categories.map((ck) => {
                                        const on = routeDraft.categories.includes(ck);
                                        return (
                                          <ChipToggle
                                            key={ck}
                                            title={CATEGORY_DESC[ck]}
                                            pressed={on}
                                            onPressedChange={() =>
                                              setRouteDraft({
                                                ...routeDraft,
                                                categories: on
                                                  ? routeDraft.categories.filter((x) => x !== ck)
                                                  : [...routeDraft.categories, ck],
                                              })
                                            }
                                          >
                                            {t(CATEGORY_LABEL[ck] ?? ck)}
                                          </ChipToggle>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </Field>

                            <div className="flex items-center justify-end gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => {
                                  setEditingRouteId(null);
                                  setRouteDraft(null);
                                }}
                              >
                                {t("取消")}
                              </Button>
                              <Button
                                type="button"
                                onClick={() => {
                                  const kws = routeKeywordsInput
                                    .split(/[,，]/)
                                    .map((x) => x.trim())
                                    .filter(Boolean);
                                  const pNum = routePriceInput.trim() === "" ? null : Number(routePriceInput.trim());
                                  const updated: PushRoute = {
                                    ...routeDraft,
                                    name: routeDraft.name.trim() || t("未命名路由"),
                                    keywords: kws,
                                    maxPrice: pNum !== null && Number.isFinite(pNum) && pNum >= 0 ? pNum : null,
                                  };
                                  void save({
                                    routes: (s.routes ?? []).map((x, i) => (i === idx ? updated : x)),
                                  }).then(() => {
                                    setEditingRouteId(null);
                                    setRouteDraft(null);
                                  });
                                }}
                              >
                                {t("保存路由")}
                              </Button>
                            </div>
                          </FieldGroup>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* 4. 数据源范围控制 */}
          <Card>
            <CardHeader>
              <CardTitle>{t("数据源推送范围")}</CardTitle>
              {s.sourceMode !== "all" && (
                <CardDescription>
                  {s.sourceMode === "include"
                    ? t("仅推送已选的 {n} 个数据源", { n: s.sourceIds.length })
                    : t("跳过已选的 {n} 个数据源（仍在网页收录）", { n: s.sourceIds.length })}
                </CardDescription>
              )}
              {s.sourceMode !== "all" && s.sourceIds.length > 0 && (
                <CardAction>
                  <Button type="button" variant="link" size="sm" onClick={() => save({ sourceIds: [] })}>
                    {t("清空选择")}
                  </Button>
                </CardAction>
              )}
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <ToggleGroup
                type="single"
                variant="outline"
                value={s.sourceMode}
                onValueChange={(v) => {
                  if (v) void save({ sourceMode: v as PushSourceMode });
                }}
                className="w-fit"
              >
                {[
                  { key: "all" as PushSourceMode, label: t("全部启用源") },
                  { key: "include" as PushSourceMode, label: t("仅推指定源") },
                  { key: "exclude" as PushSourceMode, label: t("排除指定源") },
                ].map((m) => (
                  <ToggleGroupItem key={m.key} value={m.key}>
                    {m.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {s.sourceMode !== "all" && (
                <div className="flex max-h-60 flex-wrap gap-2 overflow-auto rounded-lg border p-4">
                  {enabledSources.map((src) => (
                    <ChipToggle
                      key={src.id}
                      pressed={s.sourceIds.includes(src.id)}
                      onPressedChange={() => toggleSourceId(src.id)}
                    >
                      {src.name}
                    </ChipToggle>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === "timing" && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          {/* 评分阈值与消息内容自定义 */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Zap className="size-4 text-muted-foreground" /> {t("触发阈值与消息格式")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <NumberField
                  label={t("立即单发阈值 ≥")}
                  hint={t("达到此分数马上单条发出，不等攒批（松手或回车生效）")}
                  value={s.instantScore}
                  min={0}
                  max={100}
                  step={5}
                  suffix={t(" 分")}
                  onCommit={(v) => save({ instantScore: v })}
                />
                <NumberField
                  label={t("攒批合发阈值 ≥")}
                  hint={t("低于立即阈值的先入攒批队列定时合并发（自动 ≤ 立即阈值 {n} 分）", { n: s.instantScore })}
                  value={s.batchScore}
                  min={0}
                  max={s.instantScore}
                  step={5}
                  suffix={t(" 分")}
                  onCommit={(v) => save({ batchScore: v })}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <SwitchRow
                    label={t("含兑换码直推")}
                    value={s.instantOnCodes}
                    onChange={(v) => void save({ instantOnCodes: v })}
                  />
                  <SwitchRow
                    label={t("限量/名额直推")}
                    value={s.instantOnUrgent}
                    onChange={(v) => void save({ instantOnUrgent: v })}
                  />
                </div>

                <FieldSeparator />

                <FieldSet>
                  <FieldLegend variant="label">{t("消息元素与去重开关")}</FieldLegend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SwitchRow label={t("带价格")} value={s.includePrice} onChange={(v) => void save({ includePrice: v })} />
                    <SwitchRow label={t("带截止日")} value={s.includeDeadline} onChange={(v) => void save({ includeDeadline: v })} />
                    <SwitchRow label={t("带评分")} value={s.includeScore} onChange={(v) => void save({ includeScore: v })} />
                    <SwitchRow label={t("带获取方式")} value={s.includeObtain} onChange={(v) => void save({ includeObtain: v })} />
                    <SwitchRow label={t("带 AI 理由")} value={s.includeAiReason} onChange={(v) => void save({ includeAiReason: v })} />
                    <SwitchRow label={t("跨源去重")} value={s.dedupeByTitle} onChange={(v) => void save({ dedupeByTitle: v })} />
                  </div>
                </FieldSet>

                <FieldSeparator />

                <Field>
                  <FieldLabel htmlFor="push-custom-header">{t("自定义消息头前缀（失焦保存，留空用默认）")}</FieldLabel>
                  <Input
                    id="push-custom-header"
                    value={customHeaderDraft}
                    onChange={(e) => setCustomHeaderDraft(e.target.value)}
                    onBlur={() => {
                      if (customHeaderDraft.trim() !== s.customHeader) {
                        void save({ customHeader: customHeaderDraft.trim() });
                      }
                    }}
                    placeholder={t("例如：🛰 资源雷达 · 精选")}
                    maxLength={60}
                  />
                </Field>
              </FieldGroup>
            </CardContent>
          </Card>

          {/* 频率限制与夜间免打扰 */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="size-4 text-muted-foreground" /> {t("频率控制与夜间免打扰")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <NumberField
                  label={t("每小时推送上限")}
                  hint={t("含单发与攒批条数总和（1~200）")}
                  value={s.maxPerHour}
                  min={1}
                  max={200}
                  suffix={t(" 条")}
                  onCommit={(v) => save({ maxPerHour: v })}
                />
                <div className="grid gap-7 sm:grid-cols-2">
                  <NumberField
                    label={t("单轮最多即时发")}
                    value={s.maxPerInstant}
                    min={1}
                    max={10}
                    suffix={t(" 条")}
                    onCommit={(v) => save({ maxPerInstant: v })}
                  />
                  <NumberField
                    label={t("单批最多合并发")}
                    value={s.maxPerBatch}
                    min={1}
                    max={20}
                    suffix={t(" 条")}
                    onCommit={(v) => save({ maxPerBatch: v })}
                  />
                </div>

                <FieldSeparator />

                <Field>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <FieldLabel htmlFor="push-batch-interval">{t("攒批周期（修改后立即重建定时器）")}</FieldLabel>
                    <Badge variant="brand" className="tabular-nums">
                      {s.batchIntervalMin === 0 ? t("已关闭") : t("每 {n} 分钟", { n: s.batchIntervalMin })}
                    </Badge>
                  </div>
                  <NativeSelect
                    id="push-batch-interval"
                    value={s.batchIntervalMin}
                    onChange={(e) => save({ batchIntervalMin: Number(e.target.value) })}
                  >
                    <NativeSelectOption value={0}>{t("关闭攒批")}</NativeSelectOption>
                    <NativeSelectOption value={5}>{t("每 5 分钟")}</NativeSelectOption>
                    <NativeSelectOption value={10}>{t("每 10 分钟")}</NativeSelectOption>
                    <NativeSelectOption value={15}>{t("每 15 分钟")}</NativeSelectOption>
                    <NativeSelectOption value={30}>{t("每 30 分钟")}</NativeSelectOption>
                    <NativeSelectOption value={60}>{t("每 1 小时")}</NativeSelectOption>
                    <NativeSelectOption value={120}>{t("每 2 小时")}</NativeSelectOption>
                  </NativeSelect>
                </Field>

                <FieldSeparator />

                <div className="flex flex-col gap-4 rounded-lg border p-4">
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor="push-quiet">
                        <Moon className="size-4 text-muted-foreground" /> {t("夜间免打扰时段")}
                      </FieldLabel>
                      <FieldDescription>
                        {!s.quietEnabled ? t("未启用") : payload?.quiet ? t("免打扰中") : t("正常推送时段")}
                      </FieldDescription>
                    </FieldContent>
                    <Switch
                      id="push-quiet"
                      checked={s.quietEnabled}
                      onCheckedChange={(v) => void save({ quietEnabled: v })}
                      title={s.quietEnabled ? t("点击关闭夜间免打扰") : t("点击开启夜间免打扰")}
                      aria-label={t("夜间免打扰时段")}
                    />
                  </Field>

                  {s.quietEnabled && (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          type="time"
                          value={quietFrom}
                          onChange={(e) => setQuietFrom(e.target.value)}
                          onBlur={() => {
                            const next = `${quietFrom}-${quietTo}`;
                            if (next !== s.quietHours) void save({ quietHours: next });
                          }}
                          className="w-32 tabular-nums"
                        />
                        <span className="text-sm text-muted-foreground">{t("至")}</span>
                        <Input
                          type="time"
                          value={quietTo}
                          onChange={(e) => setQuietTo(e.target.value)}
                          onBlur={() => {
                            const next = `${quietFrom}-${quietTo}`;
                            if (next !== s.quietHours) void save({ quietHours: next });
                          }}
                          className="w-32 tabular-nums"
                        />
                        <NativeSelect value={s.timezone} onChange={(e) => save({ timezone: e.target.value })}>
                          <NativeSelectOption value="Asia/Shanghai">{t("北京时间 (UTC+8)")}</NativeSelectOption>
                          <NativeSelectOption value="Asia/Tokyo">{t("东京时间 (UTC+9)")}</NativeSelectOption>
                          <NativeSelectOption value="UTC">UTC</NativeSelectOption>
                          <NativeSelectOption value="America/New_York">{t("美东时间")}</NativeSelectOption>
                          <NativeSelectOption value="Europe/London">{t("伦敦时间")}</NativeSelectOption>
                        </NativeSelect>
                      </div>

                      <ToggleGroup
                        type="single"
                        variant="outline"
                        value={s.quietAction}
                        onValueChange={(v) => {
                          if (v === "batch" || v === "drop") void save({ quietAction: v });
                        }}
                        className="w-fit"
                      >
                        {[
                          { key: "batch" as const, label: t("转入攒批早上发") },
                          { key: "drop" as const, label: t("静默期直接跳过") },
                        ].map((opt) => (
                          <ToggleGroupItem key={opt.key} value={opt.key}>
                            {opt.label}
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    </>
                  )}
                </div>
              </FieldGroup>
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === "logs" && (
        <div className="flex flex-col gap-6">
          {/* 预览与测试 */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="size-4 text-muted-foreground" /> {t("实时效果预览（不会真正发出）")}
              </CardTitle>
              <CardDescription>
                {t("用数据库里未推送的最新 180 条按上述全部筛选条件试算，立刻检查命中和被拦截原因分布。")}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  onClick={async () => {
                    setBusy("preview");
                    try {
                      await onPreview();
                    } catch {
                      setOperationError(t("网络异常，试算失败，请重试"));
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {busy === "preview" ? <Spinner /> : <Eye />} {t("试算推送预览")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    setBusy("flush");
                    try {
                      if (payload?.quiet && !window.confirm(t("当前处于免打扰时段，仍要手动发送攒批吗？"))) return;
                      await onFlush();
                    } catch {
                      setOperationError(t("网络异常，无法确认发送结果，请查看记录"));
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {busy === "flush" ? <Spinner /> : <ListOrdered />} {t("立即发攒批")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    setBusy("test");
                    try {
                      await onTest();
                    } catch {
                      setOperationError(t("网络异常，无法确认测试结果，请查看记录"));
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {busy === "test" ? <Spinner /> : <Send />} {t("发测试消息")}
                </Button>
              </div>

              {preview && (
                <>
                  {preview.rejectedBy && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 p-4 text-sm">
                      <span className="font-medium">
                        {t("扫描 {scanned} 条 · 通过筛选 {matched} 条 · 拦截分布：", { scanned: preview.scanned, matched: preview.matched })}
                      </span>
                      {REJECT_LABELS.filter((r) => (preview.rejectedBy?.[r.key] ?? 0) > 0).map((r) => (
                        <Badge key={r.key} variant="secondary">
                          {r.label} <span className="tabular-nums">{preview.rejectedBy?.[r.key]}</span>
                        </Badge>
                      ))}
                    </div>
                  )}

                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="flex flex-col gap-3 rounded-lg border p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium">{t("⚡ 立即推送（够格 {n}）", { n: preview.instantTotal ?? preview.instant.length })}</span>
                        <Badge variant="deal" className="tabular-nums">
                          {t("本轮实发 {n} 条", { n: preview.sendableInstant ?? preview.instant.length })}
                        </Badge>
                      </div>
                      <pre className="max-h-56 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                        {preview.instant.length ? preview.instant.join("\n\n") : t("（当前条件下没有触发立即推送的条目）")}
                      </pre>
                    </div>
                    <div className="flex flex-col gap-3 rounded-lg border p-4">
                      <span className="text-sm font-medium">
                        {t("📦 攒批队列（够格 {qualified}，内存中已排队 {queued}）", { qualified: preview.batchTotal ?? preview.batch.length, queued: preview.queued })}
                      </span>
                      <pre className="max-h-56 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                        {preview.batch.length ? preview.batch.join("\n\n") : t("（当前条件下没有达到攒批阈值的条目）")}
                      </pre>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* 历史推送记录 */}
          <Card>
            <CardHeader>
              <CardTitle>{t("最近推送记录（{n}）", { n: logs.length })}</CardTitle>
            </CardHeader>
            <CardContent>
              {logs.length === 0 ? (
                <Empty className="border border-dashed">
                  <EmptyDescription>{t("还没有历史推送记录")}</EmptyDescription>
                </Empty>
              ) : (
                <div className="@container max-h-[32rem] overflow-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("时间")}</TableHead>
                        <TableHead>{t("状态")}</TableHead>
                        <TableHead className="text-right">{t("数量")}</TableHead>
                        <TableHead>{t("结果")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {logs.map((l) => (
                        <TableRow key={l.id}>
                          <TableCell className="align-top whitespace-nowrap text-muted-foreground tabular-nums">
                            {l.created_at.replace("T", " ").slice(5, 19)}
                          </TableCell>
                          <TableCell className="align-top">
                            <div className="flex flex-wrap gap-1">
                              <Badge variant={l.kind === "instant" ? "code" : l.kind === "batch" ? "brand" : "secondary"}>
                                {l.kind === "instant" ? t("即时推送") : l.kind === "batch" ? t("攒批推送") : l.kind}
                              </Badge>
                              {l.ok === 0 && <Badge variant="alert">{t("发送失败")}</Badge>}
                            </div>
                          </TableCell>
                          <TableCell className="text-right align-top tabular-nums">{t("{n} 条", { n: l.count })}</TableCell>
                          <TableCell className="min-w-72 align-top whitespace-normal">
                            {l.reason && (
                              <div className="mb-1 text-sm text-muted-foreground">{t("· 因为 {reason}", { reason: l.reason })}</div>
                            )}
                            <pre className="max-h-20 overflow-hidden font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                              {(l.text ?? "").slice(0, 240)}
                              {(l.text ?? "").length > 240 ? "…" : ""}
                            </pre>
                            {l.error && <div className="mt-1 font-mono text-xs text-destructive">{l.error}</div>}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </fieldset>
  );
}
