import { useEffect, useRef, useState } from "react";
import { t } from "../lib/i18n.ts";
import { Activity, Check, Copy, Database, ExternalLink, Gauge, Globe, KeyRound, Pencil, Play, Plus, Rss, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { ExternalProvidersPanel } from "./ExternalProvidersPanel.tsx";
import {
  CATEGORY_LABEL,
  KIND_LABEL,
  KIND_ORDER,
  categoryOptionGroups,
  formatInterval,
  timeAgo,
} from "../lib/sources.ts";
import type { RetentionSettings, Run, Source, SourceQuality } from "../types.ts";
import { DEFAULT_FIXED_CATEGORIES } from "../../../shared/source-classification.ts";
import { ClassificationPanel } from "./ClassificationPanel.tsx";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/** 采集状态徽章配色：ok 绿 / failed 红 / degraded 琥珀 / 其它灰 */
function statusBadgeVariant(status: string | null | undefined): "deal" | "alert" | "code" | "secondary" {
  if (status === "ok") return "deal";
  if (status === "failed") return "alert";
  if (status === "degraded") return "code";
  return "secondary";
}

const INTERVAL_OPTIONS = [
  { label: t("60 秒"), sec: 60 },
  { label: t("90 秒"), sec: 90 },
  { label: t("2 分钟"), sec: 120 },
  { label: t("5 分钟"), sec: 300 },
  { label: t("15 分钟"), sec: 900 },
  { label: t("30 分钟"), sec: 1800 },
  { label: t("1 小时"), sec: 3600 },
  { label: t("6 小时"), sec: 21600 },
];

/** 用途（kind）下拉：来自 shared/taxonomy.ts，与推送/主页同一份 */
const KIND_HINT_OPTIONS = [
  { value: "", label: t("用途：自动识别") },
  ...KIND_ORDER.map((key) => ({ value: key, label: t("用途：{v}", { v: t(KIND_LABEL[key] ?? key) }) })),
];

/** 分类下拉按大类分组，覆盖全部分类（以前这里只列了 13 个，网盘/网课/拼车等选不到） */
const CATEGORY_HINT_GROUPS = categoryOptionGroups();

function categoryHintLabel(value: string): string {
  return value ? t(CATEGORY_LABEL[value as keyof typeof CATEGORY_LABEL] ?? value) : t("自动识别");
}

/**
 * 数据源当前生效的分类/用途口径（已转成中文标签）：源级优先，其次 feed / channel 上的 hint。
 * 多个不同取值时显示「首个 +N」，避免把多栏目源说成单一分类。
 */
function sourceHints(source: Source): { category: string; kind: string } {
  const cfg = source.config ?? {};
  const feeds = Array.isArray(cfg.feeds) ? (cfg.feeds as Array<Record<string, unknown>>) : [];
  const channels = Array.isArray(cfg.channels) ? (cfg.channels as unknown[]) : [];
  const pick = (key: "categoryHint" | "kindHint"): string => {
    const values = [
      cfg[key],
      ...feeds.map((f) => f?.[key]),
      ...channels.map((c) => (c && typeof c === "object" ? (c as Record<string, unknown>)[key] : undefined)),
    ]
      .filter((v): v is string => typeof v === "string" && Boolean(v.trim()))
      .map((v) => v.trim());
    const unique = [...new Set(values)];
    if (!unique.length) return "";
    const labelOf = (v: string) => (key === "categoryHint" ? categoryHintLabel(v) : (t(KIND_LABEL[v] ?? v)));
    if (unique.length === 1) return labelOf(unique[0]!);
    return `${labelOf(unique[0]!)} +${unique.length - 1}`;
  };
  const fixed = typeof cfg.fixedCategory === "string" ? cfg.fixedCategory : DEFAULT_FIXED_CATEGORIES[source.id];
  return { category: fixed ? t("固定 · {v}", { v: categoryHintLabel(fixed) }) : pick("categoryHint"), kind: pick("kindHint") };
}

type OpsTab = "sources" | "runs" | "quality" | "retention" | "external";
type FeedRow = {
  url: string;
  limit: string;
  categoryHint: string;
  kindHint: string;
  titleKeywords: string;
  excludeTitleKeywords: string;
  includeCategories: string;
  excludeCategories: string;
};

function feedToRow(feed: Record<string, unknown>): FeedRow {
  return {
    url: typeof feed.url === "string" ? feed.url : "",
    limit: typeof feed.limit === "number" ? String(feed.limit) : "30",
    categoryHint: typeof feed.categoryHint === "string" ? feed.categoryHint : "",
    kindHint: typeof feed.kindHint === "string" ? feed.kindHint : "",
    titleKeywords: Array.isArray(feed.titleKeywords) ? (feed.titleKeywords as string[]).join(", ") : "",
    excludeTitleKeywords: Array.isArray(feed.excludeTitleKeywords) ? (feed.excludeTitleKeywords as string[]).join(", ") : "",
    includeCategories: Array.isArray(feed.includeCategories) ? (feed.includeCategories as string[]).join(", ") : "",
    excludeCategories: Array.isArray(feed.excludeCategories) ? (feed.excludeCategories as string[]).join(", ") : "",
  };
}

const EMPTY_FEED_ROW: FeedRow = { url: "", limit: "30", categoryHint: "", kindHint: "", titleKeywords: "", excludeTitleKeywords: "", includeCategories: "", excludeCategories: "" };

function splitKeywords(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 分类下拉：按大类分组，覆盖全部分类；未知的历史值也能原样显示 */
function CategoryHintSelect({
  value,
  onChange,
  className,
  emptyLabel = t("分类：自动识别"),
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  emptyLabel?: string;
  ariaLabel?: string;
}) {
  const known = Boolean(value && value in CATEGORY_LABEL);
  return (
    <NativeSelect value={value} onChange={(e) => onChange(e.target.value)} className={className} aria-label={ariaLabel}>
      <NativeSelectOption value="">{emptyLabel}</NativeSelectOption>
      {value && !known && <NativeSelectOption value={value}>{value}{t("（未知分类）")}</NativeSelectOption>}
      {CATEGORY_HINT_GROUPS.map((group) => (
        <NativeSelectOptGroup key={group.label} label={t(group.label)}>
          {group.options.map((opt) => (
            <NativeSelectOption key={opt.value} value={opt.value} title={t(opt.desc)}>
              {t(opt.label)}
            </NativeSelectOption>
          ))}
        </NativeSelectOptGroup>
      ))}
    </NativeSelect>
  );
}

function SourceInlineEditor({
  source,
  onSave,
  onDelete,
  onCancel,
}: {
  source: Source;
  onSave: (patch: { name: string; interval_sec: number; config: Record<string, unknown> }) => Promise<boolean>;
  onDelete?: () => Promise<boolean>;
  onCancel: () => void;
}) {
  const cfg = source.config ?? {};
  const feeds = Array.isArray(cfg.feeds) ? (cfg.feeds as Array<Record<string, unknown>>) : [];
  const channels = Array.isArray(cfg.channels) ? (cfg.channels as unknown[]).filter((c) => typeof c === "string") : [];

  const [name, setName] = useState(source.name);
  const [intervalSec, setIntervalSec] = useState(source.interval_sec);
  const [kindHint, setKindHint] = useState(typeof cfg.kindHint === "string" ? cfg.kindHint : "");
  const [categoryHint, setCategoryHint] = useState(typeof cfg.categoryHint === "string" ? cfg.categoryHint : "");
  const [fixedCategory, setFixedCategory] = useState(typeof cfg.fixedCategory === "string" ? cfg.fixedCategory : DEFAULT_FIXED_CATEGORIES[source.id] ?? "");
  const [feedRows, setFeedRows] = useState<FeedRow[]>(() =>
    feeds.length ? feeds.map(feedToRow) : [{ ...EMPTY_FEED_ROW }],
  );
  const [tgChannels, setTgChannels] = useState(channels.join(", "));
  const [showJson, setShowJson] = useState(source.kind !== "rss" && source.kind !== "telegram" && source.kind !== "linuxdo");
  const [rawJson, setRawJson] = useState(() => JSON.stringify(cfg, null, 2));
  const [jsonErr, setJsonErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  const buildNextConfig = (): Record<string, unknown> | null => {
    setJsonErr(null);
    let base: Record<string, unknown>;
    if (showJson) {
      try {
        const parsed = JSON.parse(rawJson);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setJsonErr(t("JSON 必须是对象 {}"));
          return null;
        }
        base = parsed as Record<string, unknown>;
      } catch (e) {
        setJsonErr(e instanceof Error ? e.message : t("JSON 语法错误"));
        return null;
      }
    } else {
      base = { ...cfg };
    }

    if (kindHint.trim()) base.kindHint = kindHint.trim();
    else delete base.kindHint;

    if (categoryHint.trim()) base.categoryHint = categoryHint.trim();
    else delete base.categoryHint;
    // Empty is explicit opt-out, so a built-in default does not silently reappear.
    base.fixedCategory = fixedCategory.trim();

    if (!showJson && source.kind === "rss") {
      base.feeds = feedRows.map((row, i) => {
        const prev = feeds[i] ?? {};
        const fallbackId = i === 0 ? source.id.replace(/^rss-/, "") : `${source.id.replace(/^rss-/, "")}-${i + 1}`;
        const next: Record<string, unknown> = {
          ...prev,
          id: typeof prev.id === "string" && prev.id ? prev.id : fallbackId,
          url: row.url.trim(),
          limit: Math.max(1, Math.min(100, Number(row.limit) || 30)),
        };
        if (row.categoryHint.trim()) next.categoryHint = row.categoryHint.trim();
        else delete next.categoryHint;
        if (row.kindHint.trim()) next.kindHint = row.kindHint.trim();
        else delete next.kindHint;
        for (const key of ["titleKeywords", "excludeTitleKeywords", "includeCategories", "excludeCategories"] as const) {
          const values = splitKeywords(row[key]);
          if (values.length) next[key] = values;
          else delete next[key];
        }
        return next;
      });
    }

    if (!showJson && source.kind === "telegram") {
      base.channels = tgChannels
        .split(/[,，\s]+/)
        .map((s) => s.replace(/^@/, "").trim())
        .filter(Boolean);
    }

    return base;
  };

  const updateFeed = (index: number, patch: Partial<FeedRow>) => {
    setFeedRows((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const handleSave = async () => {
    const nextConfig = buildNextConfig();
    if (!nextConfig || !name.trim()) return;
    setSaving(true);
    try {
      const ok = await onSave({ name: name.trim(), interval_sec: intervalSec, config: nextConfig });
      if (ok) onCancel();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Pencil className="size-4 text-muted-foreground" /> {t("编辑数据源")}
        </CardTitle>
        <CardDescription className="font-mono">{source.id}</CardDescription>
        <CardAction>
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={() => {
              if (!showJson) {
                const built = buildNextConfig();
                if (built) setRawJson(JSON.stringify(built, null, 2));
              }
              setShowJson((v) => !v);
            }}
          >
            {showJson ? t("切回表单编辑") : t("高级 JSON 配置")}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field>
              <FieldLabel htmlFor={`src-name-${source.id}`}>{t("显示名称")}</FieldLabel>
              <Input id={`src-name-${source.id}`} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`src-interval-${source.id}`}>{t("采集周期")}</FieldLabel>
              <NativeSelect
                id={`src-interval-${source.id}`}
                value={intervalSec}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
              >
                {!INTERVAL_OPTIONS.some((o) => o.sec === intervalSec) && (
                  <NativeSelectOption value={intervalSec}>{formatInterval(intervalSec)}</NativeSelectOption>
                )}
                {INTERVAL_OPTIONS.map((o) => (
                  <NativeSelectOption key={o.sec} value={o.sec}>
                    {o.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor={`src-kind-${source.id}`}>{t("源级兜底用途（feed 未指定时生效）")}</FieldLabel>
              <NativeSelect id={`src-kind-${source.id}`} value={kindHint} onChange={(e) => setKindHint(e.target.value)}>
                {KIND_HINT_OPTIONS.map((o) => (
                  <NativeSelectOption key={o.value} value={o.value}>
                    {o.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel>{t("兜底分类（内容识别不出时采用）")}</FieldLabel>
              <CategoryHintSelect value={categoryHint} onChange={setCategoryHint} ariaLabel={t("兜底分类（内容识别不出时采用）")} />
            </Field>
          </div>

          <Alert>
            <ShieldCheck />
            <AlertTitle>{t("固定分类（硬规则）")}</AlertTitle>
            <AlertDescription>
              <p>{t("选定后，该源资源固定归入此类，优先于关键词、RSS 提示和 AI（单条人工纠正除外）；保存时同步重整历史条目，不触发 AI 或推送。启停和收藏不受影响。取消固定后，新条目恢复自动分类，已有条目保持原分类。")}</p>
              <Field className="mt-3 max-w-sm">
                <FieldLabel>{t("固定分类")}</FieldLabel>
                <CategoryHintSelect value={fixedCategory} onChange={setFixedCategory} emptyLabel={t("不固定 · 按内容自动分类")} ariaLabel={t("固定分类")} />
                {source.id === "linuxdo-resource" && <FieldDescription>{t("资源荟萃推荐：网盘资源；不会再混进真福利。")}</FieldDescription>}
              </Field>
            </AlertDescription>
          </Alert>

          {!showJson && source.kind === "rss" && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-muted-foreground">
                  {t("订阅地址（{n} 条）· 每条可单独指定分类/用途，留空则用源级兜底", { n: feedRows.length })}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setFeedRows((rows) => [...rows, { ...EMPTY_FEED_ROW }])}
                >
                  <Plus /> {t("添加订阅地址")}
                </Button>
              </div>
              {feedRows.map((row, i) => (
                <FieldGroup key={i} className="gap-4 rounded-lg border p-4">
                  <div className="grid gap-4 sm:grid-cols-12">
                    <Field className="sm:col-span-6">
                      <FieldLabel htmlFor={`feed-url-${source.id}-${i}`}>{t("RSS / Atom 地址 #{n}", { n: i + 1 })}</FieldLabel>
                      <Input
                        id={`feed-url-${source.id}-${i}`}
                        value={row.url}
                        onChange={(e) => updateFeed(i, { url: e.target.value })}
                        placeholder="https://example.com/rss.xml"
                        className="font-mono"
                      />
                    </Field>
                    <Field className="sm:col-span-2">
                      <FieldLabel htmlFor={`feed-limit-${source.id}-${i}`}>{t("每次条数")}</FieldLabel>
                      <Input
                        id={`feed-limit-${source.id}-${i}`}
                        type="number"
                        min={1}
                        max={100}
                        value={row.limit}
                        onChange={(e) => updateFeed(i, { limit: e.target.value })}
                        className="tabular-nums"
                      />
                    </Field>
                    <Field className="sm:col-span-2">
                      <FieldLabel>{t("分类")}</FieldLabel>
                      <CategoryHintSelect value={row.categoryHint} onChange={(v) => updateFeed(i, { categoryHint: v })} ariaLabel={t("分类")} />
                    </Field>
                    <Field className="sm:col-span-2">
                      <FieldLabel htmlFor={`feed-kind-${source.id}-${i}`}>{t("用途")}</FieldLabel>
                      <NativeSelect
                        id={`feed-kind-${source.id}-${i}`}
                        value={row.kindHint}
                        onChange={(e) => updateFeed(i, { kindHint: e.target.value })}
                      >
                        {KIND_HINT_OPTIONS.map((o) => (
                          <NativeSelectOption key={o.value} value={o.value}>
                            {o.label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                  </div>
                  <div className="flex flex-wrap items-end gap-4">
                    <Field className="min-w-48 flex-1">
                      <FieldLabel htmlFor={`feed-kw-${source.id}-${i}`}>{t("标题必含关键词（逗号分隔，留空全收）")}</FieldLabel>
                      <Input
                        id={`feed-kw-${source.id}-${i}`}
                        value={row.titleKeywords}
                        onChange={(e) => updateFeed(i, { titleKeywords: e.target.value })}
                        placeholder={t("如：免费, 限免, free")}
                      />
                    </Field>
                    {feedRows.length > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setFeedRows((rows) => rows.filter((_, x) => x !== i))}
                      >
                        <Trash2 /> {t("删除这条")}
                      </Button>
                    )}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    {[
                      { key: "includeCategories" as const, label: t("只采这些 RSS 栏目"), placeholder: "info, promotion" },
                      { key: "excludeCategories" as const, label: t("排除这些 RSS 栏目"), placeholder: "trade, discussion" },
                      { key: "excludeTitleKeywords" as const, label: t("标题排除词"), placeholder: t("求助, 广告, 招募") },
                    ].map((field) => (
                      <Field key={field.key}>
                        <FieldLabel htmlFor={`feed-${field.key}-${source.id}-${i}`}>{field.label}</FieldLabel>
                        <Input
                          id={`feed-${field.key}-${source.id}-${i}`}
                          value={row[field.key]}
                          onChange={(event) => updateFeed(i, { [field.key]: event.target.value })}
                          placeholder={field.placeholder}
                        />
                      </Field>
                    ))}
                  </div>
                  <FieldDescription>{t("逗号分隔，排除优先。这些栏目是原站 RSS 标签，不是本站分类；采集过滤从下次采集起生效，不删除历史资源。")}</FieldDescription>
                </FieldGroup>
              ))}
            </div>
          )}

          {!showJson && source.kind === "telegram" && (
            <Field>
              <FieldLabel htmlFor={`src-tg-${source.id}`}>{t("Telegram 公开频道名（逗号或空格分隔）")}</FieldLabel>
              <Input
                id={`src-tg-${source.id}`}
                value={tgChannels}
                onChange={(e) => setTgChannels(e.target.value)}
                placeholder="zaihuapd, vps_offers"
                className="font-mono"
              />
            </Field>
          )}

          {showJson && (
            <Field data-invalid={jsonErr ? true : undefined}>
              <FieldLabel htmlFor={`src-json-${source.id}`}>{t("源 config JSON（可直接增删栏目 / feeds / 过滤参数）")}</FieldLabel>
              <Textarea
                id={`src-json-${source.id}`}
                rows={8}
                value={rawJson}
                onChange={(e) => setRawJson(e.target.value)}
                aria-invalid={jsonErr ? true : undefined}
                className="field-sizing-fixed font-mono"
              />
              {jsonErr && <FieldError>{jsonErr}</FieldError>}
            </Field>
          )}
        </FieldGroup>
      </CardContent>
      <CardFooter className="flex-wrap justify-between gap-2 border-t">
        <div>
          {!source.builtIn && onDelete && (
            <Button
              type="button"
              variant={confirmDel ? "destructive" : "outline"}
              onClick={async () => {
                if (!confirmDel) {
                  setConfirmDel(true);
                  return;
                }
                const ok = await onDelete();
                if (ok) onCancel();
              }}
            >
              <Trash2 /> {confirmDel ? t("再点一次确认删除") : t("删除自定义源")}
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            <X /> {t("取消")}
          </Button>
          <Button
            type="button"
            disabled={saving || !name.trim() || (!showJson && source.kind === "rss" && feedRows.some((row) => !/^https?:\/\//i.test(row.url.trim())))}
            onClick={() => void handleSave()}
          >
            {saving ? <Spinner /> : <Check />} {t("保存配置")}
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}

export function OpsPanel({
  sources,
  runs,
  sourceName,
  onCollectSource,
  onToggleSource,
  onChangeInterval,
  onAddRss,
  onClassificationChanged,
  onUpdateSource,
  onDeleteSource,
  onNotify,
}: {
  sources: Source[];
  runs: Run[];
  sourceName: (id: string) => string;
  onCollectSource: (id: string) => Promise<void>;
  onToggleSource: (id: string, enabled: boolean) => Promise<void>;
  onChangeInterval: (id: string, sec: number) => Promise<void>;
  onAddRss: (name: string, url: string, intervalSec: number, kindHint?: string, categoryHint?: string, fixedCategory?: string) => Promise<void>;
  onClassificationChanged?: () => void;
  onUpdateSource: (id: string, patch: { name?: string; interval_sec?: number; config?: Record<string, unknown> }) => Promise<boolean>;
  onDeleteSource: (id: string) => Promise<boolean>;
  onNotify?: (msg: string) => void;
}) {
  const [subTab, setSubTab] = useState<OpsTab>("sources");
  const [externalTools, setExternalTools] = useState<{ epicClaimer: { url: string } | null } | null>(null);
  const [filterText, setFilterText] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "ok" | "error" | "disabled">("all");
  const [runningIds, setRunningIds] = useState<string[]>([]);
  const isRunning = (id: string) => runningIds.includes(id);
  const runSourceWithLock = async (id: string) => {
    setRunningIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    try {
      await onCollectSource(id);
    } finally {
      setRunningIds((prev) => prev.filter((x) => x !== id));
    }
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const editingSource = sources.find((source) => source.id === editingId);
  useEffect(() => {
    if (editingId) editorRef.current?.scrollIntoView({ block: "nearest" });
  }, [editingId]);
  const [showAddRss, setShowAddRss] = useState(false);
  const [rssName, setRssName] = useState("");
  const [rssUrl, setRssUrl] = useState("");
  const [rssInterval, setRssInterval] = useState(1800);
  const [rssKindHint, setRssKindHint] = useState("");
  const [rssCategoryHint, setRssCategoryHint] = useState("");
  const [rssFixedCategory, setRssFixedCategory] = useState("");
  const [addingRss, setAddingRss] = useState(false);
  const [showIngestGuide, setShowIngestGuide] = useState(false);
  const [cookieStatus, setCookieStatus] = useState<{
    runnerUrl: string;
    xhsProxy: string;
    sites: Record<
      "zhihu" | "xhs" | "xiaoheihe" | "nga" | "weibo",
      { site: "zhihu" | "xhs" | "xiaoheihe" | "nga" | "weibo"; configured: boolean; count: number; keyNames: string[]; hasAuthHint: boolean; updatedAt: string | null }
    >;
  } | null>(null);
  const [cookieInputs, setCookieInputs] = useState<Record<"zhihu" | "xhs" | "xiaoheihe" | "nga" | "weibo", string>>({
    zhihu: "",
    xhs: "",
    xiaoheihe: "",
    nga: "",
    weibo: "",
  });
  const [runnerUrlInput, setRunnerUrlInput] = useState("http://172.17.0.1:18790");
  const [xhsProxyInput, setXhsProxyInput] = useState("");
  const [cookieBusy, setCookieBusy] = useState<string | null>(null);
  const [runnerTest, setRunnerTest] = useState<{ ok?: boolean; busy?: boolean; chrome?: boolean; error?: string } | null>(null);

  const loadCookieStatus = async () => {
    try {
      const r = await fetch("/api/cookies");
      if (!r.ok) return;
      const d = (await r.json()) as NonNullable<typeof cookieStatus>;
      setCookieStatus(d);
      setRunnerUrlInput(d.runnerUrl || "http://172.17.0.1:18790");
      setXhsProxyInput(d.xhsProxy || "");
    } catch { /* ignore */ }
  };

  useEffect(() => {
    void loadCookieStatus();
  }, []);

  useEffect(() => {
    let alive = true;
    fetch("/api/external-tools")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive) setExternalTools(d as { epicClaimer: { url: string } | null }); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const saveCookiePatch = async (
    patch: { runnerUrl?: string; xhsProxy?: string; cookies?: Partial<Record<"zhihu" | "xhs" | "xiaoheihe" | "nga" | "weibo", string>> },
    busyKey: string,
    clearKey?: "zhihu" | "xhs" | "xiaoheihe" | "nga" | "weibo",
  ): Promise<boolean> => {
    setCookieBusy(busyKey);
    try {
      const r = await fetch("/api/cookies", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      const d = (await r.json().catch(() => ({}))) as NonNullable<typeof cookieStatus> & { error?: string };
      if (!r.ok) {
        onNotify?.(d.error ?? t("保存失败"));
        return false;
      }
      setCookieStatus(d);
      setRunnerUrlInput(d.runnerUrl || "");
      setXhsProxyInput(d.xhsProxy || "");
      if (clearKey) setCookieInputs((prev) => ({ ...prev, [clearKey]: "" }));
      onNotify?.(t("Cookie 托管配置已保存"));
      return true;
    } finally {
      setCookieBusy(null);
    }
  };

  const testCookieRunner = async () => {
    setCookieBusy("test-runner");
    try {
      const r = await fetch("/api/cookies/test-runner", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runnerUrl: runnerUrlInput }),
      });
      const d = (await r.json().catch(() => ({}))) as NonNullable<typeof runnerTest>;
      setRunnerTest(d);
      onNotify?.(d.ok ? t("VPS Cookie 执行器在线且已就绪") : t("执行器未连接：") + (d.error ?? t("检查端口/服务")));
    } finally {
      setCookieBusy(null);
    }
  };
  const [helperUrl, setHelperUrl] = useState(() => {
    try {
      return localStorage.getItem("radar_loopback_helper") || "http://127.0.0.1:18789";
    } catch {
      return "http://127.0.0.1:18789";
    }
  });
  const [ingestTokenInput, setIngestTokenInput] = useState("");

  const siteKeyOf = (id: string) => (id.startsWith("zhihu") ? "zhihu" : id.startsWith("xhs") ? "xhs" : "xiaoheihe");

  const startLoopbackLogin = async (sourceId: string) => {
    const base = helperUrl.replace(/\/+$/, "");
    const site = siteKeyOf(sourceId);
    try {
      const probe = await fetch(base + "/status", { signal: AbortSignal.timeout(1500) });
      if (!probe.ok) throw new Error("not ok");
    } catch {
      setShowIngestGuide(true);
      onNotify?.(t("未检测到本机回环助手（请按下方指引先启动，Cookie 绝不上传）"));
      return;
    }
    const target = new URL(base + "/login");
    target.searchParams.set("site", site);
    target.searchParams.set("server", window.location.origin);
    target.searchParams.set("return_to", window.location.href.split("#")[0] ?? window.location.origin);
    if (ingestTokenInput.trim()) target.searchParams.set("token", ingestTokenInput.trim());
    window.open(target.toString(), "_blank", "noopener");
  };

  const buildUserscript = () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8788";
    const tok = ingestTokenInput.trim() || t("请替换为你的 INGEST_TOKEN");
    return `// ==UserScript==
// @name         Freebie Radar 零 Cookie 上传采集助手
// @namespace    https://github.com/ZiChuanLan/freebie-radar
// @version      0.1.0
// @description  仅读取当前搜索页公开帖子标题与链接发送到你自己的 Freebie Radar，Cookie 绝不离开浏览器
// @match        https://www.xiaohongshu.com/search_result*
// @match        https://www.zhihu.com/search*
// @match        https://www.xiaoheihe.cn/app/bbs/*
// @grant        GM_xmlhttpRequest
// ==/UserScript==
(function () {
  const SERVER = ${JSON.stringify(origin)};
  const TOKEN = ${JSON.stringify(tok)};
  function push(sourceId, items) {
    if (!items.length) return;
    GM_xmlhttpRequest({
      method: "POST",
      url: SERVER + "/api/ingest",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN },
      data: JSON.stringify({ sourceId, items }),
      onload: (r) => console.log("[FreebieRadar]", sourceId, r.status, r.responseText),
    });
  }
  setTimeout(() => {
    const h = location.hostname;
    if (h.includes("xiaohongshu")) {
      const items = [...document.querySelectorAll("section.note-item")].map((c) => {
        const a = c.querySelector('a.cover, a[href*="/explore/"], a[href*="/search_result/"]');
        const t = c.querySelector(".title span, .footer .title, .title");
        const img = c.querySelector("img");
        return a && t ? { externalId: a.href, url: a.href, title: t.textContent.trim(), summary: "", imageUrl: img?.src || "" } : null;
      }).filter((x) => x && x.title && x.url);
      push("xhs-search", items);
    } else if (h.includes("zhihu")) {
      const items = [...document.querySelectorAll(".SearchResult-Card, .List-item")].map((c) => {
        const a = c.querySelector("h2 a, .ContentItem-title a");
        const t = c.querySelector(".RichText");
        const img = c.querySelector("img");
        return a ? { externalId: a.href, url: a.href, title: a.textContent.trim(), summary: (t?.textContent || "").trim().slice(0, 300), imageUrl: img?.getAttribute("data-original") || img?.src || "" } : null;
      }).filter((x) => x && x.title && x.url);
      push("zhihu-search", items);
    }
  }, 3500);
})();`;
  };

  const visibleSources = sources.filter((s) => {
    if (filterText && !(s.name + " " + s.id + " " + s.kind).toLowerCase().includes(filterText.toLowerCase())) {
      return false;
    }
    if (statusFilter === "disabled") return !s.enabled;
    if (statusFilter === "error") return s.last_status === "failed" || s.last_status === "degraded";
    if (statusFilter === "ok") return s.enabled && s.last_status === "ok";
    return true;
  });

  const enabledCount = sources.filter((s) => s.enabled).length;
  const errorCount = sources.filter((s) => s.enabled && (s.last_status === "failed" || s.last_status === "degraded")).length;

  const [retention, setRetention] = useState<RetentionSettings | null>(null);
  const [retCounts, setRetCounts] = useState<{ total: number; active: number; ignored: number; starred: number; softDeleted: number } | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [cleanPreview, setCleanPreview] = useState<Record<string, number> | null>(null);


  // 来源质量榜：按源的 AI 留存率看谁在浪费采集与 AI 额度
  const [qualityDays, setQualityDays] = useState(7);
  const [quality, setQuality] = useState<SourceQuality[] | null>(null);
  const [qualityLoading, setQualityLoading] = useState(false);
  useEffect(() => {
    setQualityLoading(true);
    fetch("/api/source-quality?days=" + qualityDays)
      .then((r) => r.json())
      .then((j: { sources: SourceQuality[] }) => setQuality(j.sources))
      .catch(() => setQuality(null))
      .finally(() => setQualityLoading(false));
  }, [qualityDays, sources]);
  useEffect(() => {
    fetch("/api/retention")
      .then((r) => r.json())
      .then((j: { settings: RetentionSettings; counts: typeof retCounts }) => {
        setRetention(j.settings);
        setRetCounts(j.counts);
      })
      .catch(() => undefined);
  }, []);

  const saveRetentionField = async (patch: Partial<RetentionSettings>) => {
    if (!retention) return;
    setRetention({ ...retention, ...patch });
    const r = await fetch("/api/retention", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (r.ok) {
      const j = (await r.json()) as { settings: RetentionSettings; counts: typeof retCounts };
      setRetention(j.settings);
      setRetCounts(j.counts);
      onNotify?.(t("保留策略已保存"));
    } else {
      onNotify?.(t("保存失败"));
    }
  };

  const previewCleanup = async () => {
    const r = await fetch("/api/retention/preview", { method: "POST" });
    if (r.ok) setCleanPreview(((await r.json()) as { deleted: Record<string, number> }).deleted);
  };

  const doCleanup = async () => {
    setCleaning(true);
    try {
      const r = await fetch("/api/retention/run", { method: "POST" });
      if (r.ok) {
        const j = (await r.json()) as { deleted: Record<string, number>; counts: typeof retCounts };
        setCleanPreview(j.deleted);
        setRetCounts(j.counts);
        onNotify?.(t("清理完成"));
      }
    } finally {
      setCleaning(false);
    }
  };

  return (
    <div className="@container flex min-w-0 flex-col gap-6">
      {/* 子页签 + 概览 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={subTab} onValueChange={(v) => setSubTab(v as OpsTab)} className="max-w-full overflow-x-auto">
          <TabsList>
            {[
              { key: "sources" as OpsTab, label: t("数据源 ({n}/{total})", { n: enabledCount, total: sources.length }), icon: Rss },
              { key: "runs" as OpsTab, label: t("采集记录 ({n})", { n: runs.length }), icon: Activity },
              { key: "quality" as OpsTab, label: t("来源质量榜"), icon: Gauge },
              { key: "retention" as OpsTab, label: t("数据保留与清理"), icon: Database },
              { key: "external" as OpsTab, label: t("外部检索源"), icon: Globe },
            ].map((tab) => (
              <TabsTrigger key={tab.key} value={tab.key}>
                <tab.icon />
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            {t("异常源")}{" "}
            <Badge variant={errorCount > 0 ? "alert" : "deal"} className="tabular-nums">{errorCount}</Badge>
          </span>
          {retCounts && (
            <span className="flex items-center gap-1.5">
              {t("在库")} <Badge variant="secondary" className="tabular-nums">{retCounts.total}</Badge>
            </span>
          )}
        </div>
      </div>

      {externalTools?.epicClaimer && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ExternalLink className="size-4 text-muted-foreground" /> {t("外部工具")}
            </CardTitle>
            <CardDescription>{t("Epic 喜加一领取器 · 独立项目（自带面板，领取与验证都在那边）")}</CardDescription>
            <CardAction>
              <Button asChild variant="outline" size="sm">
                <a href={externalTools.epicClaimer.url} target="_blank" rel="noreferrer">
                  {t("打开领取器")} <ExternalLink />
                </a>
              </Button>
            </CardAction>
          </CardHeader>
        </Card>
      )}

      {subTab === "sources" && (
        <div className="flex flex-col gap-6">
          {/* 工具栏：搜索 + 状态筛选 + 操作 */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder={t("搜源名称 / 类型…")}
                aria-label={t("搜源名称 / 类型…")}
                className="w-full sm:w-64"
              />
              <ToggleGroup
                type="single"
                variant="outline"
                value={statusFilter}
                onValueChange={(v) => { if (v) setStatusFilter(v as typeof statusFilter); }}
                className="flex-wrap"
              >
                {(["all", "ok", "error", "disabled"] as const).map((k) => (
                  <ToggleGroupItem key={k} value={k}>
                    {k === "all" ? t("全部 ({n})", { n: sources.length }) : k === "ok" ? t("正常") : k === "error" ? t("异常 ({n})", { n: errorCount }) : t("已禁用")}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowIngestGuide((v) => !v)}>
                <KeyRound /> {showIngestGuide ? t("收起 Cookie 托管") : t("Cookie 托管（知乎/小红书/小黑盒/NGA）")}
              </Button>
              <Button type="button" size="sm" onClick={() => setShowAddRss((v) => !v)}>
                <Plus /> {showAddRss ? t("收起") : t("添加 RSS / Atom")}
              </Button>
            </div>
          </div>

          {showIngestGuide && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <KeyRound className="size-4 text-muted-foreground" />
                  {t("VPS Cookie 托管采集（按需拉起无头 Chrome，抓完立即释放，平时 0 MB 内存）")}
                </CardTitle>
                {runnerTest && (
                  <CardAction>
                    <Badge variant={runnerTest.ok ? "deal" : "alert"}>
                      {runnerTest.ok ? t("执行器在线") + (runnerTest.chrome ? t(" · Chrome 就绪") : "") : t("未连通：") + (runnerTest.error ?? t("离线"))}
                    </Badge>
                  </CardAction>
                )}
              </CardHeader>
              <CardContent>
                <FieldGroup>
                  {/* 执行器地址与小红书代理 */}
                  <div className="grid gap-4 sm:grid-cols-12 sm:items-end">
                    <Field className="sm:col-span-5">
                      <FieldLabel htmlFor="ops-runner-url">{t("VPS 执行器地址（仅内网/Docker 网桥监听）")}</FieldLabel>
                      <Input
                        id="ops-runner-url"
                        value={runnerUrlInput}
                        onChange={(e) => setRunnerUrlInput(e.target.value)}
                        placeholder="http://172.17.0.1:18790"
                        className="font-mono"
                      />
                    </Field>
                    <Field className="sm:col-span-4">
                      <FieldLabel htmlFor="ops-xhs-proxy">{t("小红书国内代理出口（海外 VPS 必填，如 http://47.110.65.20:8888）")}</FieldLabel>
                      <Input
                        id="ops-xhs-proxy"
                        value={xhsProxyInput}
                        onChange={(e) => setXhsProxyInput(e.target.value)}
                        placeholder="http://47.110.65.20:8888"
                        className="font-mono"
                      />
                    </Field>
                    <div className="flex items-center gap-2 sm:col-span-3">
                      <Button
                        type="button"
                        disabled={cookieBusy !== null}
                        onClick={() => void saveCookiePatch({ runnerUrl: runnerUrlInput, xhsProxy: xhsProxyInput }, "save-net")}
                        className="flex-1"
                      >
                        {cookieBusy === "save-net" ? <Spinner /> : t("保存线路")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={cookieBusy !== null}
                        onClick={() => void testCookieRunner()}
                      >
                        {cookieBusy === "test-runner" ? <Spinner /> : t("测连通")}
                      </Button>
                    </div>
                  </div>

                  <FieldSeparator />

                  {/* 登录态站点 Cookie 粘贴卡 */}
                  <div className="grid gap-4 lg:grid-cols-2">
                    {(
                      [
                        { key: "zhihu" as const, sourceId: "zhihu-search", title: t("知乎（zhihu.com）"), hint: t("关键字段：z_c0 / d_c0") },
                        { key: "xhs" as const, sourceId: "xhs-search", title: t("小红书（xiaohongshu.com）"), hint: t("关键字段：web_session / a1") },
                        { key: "xiaoheihe" as const, sourceId: "xiaoheihe-search", title: t("小黑盒（xiaoheihe.cn）"), hint: t("关键字段：user_token / x_app_id") },
                        {
                          key: "nga" as const,
                          sourceId: "nga-deals",
                          title: t("NGA（bbs.nga.cn）"),
                          hint: t("关键字段：ngaPassportUid / ngaPassportCid（HTTP 直连，无需执行器）"),
                        },
                        {
                          key: "weibo" as const,
                          sourceId: "weibo-freebies",
                          title: t("微博（weibo.com）"),
                          hint: t("关键字段：SUB / SUBP（PC 端 ajax 直连，无需执行器）"),
                        },
                      ] as const
                    ).map((site) => {
                      const st = cookieStatus?.sites[site.key];
                      const draft = cookieInputs[site.key];
                      return (
                        <div key={site.key} className="flex flex-col gap-3 rounded-lg border p-4">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium">{site.title}</span>
                            {st?.configured ? (
                              <Badge
                                variant={st.hasAuthHint ? "deal" : "code"}
                                title={t("已保存字段：{fields}", { fields: st.keyNames.join(", ") })}
                              >
                                {t("已托管 {n} 项", { n: st.count })}{st.hasAuthHint ? t(" · 含登录态") : t(" · 待核对")}
                              </Badge>
                            ) : (
                              <Badge variant="secondary">{t("未配置")}</Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {st?.configured && st.updatedAt ? t("更新于 {when} · {fields}", { when: timeAgo(st.updatedAt), fields: st.keyNames.slice(0, 4).join(", ") }) : t(site.hint)}
                          </p>
                          <Textarea
                            rows={3}
                            value={draft}
                            onChange={(e) => setCookieInputs((prev) => ({ ...prev, [site.key]: e.target.value }))}
                            placeholder={t("粘贴 Request Cookie 字符串（a=1; b=2）或 Cookie-Editor 导出的 JSON 数组（保存后不回显明文）")}
                            aria-label={site.title}
                            className="field-sizing-fixed font-mono"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                size="sm"
                                disabled={!draft.trim() || cookieBusy !== null}
                                onClick={() => void saveCookiePatch({ cookies: { [site.key]: draft } }, `save-${site.key}`, site.key)}
                              >
                                {cookieBusy === `save-${site.key}` ? <Spinner /> : t("保存")}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={(!draft.trim() && !st?.configured) || cookieBusy !== null || isRunning(site.sourceId)}
                                onClick={async () => {
                                  if (draft.trim()) {
                                    const ok = await saveCookiePatch({ cookies: { [site.key]: draft } }, `run-${site.key}`, site.key);
                                    if (!ok) return;
                                  }
                                  await runSourceWithLock(site.sourceId);
                                }}
                              >
                                {isRunning(site.sourceId) ? <Spinner /> : <Play />}
                                {t("立即采集")}
                              </Button>
                            </div>
                            {st?.configured && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={cookieBusy !== null}
                                onClick={() => void saveCookiePatch({ cookies: { [site.key]: "" } }, `del-${site.key}`, site.key)}
                              >
                                <Trash2 /> {t("清空")}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <Collapsible className="rounded-lg border">
                    <CollapsibleTrigger asChild>
                      <Button type="button" variant="ghost" className="w-full justify-start">
                        {t("备用：本机回环助手 / 油猴脚本（Cookie 留在本机时使用）")}
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="flex flex-col gap-4 border-t p-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <Field>
                            <FieldLabel htmlFor="ops-helper-url">{t("本机回环助手地址")}</FieldLabel>
                            <Input
                              id="ops-helper-url"
                              value={helperUrl}
                              onChange={(e) => {
                                setHelperUrl(e.target.value);
                                try {
                                  localStorage.setItem("radar_loopback_helper", e.target.value);
                                } catch { /* ignore */ }
                              }}
                              className="font-mono"
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="ops-ingest-token">{t("可选回传 INGEST_TOKEN（留空则用本机助手 .env）")}</FieldLabel>
                            <Input
                              id="ops-ingest-token"
                              type="password"
                              value={ingestTokenInput}
                              onChange={(e) => setIngestTokenInput(e.target.value)}
                              placeholder={t("若本机 .env 已配 INGEST_TOKEN 可留空")}
                              className="font-mono"
                            />
                          </Field>
                        </div>
                        <div className="flex flex-col gap-2">
                          <span className="text-sm text-muted-foreground">{t("方式 A（本机回环服务，平时无常驻浏览器）：")}</span>
                          <code className="rounded-md bg-muted px-3 py-2 font-mono text-sm break-all">
                            SERVER_URL={typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8788"} node scripts/pw-collect.mjs serve
                          </code>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                void navigator.clipboard?.writeText(
                                  `SERVER_URL=${window.location.origin} node scripts/pw-collect.mjs serve`,
                                );
                                onNotify?.(t("已复制回环助手启动命令"));
                              }}
                            >
                              <Copy /> {t("复制命令")}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                void navigator.clipboard?.writeText(buildUserscript());
                                onNotify?.(t("已复制 Tampermonkey 油猴脚本（免装 Playwright）"));
                              }}
                            >
                              <Copy /> {t("复制油猴脚本（方式 B · 免装 Node）")}
                            </Button>
                          </div>
                        </div>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                </FieldGroup>
              </CardContent>
            </Card>
          )}

          {showAddRss && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Rss className="size-4 text-muted-foreground" /> {t("添加 RSS / Atom")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <FieldGroup>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="ops-rss-name">{t("显示名称")}</FieldLabel>
                      <Input
                        id="ops-rss-name"
                        value={rssName}
                        onChange={(e) => setRssName(e.target.value)}
                        placeholder={t("源名称（如 财联社电报 / 某博客）")}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="ops-rss-url">{t("RSS / Atom 地址 #{n}", { n: 1 })}</FieldLabel>
                      <Input
                        id="ops-rss-url"
                        value={rssUrl}
                        onChange={(e) => setRssUrl(e.target.value)}
                        placeholder="https://example.com/feed"
                        className="font-mono"
                      />
                    </Field>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field>
                      <FieldLabel htmlFor="ops-rss-kind">{t("用途")}</FieldLabel>
                      <NativeSelect id="ops-rss-kind" value={rssKindHint} onChange={(e) => setRssKindHint(e.target.value)}>
                        {KIND_HINT_OPTIONS.map((o) => (
                          <NativeSelectOption key={o.value} value={o.value}>
                            {o.label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                    <Field>
                      <FieldLabel>{t("分类")}</FieldLabel>
                      <CategoryHintSelect value={rssCategoryHint} onChange={setRssCategoryHint} ariaLabel={t("分类")} />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="ops-rss-interval">{t("采集周期：")}</FieldLabel>
                      <NativeSelect id="ops-rss-interval" value={rssInterval} onChange={(e) => setRssInterval(Number(e.target.value))}>
                        {INTERVAL_OPTIONS.map((o) => (
                          <NativeSelectOption key={o.sec} value={o.sec}>
                            {t("每 {v}", { v: o.label })}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                  </div>
                  <Field>
                    <FieldLabel>{t("固定分类（可选）")}</FieldLabel>
                    <div className="max-w-sm">
                      <CategoryHintSelect value={rssFixedCategory} onChange={setRssFixedCategory} emptyLabel={t("不固定 · 按内容自动分类")} ariaLabel={t("固定分类（可选）")} />
                    </div>
                    <FieldDescription>{t("适合网盘、课程等专源；AI 不会改到其它分类。")}</FieldDescription>
                  </Field>
                </FieldGroup>
              </CardContent>
              <CardFooter className="justify-end border-t">
                <Button
                  type="button"
                  disabled={!rssName.trim() || !/^https?:\/\//i.test(rssUrl.trim()) || addingRss}
                  onClick={async () => {
                    setAddingRss(true);
                    try {
                      await onAddRss(
                        rssName.trim(),
                        rssUrl.trim(),
                        rssInterval,
                        rssKindHint || undefined,
                        rssCategoryHint || undefined,
                        rssFixedCategory || undefined,
                      );
                      setRssName("");
                      setRssUrl("");
                      setRssKindHint("");
                      setRssCategoryHint("");
                      setRssFixedCategory("");
                      setShowAddRss(false);
                    } finally {
                      setAddingRss(false);
                    }
                  }}
                >
                  {addingRss ? <Spinner /> : <Plus />}
                  {t("加入并采集")}
                </Button>
              </CardFooter>
            </Card>
          )}

          <ClassificationPanel sources={sources} onChanged={onClassificationChanged ?? (() => {})} />

          {editingSource && (
            <div ref={editorRef}>
              <SourceInlineEditor
                key={editingSource.id}
                source={editingSource}
                onSave={(patch) => onUpdateSource(editingSource.id, patch)}
                onDelete={!editingSource.builtIn ? () => onDeleteSource(editingSource.id) : undefined}
                onCancel={() => setEditingId(null)}
              />
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Rss className="size-4 text-muted-foreground" />
                {t("数据源 ({n}/{total})", { n: enabledCount, total: sources.length })}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {/* 移动端：列表式源（表格仅 ≥md 显示，避免横向挤压） */}
              <div className="divide-y rounded-lg border md:hidden">
                {visibleSources.map((s) => {
                  const isCustomInterval = !INTERVAL_OPTIONS.some((o) => o.sec === s.interval_sec);
                  const needsCookie = s.kind === "ingest" && !cookieStatus?.sites[siteKeyOf(s.id)]?.configured;
                  return (
                    <div key={s.id} className="flex flex-col gap-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{s.name}</div>
                          <div className="truncate font-mono text-xs text-muted-foreground">
                            {s.id} · {s.kind}
                          </div>
                        </div>
                        <Switch
                          checked={s.enabled}
                          onCheckedChange={(v) => void onToggleSource(s.id, v)}
                          title={s.enabled ? t("点击禁用") : t("点击启用")}
                          aria-label={s.enabled ? t("点击禁用") : t("点击启用")}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                        <Badge variant={statusBadgeVariant(s.last_status)}>{s.last_status ?? t("未运行")}</Badge>
                        <span className="tabular-nums">{t("{n} 条在库", { n: s.items })}</span>
                        <span>{t("{time}采集", { time: timeAgo(s.last_run_at) })}</span>
                        <span>
                          {(() => {
                            const hints = sourceHints(s);
                            const cat = hints.category || t("分类自动");
                            const kind = hints.kind || t("用途自动");
                            return `${cat} · ${kind}`;
                          })()}
                        </span>
                      </div>

                      {s.last_error && <div className="font-mono text-xs break-all text-destructive">{s.last_error}</div>}

                      <div className="flex flex-wrap items-center gap-2">
                        {needsCookie ? (
                          <span className="text-sm text-muted-foreground">{t("待配 Cookie")}</span>
                        ) : (
                          <NativeSelect
                            size="sm"
                            value={s.interval_sec}
                            onChange={(e) => onChangeInterval(s.id, Number(e.target.value))}
                            aria-label={t("采集周期")}
                          >
                            {isCustomInterval && <NativeSelectOption value={s.interval_sec}>{formatInterval(s.interval_sec)}</NativeSelectOption>}
                            {INTERVAL_OPTIONS.map((o) => (
                              <NativeSelectOption key={o.sec} value={o.sec}>
                                {o.label}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                        )}
                        <Button
                          type="button"
                          variant={editingId === s.id ? "secondary" : "outline"}
                          size="sm"
                          onClick={() => setEditingId((cur) => (cur === s.id ? null : s.id))}
                        >
                          <Pencil /> {t("编辑")}
                        </Button>
                        {needsCookie ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setShowIngestGuide(true)}
                            title={t("先贴入 Cookie 或启用本机回环采集")}
                          >
                            <KeyRound />
                            {t("配置 Cookie")}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isRunning(s.id)}
                            onClick={() => void runSourceWithLock(s.id)}
                          >
                            {isRunning(s.id) ? <Spinner /> : <Play />}
                            {t("立即采集")}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden min-w-0 rounded-lg border md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("源")}</TableHead>
                      <TableHead>{t("状态")}</TableHead>
                      <TableHead>{t("采集周期")}</TableHead>
                      <TableHead className="hidden 2xl:table-cell">{t("分类口径")}</TableHead>
                      <TableHead className="text-right">{t("在库条数")}</TableHead>
                      <TableHead>{t("最近采集")}</TableHead>
                      <TableHead className="hidden 2xl:table-cell">{t("错误信息")}</TableHead>
                      <TableHead>{t("启用")}</TableHead>
                      <TableHead className="text-right">{t("操作")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleSources.map((s) => {
                      const isCustomInterval = !INTERVAL_OPTIONS.some((o) => o.sec === s.interval_sec);
                      const needsCookie = s.kind === "ingest" && !cookieStatus?.sites[siteKeyOf(s.id)]?.configured;
                      return (
                        <TableRow key={s.id} data-state={editingId === s.id ? "selected" : undefined}>
                          <TableCell>
                            <div className="font-medium">{s.name}</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              {s.id} · {s.kind}
                            </div>
                            {/* <2xl 时「分类口径 / 错误信息」两列收起，并到源名下方 */}
                            <div className="mt-1 max-w-72 truncate text-xs text-muted-foreground 2xl:hidden">
                              {(() => {
                                const hints = sourceHints(s);
                                const cat = hints.category || t("分类自动");
                                const kind = hints.kind || t("用途自动");
                                return `${cat} · ${kind}`;
                              })()}
                            </div>
                            {s.last_error && (
                              <div className="mt-1 max-w-72 truncate font-mono text-xs text-destructive 2xl:hidden" title={s.last_error}>
                                {s.last_error}
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge variant={statusBadgeVariant(s.last_status)}>{s.last_status ?? t("未运行")}</Badge>
                          </TableCell>
                          <TableCell>
                            {needsCookie ? (
                              <span className="text-muted-foreground">{t("待配 Cookie")}</span>
                            ) : (
<div className="w-32 *:data-[slot=native-select-wrapper]:w-full">
                              <NativeSelect
                                size="sm"
                                value={s.interval_sec}
                                onChange={(e) => onChangeInterval(s.id, Number(e.target.value))}
                                aria-label={t("采集周期")}
                              >
                                {isCustomInterval && <NativeSelectOption value={s.interval_sec}>{formatInterval(s.interval_sec)}</NativeSelectOption>}
                                {INTERVAL_OPTIONS.map((o) => (
                                  <NativeSelectOption key={o.sec} value={o.sec}>
                                    {o.label}
                                  </NativeSelectOption>
                                ))}
                              </NativeSelect>
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="hidden 2xl:table-cell">
                            {(() => {
                              const hints = sourceHints(s);
                              if (!hints.category && !hints.kind) {
                                return <span className="text-muted-foreground">{t("自动")}</span>;
                              }
                              return (
                                <div className="flex flex-col gap-0.5">
                                  {hints.category && <span>{hints.category}</span>}
                                  {hints.kind && <span className="text-xs text-muted-foreground">{hints.kind}</span>}
                                </div>
                              );
                            })()}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{s.items}</TableCell>
                          <TableCell className="text-muted-foreground">{timeAgo(s.last_run_at)}</TableCell>
                          <TableCell className="hidden max-w-56 truncate font-mono text-xs 2xl:table-cell" title={s.last_error ?? ""}>
                            {s.last_error ? <span className="text-destructive">{s.last_error}</span> : <span className="text-muted-foreground">—</span>}
                          </TableCell>
                          <TableCell>
                            <Switch
                              checked={s.enabled}
                              onCheckedChange={(v) => void onToggleSource(s.id, v)}
                              title={s.enabled ? t("点击禁用") : t("点击启用")}
                              aria-label={s.enabled ? t("点击禁用") : t("点击启用")}
                            />
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center justify-end gap-2">
                              <Button
                                type="button"
                                variant={editingId === s.id ? "secondary" : "outline"}
                                size="sm"
                                onClick={() => setEditingId((cur) => (cur === s.id ? null : s.id))}
                                title={t("编辑名称、RSS 地址、用途频道或 JSON 配置")}
                              >
                                <Pencil /> {t("编辑")}
                              </Button>
                              {needsCookie ? (
                                <>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setShowIngestGuide(true)}
                                    title={t("粘贴 Cookie 开启 VPS 全链路采集")}
                                  >
                                    <KeyRound />
                                    {t("配 Cookie")}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon-sm"
                                    onClick={() => void startLoopbackLogin(s.id)}
                                    title={t("备用：通过本机回环助手扫码登录采集")}
                                    aria-label={t("备用：通过本机回环助手扫码登录采集")}
                                  >
                                    <ExternalLink />
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={isRunning(s.id)}
                                  onClick={() => void runSourceWithLock(s.id)}
                                >
                                  {isRunning(s.id) ? <Spinner /> : <Play />}
                                  {t("立即采集")}
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === "quality" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Gauge className="size-4 text-muted-foreground" /> {t("来源质量榜")}
            </CardTitle>
            <CardDescription>
              {t("留存率 = AI 判为有效 ÷ 已审条数。留存率低、条数又多的源，基本是在白烧采集与 AI 额度。")}
            </CardDescription>
            <CardAction>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={String(qualityDays)}
                onValueChange={(v) => { if (v) setQualityDays(Number(v)); }}
              >
                {[
                  { d: 1, label: t("今天") },
                  { d: 7, label: t("7 天") },
                  { d: 30, label: t("30 天") },
                ].map((w) => (
                  <ToggleGroupItem key={w.d} value={String(w.d)}>
                    {w.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {qualityLoading && !quality && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner /> {t("统计中…")}
              </div>
            )}
            {quality && quality.filter((q) => q.total > 0).length === 0 ? (
              <Empty className="border border-dashed">
                <EmptyDescription>{t("这个时间范围内没有采集到条目")}</EmptyDescription>
              </Empty>
            ) : (
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("源")}</TableHead>
                      <TableHead className="text-right">{t("入库")}</TableHead>
                      <TableHead className="text-right">{t("已审")}</TableHead>
                      <TableHead className="text-right">{t("留存")}</TableHead>
                      <TableHead>{t("留存率")}</TableHead>
                      <TableHead className="text-right">{t("平均质量")}</TableHead>
                      <TableHead className="text-right">{t("已推")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(quality ?? [])
                      .filter((q) => q.total > 0)
                      .sort((a, b) => (a.keepRate ?? 2) - (b.keepRate ?? 2) || b.total - a.total)
                      .map((q) => {
                        const rate = q.keepRate;
                        const pct = rate === null ? null : Math.round(rate * 100);
                        const tone = pct === null ? "text-muted-foreground" : pct >= 60 ? "text-deal" : pct >= 30 ? "" : "text-destructive";
                        return (
                          <TableRow key={q.id}>
                            <TableCell>
                              <div className="font-medium">{q.name}</div>
                              <div className="font-mono text-xs text-muted-foreground">{q.id}</div>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{q.total}</TableCell>
                            <TableCell className="text-right text-muted-foreground tabular-nums">{q.reviewed}</TableCell>
                            <TableCell className="text-right tabular-nums">{q.kept}</TableCell>
                            <TableCell>
                              <div className="flex items-center gap-3">
                                <Progress value={pct ?? 0} className="w-20" />
                                <span className={"tabular-nums " + tone}>{pct === null ? t("未审") : pct + "%"}</span>
                              </div>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{q.avgQuality === null ? "—" : q.avgQuality}</TableCell>
                            <TableCell className="text-right text-muted-foreground tabular-nums">{q.pushed}</TableCell>
                          </TableRow>
                        );
                      })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {subTab === "runs" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="size-4 text-muted-foreground" /> {t("最近采集记录（{n}）", { n: runs.length })}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("时间")}</TableHead>
                    <TableHead>{t("源")}</TableHead>
                    <TableHead className="text-right">{t("抓取")}</TableHead>
                    <TableHead className="text-right">{t("新增")}</TableHead>
                    <TableHead className="text-right">{t("耗时")}</TableHead>
                    <TableHead>{t("结果")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runs.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-muted-foreground tabular-nums">{r.started_at.replace("T", " ").slice(5, 19)}</TableCell>
                      <TableCell>{sourceName(r.source_id)}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.fetched}</TableCell>
                      <TableCell className="text-right font-medium text-deal tabular-nums">{r.inserted}</TableCell>
                      <TableCell className="text-right text-muted-foreground tabular-nums">
                        {r.duration_ms ? (r.duration_ms / 1000).toFixed(1) + "s" : "—"}
                      </TableCell>
                      <TableCell className="max-w-80 truncate font-mono text-xs text-muted-foreground" title={r.error ?? r.status}>
                        {r.error ?? r.status}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {subTab === "external" && <ExternalProvidersPanel />}

      {subTab === "retention" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Database className="size-4 text-muted-foreground" /> {t("数据保留与自动清理")}
            </CardTitle>
            <CardDescription>
              {t("修改天数后失焦即保存；收藏条目永久保留不删除。手动关闭的条目到期后只做软删（可恢复），不会物理删除。")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              {retCounts && (
                <div className="text-sm text-muted-foreground">
                  {t("在库")} <span className="font-medium text-foreground tabular-nums">{retCounts.total}</span>{t(" · 收藏")}{" "}
                  <span className="font-medium text-foreground tabular-nums">{retCounts.starred}</span>{t(" · 已关闭")}{" "}
                  <span className="font-medium text-foreground tabular-nums">{retCounts.ignored}</span>
                  {retCounts.softDeleted > 0 && (
                    <>
                      {t(" · 已软删")} <span className="font-medium text-foreground tabular-nums">{retCounts.softDeleted}</span>
                    </>
                  )}
                </div>
              )}

              {retention && (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    { key: "itemDays" as const, label: t("非福利条目"), hint: t("天") },
                    { key: "keptDays" as const, label: t("AI 判福利"), hint: t("天") },
                    { key: "ignoredDays" as const, label: t("手动关闭"), hint: t("天") },
                    { key: "pushLogDays" as const, label: t("推送日志"), hint: t("天") },
                    { key: "digestDays" as const, label: t("每日精选"), hint: t("天") },
                    { key: "runDays" as const, label: t("运行记录"), hint: t("天") },
                    { key: "cacheDays" as const, label: t("外部检索缓存"), hint: t("天") },
                  ].map((f) => (
                    <Field key={f.key}>
                      <FieldLabel htmlFor={`ret-${f.key}`}>{f.label}</FieldLabel>
                      <div className="flex items-center gap-2">
                        <Input
                          id={`ret-${f.key}`}
                          type="number"
                          min={1}
                          max={3650}
                          value={retention[f.key]}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setRetention({ ...retention, [f.key]: Number.isFinite(v) ? v : 0 });
                          }}
                          onBlur={(e) => {
                            const raw = Number(e.target.value);
                            const clamped = Math.min(Math.max(Number.isFinite(raw) ? Math.round(raw) : 1, 1), 3650);
                            void saveRetentionField({ [f.key]: clamped } as Partial<RetentionSettings>);
                          }}
                          className="tabular-nums"
                        />
                        <span className="text-sm text-muted-foreground">{f.hint}</span>
                      </div>
                    </Field>
                  ))}
                </div>
              )}

              {cleanPreview && (
                <div className="rounded-lg border bg-muted/50 p-4 text-sm">
                  {t("将清理：")}
                  {Object.entries(cleanPreview)
                    .filter(([, n]) => n > 0)
                    .map(([k, n]) => `${k} ${t("{n} 条", { n })}`)
                    .join(" · ") || t("没有需要清理的条目")}
                </div>
              )}
            </FieldGroup>
          </CardContent>
          <CardFooter className="flex-wrap justify-between gap-4 border-t">
            <Field orientation="horizontal" className="w-auto">
              <Checkbox
                id="ret-auto"
                checked={retention?.auto ?? true}
                onCheckedChange={(v) => void saveRetentionField({ auto: v === true })}
              />
              <FieldLabel htmlFor="ret-auto" className="font-normal">{t("每天自动清理过期数据")}</FieldLabel>
            </Field>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={previewCleanup}>
                <Search /> {t("预演清理量")}
              </Button>
              <Button type="button" variant="destructive" disabled={cleaning} onClick={doCleanup}>
                {cleaning ? <Spinner /> : <Trash2 />} {t("立即清理")}
              </Button>
            </div>
          </CardFooter>
        </Card>
      )}
    </div>
  );
}
