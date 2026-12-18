import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  ChevronRight,
  Clock,
  Eye,
  KeyRound,
  ListOrdered,
  Moon,
  RefreshCw,
  Send,
  Sparkles,
  Wand2,
} from "lucide-react";
import { t } from "../lib/i18n.ts";
import type { Bootstrap } from "../lib/session.ts";
import { PageHeading } from "./PageHeading.tsx";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type MePushConfig = {
  enabled: boolean;
  hasToken: boolean;
  botTokenMask: string;
  chatId: string;
  useGlobalBlocks: boolean;
  dailyEnabled: boolean;
  consecutiveFails: number;
  lastError: string | null;
  lastFlushAt: string | null;
  lastPushedAt: string | null;
  settings: Record<string, unknown>;
};

type MePushPayload = {
  config: MePushConfig;
  settings: Record<string, unknown>;
  stats: { queued: number; sentLast24h: number; sentLastHour: number; failures: number; lastError: string | null };
  quiet: boolean;
  ready: boolean;
  caps: { maxPerHour: number; maxPerInstant: number };
};

type Preview = {
  instant: string[];
  batch: string[];
  scanned: number;
  matched: number;
  rejectedBy: Record<string, number>;
  queued: number;
};

export function parseNumericSetting(v: unknown, fallback: number): number {
  if (v === null || v === undefined || typeof v === "boolean") return fallback;
  if (typeof v === "string" && v.trim() === "") return fallback;
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : fallback;
}
const num = parseNumericSetting;
/** 失焦提交数值设置：空串或非法输入返回 null（不发起保存），避免 Number("") 被存成 0。 */
export function numericSettingOnBlur(raw: string): number | null {
  if (raw.trim() === "") return null;
  const parsed = parseNumericSetting(raw, Number.NaN);
  return Number.isFinite(parsed) ? parsed : null;
}
/** 读取非 2xx 响应的 error 文案；响应体不是 JSON 时回落 null。 */
export async function readErrorBody(res: Response): Promise<string | null> {
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return typeof body?.error === "string" ? body.error : null;
}
const str = (v: unknown, fallback: string): string => (typeof v === "string" ? v : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);
const REJECTION_LABEL: Record<string, string> = {
  hidden: t("已关闭"), blocked: t("屏蔽词"), duplicate: t("重复内容"), stale: t("超出时效"),
  source: t("来源限制"), lang: t("语言不符"), kind: t("形态不符"), category: t("分类不符"),
  price: t("价格超限"), ai: t("AI 拦截"), obtain: t("获取方式"), route: t("未命中路由"),
  lowScore: t("分数不足"), disabled: t("推送关闭"), other: t("其他条件"),
};

export function UserPushPanel({ boot }: { boot: Bootstrap }) {
  const [payload, setPayload] = useState<MePushPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [webhookInput, setWebhookInput] = useState("");
  const [secretInput, setSecretInput] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const alive = useRef(true);
  const [detected, setDetected] = useState<{ chatId: string; title: string; type: string }[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [logsLoading, setLogsLoading] = useState(true);
  const [tested, setTested] = useState(false);
  const credentialsRef = useRef<HTMLDivElement | null>(null);
  const testButtonRef = useRef<HTMLButtonElement | null>(null);
  const enableRef = useRef<HTMLButtonElement | null>(null);
  const [logs, setLogs] = useState<
    { id: number; kind: string; count: number; ok: number; error: string | null; reason: string | null; created_at: string; text: string }[]
  >([]);

  const notify = useCallback((m: string) => {
    if (!alive.current) return;
    toast(m);
  }, []);
  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const res = await fetch("/api/me/push/log?limit=30");
      if (!res.ok) throw new Error(t("推送记录加载失败"));
      const data = await res.json() as { logs: typeof logs };
      if (alive.current) setLogs(data.logs);
    } catch { notify(t("推送记录加载失败，可点击刷新重试")); }
    finally { if (alive.current) setLogsLoading(false); }
  }, [notify]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/me/push");
      if (!res.ok) {
        throw new Error((await readErrorBody(res)) ?? t("配置加载失败"));
      }
      if (alive.current) {
        const data = (await res.json()) as MePushPayload;
        setPayload(data);
        setLoadError(null);
        setChatInput(data.config.chatId);
        setWebhookInput(str(data.settings.webhookUrl, ""));
        setSecretInput(str(data.settings.webhookSecret, ""));
      }
    } catch (e) {
      if (alive.current) setLoadError(e instanceof Error ? e.message : t("无法连接服务端"));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void load();
    void loadLogs();
    return () => { alive.current = false; };
  }, [load, loadLogs]);

  const save = useCallback(
    async (patch: Record<string, unknown>) => {
      setSaving(true);
      try {
        const res = await fetch("/api/me/push", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!res.ok) {
          notify((await readErrorBody(res)) ?? t("保存失败"));
          return false;
        }
        const data = (await res.json().catch(() => ({}))) as Partial<MePushPayload>;
        if (alive.current) {
          setPayload((prev) => prev ? { ...prev, ...data } : prev);
          setPreview(null);
        }
        return true;
      } catch {
        notify(t("网络异常，配置未保存，请重试"));
        return false;
      } finally { if (alive.current) setSaving(false); }
    },
    [notify],
  );

  const s = (payload?.settings ?? {}) as Record<string, unknown>;
  const cfg = payload?.config;
  useEffect(() => { setTested(false); }, [cfg?.botTokenMask, cfg?.chatId, cfg?.settings.webhookUrl, cfg?.settings.webhookSecret, cfg?.settings.deliverVia]);

  if (loading) return <Card><CardContent className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner />{t("加载个人推送配置中…")}</CardContent></Card>;
  if (!payload || !cfg) return <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center gap-2">{loadError ?? t("无法读取个人推送配置")} <Button type="button" variant="outline" size="sm" onClick={() => void load()}>{t("重试")}</Button></AlertDescription></Alert>;
  // app 通道没有凭据：投递目标是 App 长连接，所以永远「就绪」
  const viaApp = cfg.settings.deliverVia === "app";
  const viaWebhook = cfg.settings.deliverVia === "webhook";
  const ready = viaApp ? true : viaWebhook ? Boolean(cfg.settings.webhookUrl) : cfg.hasToken && Boolean(cfg.chatId);
  const credentialsDirty = viaWebhook
    ? webhookInput.trim() !== str(cfg.settings.webhookUrl, "") || secretInput !== str(cfg.settings.webhookSecret, "")
    : Boolean(tokenInput.trim()) || chatInput.trim() !== cfg.chatId;

  return (
    <fieldset disabled={busy !== null || saving} className="flex min-w-0 flex-col gap-6">
      <PageHeading eyebrow={t("个人空间")} title={t("个人推送")} description={t("把感兴趣的资源送到自己的渠道。先完成接入，再调整频率；所有设置只影响你自己。")}
        actions={!boot.isAdmin && <Button asChild variant="outline" size="sm"><a href="#push">{t("完整推送规则")} <ChevronRight /></a></Button>} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="size-4 text-primary" /> {viaApp ? t("App 通知") : viaWebhook ? "Webhook" : "Telegram"} {t("渠道")}
          </CardTitle>
          <CardAction className="flex items-center gap-2">
            <Badge variant={cfg.enabled ? "deal" : "secondary"}>
              {cfg.enabled ? t("已开启") : t("未开启")}
            </Badge>
            <Switch
              ref={enableRef}
              checked={cfg.enabled}
              aria-label={t("开启个人推送")}
              disabled={!cfg.enabled && (!ready || credentialsDirty)}
              onCheckedChange={async () => { if (await save({ enabled: !cfg.enabled })) notify(cfg.enabled ? t("个人推送已关闭") : t("个人推送已开启")); }}
              title={cfg.enabled ? t("点击关闭个人推送") : t("点击开启个人推送")}
            />
          </CardAction>
        </CardHeader>
        <CardContent>
          <ol className="grid grid-cols-3 gap-2">
            {[
              { title: t("配置渠道"), note: ready && !credentialsDirty ? t("凭据已保存") : t("填写并保存凭据"), done: ready && !credentialsDirty, current: !ready || credentialsDirty, run: () => { credentialsRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); credentialsRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true }); } },
              { title: t("测试投递"), note: tested ? t("本次测试成功") : t("推荐先发测试消息"), done: tested, current: ready && !credentialsDirty && !tested && !cfg.enabled, run: () => testButtonRef.current?.focus() },
              { title: t("开启推送"), note: cfg.enabled ? t("自动推送已开启") : t("随时开启或暂停"), done: cfg.enabled, current: ready && !credentialsDirty && (tested || cfg.enabled), run: () => enableRef.current?.focus() },
            ].map((step, index) => <li key={step.title} className="min-w-0">
              <button
                type="button"
                data-current={step.current}
                data-done={step.done}
                onClick={step.run}
                className="group/step flex h-full w-full items-start gap-3 rounded-lg border p-3 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[current=true]:border-primary max-sm:flex-col max-sm:items-center max-sm:text-center"
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums group-data-[current=true]/step:border-primary group-data-[current=true]/step:bg-primary group-data-[current=true]/step:text-primary-foreground group-data-[done=true]/step:border-transparent group-data-[done=true]/step:bg-deal-subtle group-data-[done=true]/step:text-deal">
                  {step.done ? <Check className="size-3.5" /> : index + 1}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium">{step.title}</span>
                  <span className="text-xs text-muted-foreground max-sm:hidden">{step.note}</span>
                </span>
              </button>
            </li>)}
          </ol>
        </CardContent>
        <CardFooter className="border-t">
          <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
            {saving ? t("正在保存…") : credentialsDirty ? t("凭据有未保存更改，请先保存再测试或开启。") : !ready ? t("请先配置当前渠道；配置完成前不会发送消息。") : payload.quiet && cfg.enabled ? t("当前处于免打扰时段；手动发送仍会占用小时额度。") : t("配置已同步，试算不会真实发送。")}
          </p>
        </CardFooter>
      </Card>

      <div className="grid grid-cols-3 gap-4">
        {[{ label: t("近 24 小时已推"), value: payload.stats.sentLast24h }, { label: t("等待攒批"), value: payload.stats.queued }, { label: t("本小时剩余额度"), value: Math.max(0, num(s.maxPerHour, 24) - payload.stats.sentLastHour) }].map((metric) => <Card key={metric.label} className="gap-2 py-4">
          <CardHeader className="px-4">
            <CardDescription>{metric.label}</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{metric.value}</CardTitle>
          </CardHeader>
        </Card>)}
      </div>

      {cfg.lastError && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertDescription>
            {t("最近一次失败：")}{cfg.lastError}
            {cfg.consecutiveFails > 0 ? t("（连续失败 {n} 次，达 3 次会自动停用）", { n: cfg.consecutiveFails }) : ""}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card ref={credentialsRef}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" /> {viaApp ? t("推送通道") : viaWebhook ? t("Webhook 凭据") : t("Bot 凭据")}
            </CardTitle>
            <CardAction>
              <Badge variant="secondary">
                {viaApp ? t("App 通知（无外部通道）") : cfg.settings.deliverVia === "webhook" ? "Webhook" : "Telegram"}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent>
            <FieldGroup className="gap-5">
              <ToggleGroup
                type="single"
                variant="outline"
                value={typeof cfg.settings.deliverVia === "string" ? cfg.settings.deliverVia : ""}
                onValueChange={async (picked) => {
                  const v = (["telegram", "webhook", "app"] as const).find((option) => option === picked);
                  if (!v || v === cfg.settings.deliverVia) return;
                  if (viaApp && !window.confirm(t("切走会关闭 App 通道，App 将恢复只收全站推送。继续吗？"))) return;
                  if (credentialsDirty && !window.confirm(t("切换渠道会放弃当前未保存的凭据更改，继续吗？"))) return;
                  if (await save({ deliverVia: v, enabled: false })) {
                    setTokenInput(""); setChatInput(cfg.chatId);
                    setWebhookInput(str(cfg.settings.webhookUrl, "")); setSecretInput(str(cfg.settings.webhookSecret, ""));
                    setDetected([]);
                    notify(t("渠道已切换，推送保持关闭；保存凭据并测试后再开启"));
                  }
                }}
                className="w-full"
              >
                {(["telegram", "webhook", "app"] as const).map((v) => (
                  <ToggleGroupItem key={v} value={v} className="flex-1">
                    {v === "telegram" ? "Telegram Bot" : v === "webhook" ? "Webhook" : t("App 通知")}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {cfg.settings.deliverVia === "webhook" ? (
                <>
                  <Field>
                    <FieldLabel htmlFor="me-push-webhook">{t("Webhook 地址")}</FieldLabel>
                    <Input
                      id="me-push-webhook"
                      value={webhookInput}
                      onChange={(e) => setWebhookInput(e.target.value)}
                      placeholder={t("https://你的公开推送服务/webhook")}
                      className="font-mono"
                    />
                    <FieldDescription>
                      {t("接收 POST JSON：source / text / sentAt。公开站不允许本机、内网地址或重定向，请填最终地址。")}
                    </FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="me-push-secret">{t("校验密钥（可选）")}</FieldLabel>
                    <Input
                      id="me-push-secret"
                      type="password"
                      autoComplete="new-password"
                      value={secretInput}
                      onChange={(e) => setSecretInput(e.target.value)}
                      placeholder={t("会以 X-Radar-Secret 头发送")}
                      className="font-mono"
                    />
                  </Field>
                  <Button type="button" onClick={async () => {
                    if (await save({ webhookUrl: webhookInput.trim(), webhookSecret: secretInput.trim() })) {
                      setWebhookInput(webhookInput.trim()); setSecretInput(secretInput.trim()); notify(t("Webhook 凭据已保存"));
                    }
                  }} className="self-start">{t("保存 Webhook")}</Button>
                </>
              ) : null}
              {viaApp && (
                <Alert>
                  <AlertDescription>
                    {t("App 通道不需要 Bot Token 或 Webhook：推送直达 App 长连接，由 App 端管理；App 关着期间的条目不会补发。")}
                  </AlertDescription>
                </Alert>
              )}
              {!viaWebhook && !viaApp && <>
                <Field>
                  <FieldLabel htmlFor="me-push-token">Bot Token</FieldLabel>
                  <Input
                    id="me-push-token"
                    value={tokenInput}
                    type="password"
                    autoComplete="new-password"
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder={cfg.hasToken ? t("已保存：{mask}", { mask: cfg.botTokenMask }) : "123456789:AA..."}
                    className="font-mono"
                  />
                  <FieldDescription>
                    {t("在 @BotFather 建 Bot 拿 Token；服务端加密存储，接口只回显打码值。")}
                  </FieldDescription>
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={async () => {
                      if (!tokenInput.trim()) return notify(t("先粘贴 Bot Token"));
                      setBusy("token");
                      try {
                        const ok = await save({ botToken: tokenInput.trim() });
                        if (ok) {
                          setTokenInput("");
                          notify(t("Token 已保存"));
                        }
                      } finally {
                        setBusy(null);
                      }
                    }}
                    disabled={busy !== null}
                  >
                    {busy === "token" ? <Spinner /> : null}
                    {t("保存 Token")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      setBusy("detect");
                      try {
                        const res = await fetch("/api/me/push/detect-chat", {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ botToken: tokenInput.trim() || undefined }),
                        });
                        if (!res.ok) notify((await readErrorBody(res)) ?? t("探测失败"));
                        else {
                          const data = (await res.json().catch(() => ({}))) as { chats?: typeof detected };
                          setDetected(data.chats ?? []);
                          notify((data.chats?.length ?? 0) ? t("探测到 {n} 个会话", { n: data.chats!.length }) : t("没探测到会话，先给 Bot 发一句 /start"));
                        }
                      } catch {
                        notify(t("网络异常，探测失败，请重试"));
                      } finally {
                        setBusy(null);
                      }
                    }}
                    disabled={busy !== null}
                  >
                    {busy === "detect" ? <Spinner /> : <Wand2 />}
                    {t("探测 Chat ID")}
                  </Button>
                  {cfg.hasToken && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        if (!window.confirm(t("清除 Token 会关闭 Telegram 推送，继续吗？"))) return;
                        if (await save({ clearToken: true, enabled: false })) notify(t("Token 已清除，推送已关闭"));
                      }}
                      className="text-destructive hover:text-destructive"
                    >
                      {t("清除 Token")}
                    </Button>
                  )}
                </div>

                {detected.length > 0 && (
                  <div className="flex flex-col gap-2 rounded-lg border bg-muted/50 p-3">
                    <div className="text-sm font-medium">{t("点击填入 Chat ID")}</div>
                    <div className="flex flex-wrap gap-2">
                      {detected.map((c) => (
                        <Button
                          key={c.chatId}
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setChatInput(c.chatId)}
                        >
                          {c.title} · {c.chatId}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                <Field>
                  <FieldLabel htmlFor="me-push-chat">Chat ID</FieldLabel>
                  <div className="flex gap-2">
                    <Input
                      id="me-push-chat"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder={t("你的私聊或频道 ID")}
                      className="font-mono"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={async () => {
                        const ok = await save({ chatId: chatInput.trim() });
                        if (ok) notify(t("Chat ID 已保存"));
                      }}
                      className="shrink-0"
                    >
                      {t("保存")}
                    </Button>
                  </div>
                </Field>
              </>}
            </FieldGroup>
          </CardContent>
          <CardFooter className="flex-wrap gap-2 border-t">
            <Button
              type="button"
              variant="outline"
              size="sm"
              ref={testButtonRef}
              onClick={async () => {
                setBusy("test");
                try {
                  const res = await fetch("/api/me/push/test", { method: "POST" });
                  if (!res.ok) {
                    notify((await readErrorBody(res)) ?? t("发送失败"));
                  } else {
                    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: unknown; channel?: string; delivered?: number };
                    if (data.channel === "app") {
                      // app 通道的「测试」是真投一帧 notice：0 条连接时服务端回 ok:false，这里不谎报成功
                      if (data.ok && (data.delivered ?? 0) > 0) {
                        setTested(true);
                        notify(t("测试提示已推送到 {n} 台设备", { n: data.delivered ?? 0 }));
                      } else {
                        notify(typeof data.error === "string" ? data.error : t("App 当前没有在线连接，请先打开 App"));
                      }
                    } else {
                      notify(t("测试消息已发出"));
                      setTested(true);
                    }
                  }
                  void loadLogs();
                } catch {
                  notify(t("网络异常，无法确认发送结果，请查看推送记录"));
                } finally {
                  setBusy(null);
                }
              }}
              disabled={busy !== null || !ready || credentialsDirty}
            >
              {busy === "test" ? <Spinner /> : <Send />} {t("发测试消息")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () => {
                setBusy("flush");
                try {
                  if (payload.quiet && !window.confirm(t("当前是免打扰时段，仍要发送自己的攒批队列吗？"))) return;
                  const res = await fetch("/api/me/push/flush", { method: "POST" });
                  if (!res.ok) {
                    notify((await readErrorBody(res)) ?? t("发送失败"));
                  } else {
                    const data = (await res.json().catch(() => ({}))) as { sent?: number; queued?: number };
                    notify(t("已发 {sent} 条，队列剩 {queued}", { sent: data.sent ?? 0, queued: data.queued ?? 0 }));
                  }
                  await load();
                  void loadLogs();
                } catch {
                  notify(t("网络异常，无法确认发送结果，请查看推送记录"));
                } finally {
                  setBusy(null);
                }
              }}
              disabled={busy !== null || !cfg.enabled || credentialsDirty || !payload.stats.queued}
            >
              {busy === "flush" ? <Spinner /> : <ListOrdered />} {t("立即发攒批")}
            </Button>
          </CardFooter>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="size-4 text-primary" /> {t("推送节奏")}
            </CardTitle>
            <CardDescription>{t("达到单发分数立即发送，其余符合攒批分数的内容定时汇总。分数越高，推送越少。")}</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup className="gap-5">
              <div className="grid grid-cols-2 gap-4">
                <Field>
                  <FieldLabel htmlFor="me-push-instant">{t("立即单发阈值")}</FieldLabel>
                  <Input
                    id="me-push-instant"
                    type="number"
                    min={0}
                    max={100}
                    defaultValue={num(s.instantScore, 70)}
                    key={`instant-${num(s.instantScore, 70)}`}
                    onBlur={(e) => { const v = numericSettingOnBlur(e.target.value); if (v === null) e.target.value = String(num(s.instantScore, 70)); else void save({ instantScore: v }); }}
                    className="tabular-nums"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="me-push-batch">{t("攒批阈值")}</FieldLabel>
                  <Input
                    id="me-push-batch"
                    type="number"
                    min={0}
                    max={100}
                    defaultValue={num(s.batchScore, 60)}
                    key={`batch-${num(s.batchScore, 60)}`}
                    onBlur={(e) => { const v = numericSettingOnBlur(e.target.value); if (v === null) e.target.value = String(num(s.batchScore, 60)); else void save({ batchScore: v }); }}
                    className="tabular-nums"
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 divide-x overflow-hidden rounded-lg border text-sm">
                <div className="bg-primary/10 px-3 py-2 text-primary">{t("≥ {n} 分 · 立即单发", { n: num(s.instantScore, 70) })}</div>
                <div className="bg-muted/50 px-3 py-2 text-muted-foreground">{num(s.batchScore, 60) < num(s.instantScore, 70) ? t("{a}–{b} 分 · 攒批", { a: num(s.batchScore, 60), b: num(s.instantScore, 70) - 1 }) : t("同分阈值 · 超额转攒批")}</div>
              </div>
              <Field>
                <FieldLabel htmlFor="me-push-hourly">{t("每小时推送上限")}</FieldLabel>
                <Input
                  id="me-push-hourly"
                  type="number"
                  min={1}
                  max={payload.caps.maxPerHour}
                  defaultValue={num(s.maxPerHour, 24)}
                  key={`hourly-${num(s.maxPerHour, 24)}`}
                  onBlur={(e) => { const v = numericSettingOnBlur(e.target.value); if (v === null) e.target.value = String(num(s.maxPerHour, 24)); else void save({ maxPerHour: v }); }}
                  className="tabular-nums"
                />
                <FieldDescription>{t("站点上限 {n} 条/小时", { n: payload.caps.maxPerHour })}</FieldDescription>
              </Field>
              <Field className="[&>[data-slot=native-select-wrapper]]:w-full">
                <FieldLabel htmlFor="me-push-interval">{t("攒批周期")}</FieldLabel>
                <NativeSelect
                  id="me-push-interval"
                  value={num(s.batchIntervalMin, 30)}
                  onChange={(e) => void save({ batchIntervalMin: Number(e.target.value) })}
                >
                  <NativeSelectOption value={0}>{t("关闭攒批")}</NativeSelectOption>
                  <NativeSelectOption value={5}>{t("每 5 分钟")}</NativeSelectOption>
                  <NativeSelectOption value={10}>{t("每 10 分钟")}</NativeSelectOption>
                  <NativeSelectOption value={30}>{t("每 30 分钟")}</NativeSelectOption>
                  <NativeSelectOption value={60}>{t("每 1 小时")}</NativeSelectOption>
                  <NativeSelectOption value={120}>{t("每 2 小时")}</NativeSelectOption>
                </NativeSelect>
              </Field>
            </FieldGroup>
          </CardContent>
          <CardFooter className="border-t">
            <details className="group/details w-full">
              <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <ChevronRight className="size-4 transition-transform group-open/details:rotate-90" />
                {t("免打扰与其他偏好")} <span className="font-normal text-muted-foreground">{bool(s.quietEnabled, true) ? str(s.quietHours, "23:30-08:00") : t("未开启免打扰")}</span>
              </summary>
              <FieldGroup className="mt-4 gap-4">
                <Field orientation="horizontal">
                  <FieldLabel htmlFor="me-push-quiet" className="flex-1">
                    <Moon className="size-4 text-muted-foreground" /> {t("夜间免打扰")}
                  </FieldLabel>
                  <Checkbox
                    id="me-push-quiet"
                    checked={bool(s.quietEnabled, true)}
                    onCheckedChange={(v) => void save({ quietEnabled: v === true })}
                  />
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel htmlFor="me-push-quiet-hours" className="flex-1">{t("时段")}</FieldLabel>
                  <Input
                    id="me-push-quiet-hours"
                    defaultValue={str(s.quietHours, "23:30-08:00")}
                    onBlur={(e) => void save({ quietHours: e.target.value })}
                    className="w-36 font-mono"
                  />
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel htmlFor="me-push-tz" className="flex-1">{t("时区")}</FieldLabel>
                  <NativeSelect
                    id="me-push-tz"
                    value={str(s.timezone, "Asia/Shanghai")}
                    onChange={(e) => void save({ timezone: e.target.value })}
                  >
                    <NativeSelectOption value="Asia/Shanghai">{t("北京时间")}</NativeSelectOption>
                    <NativeSelectOption value="Asia/Tokyo">{t("东京时间")}</NativeSelectOption>
                    <NativeSelectOption value="UTC">UTC</NativeSelectOption>
                    <NativeSelectOption value="America/New_York">{t("美东时间")}</NativeSelectOption>
                    <NativeSelectOption value="Europe/London">{t("伦敦时间")}</NativeSelectOption>
                  </NativeSelect>
                </Field>
                <FieldSeparator />
                <Field orientation="horizontal">
                  <Checkbox
                    id="me-push-global-blocks"
                    checked={cfg.useGlobalBlocks}
                    onCheckedChange={(v) => void save({ useGlobalBlocks: v === true })}
                  />
                  <FieldLabel htmlFor="me-push-global-blocks" className="font-normal">{t("继承全站噪音屏蔽词")}</FieldLabel>
                </Field>
                <Field orientation="horizontal">
                  <Checkbox
                    id="me-push-daily"
                    checked={cfg.dailyEnabled}
                    onCheckedChange={(v) => void save({ dailyEnabled: v === true })}
                  />
                  <FieldLabel htmlFor="me-push-daily" className="font-normal">{t("每天发一份个人日报")}</FieldLabel>
                </Field>
              </FieldGroup>
            </details>
          </CardFooter>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" /> {t("实时效果预览（不会真正发出）")}
          </CardTitle>
          <CardDescription>{t("用最近 180 条按你的规则试算，看命中和被拦原因分布。")}</CardDescription>
          <CardAction>
            <Button
              type="button"
              size="sm"
              onClick={async () => {
                setBusy("preview");
                try {
                  const res = await fetch("/api/me/push/preview");
                  if (res.ok) setPreview((await res.json()) as Preview);
                  else notify((await readErrorBody(res)) ?? t("试算失败"));
                } catch {
                  notify(t("网络异常，试算失败，请重试"));
                } finally {
                  setBusy(null);
                }
              }}
              disabled={busy !== null || credentialsDirty}
            >
              {busy === "preview" ? <Spinner /> : <Eye />} {t("试算")}
            </Button>
          </CardAction>
        </CardHeader>

        {preview && (
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium tabular-nums">
                {t("扫描 {scanned} 条 · 通过 {matched} 条 · 队列中 {queued} 条", { scanned: preview.scanned, matched: preview.matched, queued: preview.queued })}
              </span>
              {Object.entries(preview.rejectedBy).map(([k, v]) => (
                <Badge key={k} variant="secondary">
                  {REJECTION_LABEL[k] ?? k} <span className="tabular-nums">{v}</span>
                </Badge>
              ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="flex flex-col gap-2 rounded-lg border p-4">
                <div className="text-sm font-medium text-deal">{t("⚡ 会立即推送")}</div>
                <pre className="max-h-52 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                  {preview.instant.length ? preview.instant.join("\n") : t("（当前条件下没有立即推送的条目）")}
                </pre>
              </div>
              <div className="flex flex-col gap-2 rounded-lg border p-4">
                <div className="text-sm font-medium text-primary">{t("📦 会进攒批")}</div>
                <pre className="max-h-52 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                  {preview.batch.length ? preview.batch.join("\n") : t("（当前条件下没有攒批条目）")}
                </pre>
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("我的推送记录")}</CardTitle>
          <CardDescription className="flex flex-wrap gap-x-3 tabular-nums">
            <span>{t("近 24h 已发 {n}", { n: payload.stats.sentLast24h })}</span>
            <span>{t("队列 {n}", { n: payload.stats.queued })}</span>
          </CardDescription>
          <CardAction>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void loadLogs()}
            >
              <RefreshCw className={logsLoading ? "animate-spin" : undefined} />
              {t("刷新")}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">{logsLoading ? t("正在加载记录…") : t("暂无推送记录")}</div>
          ) : (
            <div className="max-h-[360px] divide-y overflow-auto rounded-lg border">
              {logs.map((l) => (
                <div key={l.id} className="flex flex-col gap-1 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge variant="secondary">
                      {l.kind === "instant" ? t("即时") : l.kind === "batch" ? t("攒批") : l.kind}
                    </Badge>
                    <span className="text-muted-foreground tabular-nums">{l.created_at.replace("T", " ").slice(5, 19)}</span>
                    <span>{t("{n} 条", { n: l.count })}</span>
                    {l.ok === 0 && <Badge variant="alert">{t("失败")}</Badge>}
                    {l.reason && <span className="truncate text-muted-foreground">· {l.reason}</span>}
                  </div>
                  <pre className="max-h-16 overflow-hidden font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                    {(l.text ?? "").slice(0, 200)}
                  </pre>
                  {l.error && <div className="font-mono text-xs text-destructive">{l.error}</div>}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {boot.siteMode === "public" && !boot.isAdmin && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-t pt-4 text-sm">
          <span className="text-muted-foreground">{t("还想细调？")}</span>
          <Button asChild variant="link" size="sm"><a href="#push">{t("分类、价格与路由规则")} <ChevronRight /></a></Button>
          <Button asChild variant="link" size="sm"><a href="#rules">{t("关注词与屏蔽词")} <ChevronRight /></a></Button>
        </div>
      )}
    </fieldset>
  );
}
