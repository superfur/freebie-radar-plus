import { Fragment, useCallback, useEffect, useState } from "react";
import {
  Ban,
  Check,
  Copy,
  DownloadCloud,
  KeyRound,
  Lock,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  Ticket,
  Users,
} from "lucide-react";
import { getToken } from "../lib/auth.ts";
import { t } from "../lib/i18n.ts";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { SwitchRow } from "./SwitchRow.tsx";

type Access = {
  loginEnabled: boolean;
  suspendUserSessionsOnClose: boolean;
  registrationMode: "open" | "invite" | "closed";
  minTrustLevel: number;
  maxUsers: number;
};

type Onboarding = { enabled: boolean; title: string; content: string; showGuideCards: boolean; version: number; tourEnabled?: boolean; tourVersion?: number };

type Invite = {
  id: number;
  code: string;
  max_uses: number;
  used_count: number;
  disabled: number;
  note: string | null;
  expires_at: string | null;
  created_at: string;
};

type AdminUser = {
  id: number;
  linuxdo_id: number;
  username: string;
  name: string | null;
  trust_level: number;
  disabled: number;
  created_at: string;
  last_login_at: string;
  hidden: number;
  starred: number;
  push_enabled: number;
};

type FeedToken = { token: string; source: "env" | "settings"; loginRequired: boolean; url: string };

type BuildInfo = {
  version: string;
  commitShort: string | null;
  branch: string | null;
  runtimeMode: "git" | "docker-webhook" | "docker-readonly";
  buildTime: string | null;
};

type UpdateCheck = {
  runtimeMode: string;
  current: BuildInfo;
  available: boolean;
  behind: number;
  latest: { short: string; message: string; date: string; author: string } | null;
  commits: { short: string; message: string; date: string; author: string }[];
  dirtyFiles: string[];
  canAutoUpdate: boolean;
  notes: string[];
};

type UpdateJob = {
  id: string;
  status: "running" | "done" | "failed";
  steps: { name: string; status: string; detail?: string }[];
  log: string;
  error: string | null;
  restartScheduled: boolean;
};

const authHeaders = (): Record<string, string> => {
  const token = getToken();
  return token ? { authorization: "Bearer " + token } : {};
};

const jsonAuth = (): Record<string, string> => ({ "content-type": "application/json", ...authHeaders() });

function Section({ icon: Icon, title, desc, action, children }: { icon: typeof Users; title: string; desc?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4 text-muted-foreground" /> {title}
        </CardTitle>
        {desc && <CardDescription>{desc}</CardDescription>}
        {action && <CardAction className="max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-auto max-sm:justify-self-start">{action}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-6">{children}</CardContent>
    </Card>
  );
}

const copyText = async (text: string, notify: (m: string) => void) => {
  try {
    await navigator.clipboard.writeText(text);
    notify(t("已复制"));
  } catch {
    /* clipboard 不可用时用户可以手动选择 */
  }
};

const MODE_LABEL: Record<string, string> = {
  git: t("Git 源码直跑"),
  "docker-webhook": t("Docker + 宿主机 Webhook"),
  "docker-readonly": t("Docker（只读，需宿主机操作）"),
};

export function SiteAdminPanel({ onPublicConfigChange }: { onPublicConfigChange?: () => void }) {
  const [access, setAccess] = useState<Access | null>(null);
  const [onboarding, setOnboarding] = useState<Onboarding | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [build, setBuild] = useState<BuildInfo | null>(null);
  const [hostCmd, setHostCmd] = useState("");
  const [check, setCheck] = useState<UpdateCheck | null>(null);
  const [job, setJob] = useState<UpdateJob | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [inviteCount, setInviteCount] = useState(5);
  const [inviteUses, setInviteUses] = useState(1);
  const [inviteDays, setInviteDays] = useState(0);
  const [inviteNote, setInviteNote] = useState("");
  const [feedToken, setFeedToken] = useState<FeedToken | null>(null);
  const [localName, setLocalName] = useState("");
  const [localPass, setLocalPass] = useState("");
  const [resetFor, setResetFor] = useState<number | null>(null);
  const [resetPass, setResetPass] = useState("");
  const [issued, setIssued] = useState<string | null>(null);

  const notify = useCallback((m: string) => {
    toast(m);
  }, []);

  const loadAll = useCallback(async () => {
    const [ov, inv, usr, feed] = await Promise.all([
      fetch("/api/admin/overview", { headers: authHeaders() }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/admin/invites", { headers: authHeaders() }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/admin/users?limit=200", { headers: authHeaders() }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/admin/site-feed-token", { headers: authHeaders() }).then((r) => (r.ok ? r.json() : null)),
    ]);
    if (feed) setFeedToken(feed as FeedToken);
    if (ov) {
      setAccess(ov.access as Access);
      setOnboarding(ov.onboarding as Onboarding);
      setBuild(ov.build as BuildInfo);
      setHostCmd(String(ov.hostUpdateCommand ?? ""));
    }
    if (inv) setInvites((inv.codes ?? []) as Invite[]);
    if (usr) setUsers((usr.users ?? []) as AdminUser[]);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const patchAccess = async (patch: Partial<Access>) => {
    const res = await fetch("/api/admin/access", { method: "PATCH", headers: jsonAuth(), body: JSON.stringify(patch) });
    const data = (await res.json().catch(() => ({}))) as { access?: Access; error?: string };
    if (!res.ok) return notify(data.error ?? t("保存失败"));
    setAccess(data.access ?? null);
    onPublicConfigChange?.();
    notify(t("已保存"));
  };

  const saveOnboarding = async (patch: Record<string, unknown>) => {
    const res = await fetch("/api/admin/onboarding", { method: "PATCH", headers: jsonAuth(), body: JSON.stringify(patch) });
    const data = (await res.json().catch(() => ({}))) as { onboarding?: Onboarding; error?: string };
    if (!res.ok) return notify(data.error ?? t("保存失败"));
    setOnboarding(data.onboarding ?? null);
    onPublicConfigChange?.();
    notify(t("已保存"));
  };

  const runCheck = async () => {
    setBusy("check");
    try {
      const res = await fetch("/api/admin/update/check", { headers: authHeaders() });
      const data = (await res.json().catch(() => ({}))) as UpdateCheck & { error?: string };
      if (!res.ok) return notify(data.error ?? t("检查失败"));
      setCheck(data);
      notify(data.available ? t("发现 {n} 个新提交", { n: data.behind }) : t("已是最新"));
    } finally {
      setBusy(null);
    }
  };

  const runUpdate = async () => {
    setBusy("update");
    try {
      const res = await fetch("/api/admin/update/run", { method: "POST", headers: authHeaders() });
      const data = (await res.json().catch(() => ({}))) as { job?: UpdateJob; error?: string };
      if (!res.ok) return notify(data.error ?? t("启动失败"));
      setJob(data.job ?? null);
      pollJob();
    } finally {
      setBusy(null);
    }
  };

  const pollJob = useCallback(() => {
    let n = 0;
    const timer = setInterval(async () => {
      n += 1;
      const res = await fetch("/api/admin/update/status", { headers: authHeaders() });
      if (res.ok) {
        const data = (await res.json()) as { job: UpdateJob | null };
        setJob(data.job);
        if (data.job && data.job.status !== "running") {
          clearInterval(timer);
          notify(data.job.status === "done" ? t("更新完成") : t("更新失败：") + (data.job.error ?? ""));
        }
      }
      if (n > 100) clearInterval(timer);
    }, 2000);
  }, [notify]);

  return (
    <div className="flex flex-col gap-6">
      <Section
        icon={ShieldCheck}
        title={t("访问控制")}
        desc={t("登录与注册规则保存后立即生效；普通账号登录不会获得站点管理权限。")}
      >
        {!access ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner aria-hidden /> {t("加载中…")}</div>
        ) : (
          <FieldGroup className="gap-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <SwitchRow
                label={t("开放登录入口")}
                value={access.loginEnabled}
                onChange={(v) => void patchAccess({ loginEnabled: v })}
              />
              <SwitchRow
                label={t("关闭登录时同步暂停个人端（维护模式）")}
                value={access.suspendUserSessionsOnClose}
                onChange={(v) => void patchAccess({ suspendUserSessionsOnClose: v })}
              />
            </div>
            <Field>
              <FieldLabel>{t("注册模式")}</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                value={access.registrationMode}
                onValueChange={(picked) => {
                  const key = (["open", "invite", "closed"] as const).find((mode) => mode === picked);
                  if (key) void patchAccess({ registrationMode: key });
                }}
                className="w-fit flex-wrap"
              >
                {(
                  [
                    ["open", t("开放注册")],
                    ["invite", t("邀请码注册")],
                    ["closed", t("停止新注册")],
                  ] as const
                ).map(([key, label]) => (
                  <ToggleGroupItem key={key} value={key} className="px-3">
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="site-min-tl">{t("最低 LINUX DO 信任等级")}</FieldLabel>
                <NativeSelect
                  id="site-min-tl"
                  value={access.minTrustLevel}
                  onChange={(e) => void patchAccess({ minTrustLevel: Number(e.target.value) })}
                >
                  {[0, 1, 2, 3, 4].map((n) => (
                    <NativeSelectOption key={n} value={n}>
                      TL{n}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="site-max-users">{t("注册名额上限")}</FieldLabel>
                <Input
                  id="site-max-users"
                  type="number"
                  min={0}
                  max={100000}
                  value={access.maxUsers}
                  onChange={(e) => void patchAccess({ maxUsers: Number(e.target.value) })}
                  className="w-32 tabular-nums"
                />
                <FieldDescription>{t("0 = 不限；满了只挡新注册，老用户照常登录")}</FieldDescription>
              </Field>
            </div>
          </FieldGroup>
        )}
      </Section>

      <Section
        icon={Lock}
        title={t("登录墙")}
        desc={t("开启后未登录访客只看得到登录页；RSS 订阅改用站点级 token。开关由 LOGIN_REQUIRED 环境变量控制，改完重启生效。")}
        action={
          <Badge variant={feedToken?.loginRequired ? "alert" : "secondary"} className="font-mono">
            LOGIN_REQUIRED {feedToken?.loginRequired ? t("生效中") : t("未启用")}
          </Badge>
        }
      >
        <p className="text-sm text-muted-foreground">
          {feedToken?.loginRequired
            ? t("未登录访客访问任何数据接口都会得到 401，只有 OAuth 登录与站点元信息放行。")
            : t("当前访客可匿名浏览；开启需要 SITE_MODE=public 且配好任一登录方式。")}
        </p>

        {feedToken && (
          <Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FieldLabel>{t("站点级 Feed 链接")}</FieldLabel>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => void copyText(feedToken.url, notify)}>
                  <Copy /> {t("复制")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy !== null || feedToken.source === "env"}
                  onClick={async () => {
                    setBusy("feed-token");
                    try {
                      const res = await fetch("/api/admin/site-feed-token", { method: "POST", headers: authHeaders() });
                      const data = (await res.json().catch(() => ({}))) as typeof feedToken | { error?: string };
                      if (!res.ok) return notify((data as { error?: string }).error ?? t("重置失败"));
                      setFeedToken(data as typeof feedToken);
                      notify(t("已重置，旧链接立即失效"));
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {busy === "feed-token" ? <Spinner /> : <RefreshCw />} {t("重置")}
                </Button>
              </div>
            </div>
            <code className="block overflow-x-auto rounded-md border bg-muted px-3 py-2 font-mono text-sm whitespace-nowrap">
              {feedToken.url}
            </code>
            <FieldDescription>
              {feedToken.source === "env"
                ? t("token 来自 SITE_FEED_TOKEN 环境变量，面板改不了；要换请在部署配置里修改后重启。")
                : t("重置后旧 token 立即失效，已分发的订阅链接需要重新分发。")}
            </FieldDescription>
          </Field>
        )}
      </Section>

      <Section icon={Ticket} title={t("邀请码")} desc={t("为新用户生成邀请码，可设置使用次数与有效期；已有账号无需重复注册。")}>
        <div className="flex flex-wrap items-end gap-4">
          {[
            { label: t("数量"), value: inviteCount, set: setInviteCount, max: 50 },
            { label: t("每码可用次数"), value: inviteUses, set: setInviteUses, max: 10000 },
            { label: t("有效天数（0=永久）"), value: inviteDays, set: setInviteDays, max: 3650 },
          ].map((f, idx) => (
            <Field key={f.label} className="w-36">
              <FieldLabel htmlFor={`invite-f-${idx}`}>{f.label}</FieldLabel>
              <Input
                id={`invite-f-${idx}`}
                type="number"
                min={0}
                max={f.max}
                value={f.value}
                onChange={(e) => f.set(Number(e.target.value))}
                className="tabular-nums"
              />
            </Field>
          ))}
          <Field className="w-48">
            <FieldLabel htmlFor="invite-note">{t("备注")}</FieldLabel>
            <Input
              id="invite-note"
              value={inviteNote}
              onChange={(e) => setInviteNote(e.target.value)}
              placeholder={t("可选")}
            />
          </Field>
          <Button
            type="button"
            onClick={async () => {
              setBusy("invite");
              try {
                const res = await fetch("/api/admin/invites", {
                  method: "POST",
                  headers: jsonAuth(),
                  body: JSON.stringify({ count: inviteCount, maxUses: inviteUses, expiresDays: inviteDays, note: inviteNote }),
                });
                const data = (await res.json().catch(() => ({}))) as { created?: Invite[]; codes?: Invite[]; error?: string };
                if (!res.ok) return notify(data.error ?? t("生成失败"));
                setInvites((data.codes ?? []) as Invite[]);
                notify(t("已生成 {n} 个邀请码", { n: data.created?.length ?? 0 }));
                setInviteNote("");
              } finally {
                setBusy(null);
              }
            }}
            disabled={busy !== null}
          >
            {busy === "invite" ? <Spinner /> : <Ticket />} {t("生成")}
          </Button>
        </div>

        {invites.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyDescription>{t("还没有邀请码")}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="max-h-80 overflow-auto rounded-lg border">
            <Table>
              <TableBody>
                {invites.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono font-medium">{v.code}</TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">
                      {v.used_count}/{v.max_uses}
                    </TableCell>
                    <TableCell className="max-w-48 truncate text-muted-foreground">
                      {v.note && <>· {v.note}</>}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {v.expires_at && t("· {date} 到期", { date: v.expires_at.slice(0, 10) })}
                    </TableCell>
                    <TableCell>
                      {v.disabled === 1 && <Badge variant="secondary">{t("已停用")}</Badge>}
                    </TableCell>
                    <TableCell className="w-0">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => void copyText(v.code, notify)}
                          title={t("复制")}
                          aria-label={t("复制")}
                        >
                          <Copy />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            const res = await fetch("/api/admin/invites/" + v.id, {
                              method: "PATCH",
                              headers: jsonAuth(),
                              body: JSON.stringify({ disabled: v.disabled !== 1 }),
                            });
                            if (res.ok) setInvites(((await res.json()) as { codes: Invite[] }).codes);
                          }}
                        >
                          {v.disabled === 1 ? t("启用") : t("停用")}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            const res = await fetch("/api/admin/invites/" + v.id, { method: "DELETE", headers: authHeaders() });
                            if (res.ok) setInvites(((await res.json()) as { codes: Invite[] }).codes);
                          }}
                          className="text-destructive hover:text-destructive"
                        >
                          {t("删除")}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>

      <Section icon={Users} title={t("已注册用户（{n}）", { n: users.length })} desc={t("封禁会同时清掉该用户的登录态；个人 Bot 推送也会随之停用。本地账号没有第三方授权，只能由管理员在这里创建。")}>
        {users.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyDescription>{t("还没有用户")}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="max-h-96 overflow-auto rounded-lg border">
            <Table>
              <TableBody>
                {users.map((u) => (
                  <Fragment key={u.id}>
                    <TableRow>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">{u.name ?? u.username}</span>
                          <span className="text-xs text-muted-foreground">@{u.username}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="secondary">TL{u.trust_level}</Badge>
                          {u.disabled === 1 && <Badge variant="alert">{t("已封禁")}</Badge>}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {t("收藏 {starred} · 关闭 {hidden}", { starred: u.starred, hidden: u.hidden })} {u.push_enabled === 1 ? t("· 个人推送") : ""}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{t("最近 {date}", { date: u.last_login_at.slice(0, 10) })}</TableCell>
                      <TableCell className="w-0">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-expanded={resetFor === u.id}
                            onClick={() => {
                              setResetFor(resetFor === u.id ? null : u.id);
                              setResetPass("");
                              setIssued(null);
                            }}
                          >
                            <KeyRound /> {t("重置密码")}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={async () => {
                              const res = await fetch("/api/admin/users/" + u.id, {
                                method: "PATCH",
                                headers: jsonAuth(),
                                body: JSON.stringify({ disabled: u.disabled !== 1 }),
                              });
                              if (res.ok) {
                                setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, disabled: u.disabled === 1 ? 0 : 1 } : x)));
                                notify(u.disabled === 1 ? t("已解封") : t("已封禁"));
                              }
                            }}
                            className={u.disabled === 1 ? undefined : "text-destructive hover:text-destructive"}
                          >
                            {u.disabled === 1 ? <Check /> : <Ban />}
                            {u.disabled === 1 ? t("解封") : t("封禁")}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    {resetFor === u.id && (
                      <TableRow className="bg-muted/50 hover:bg-muted/50">
                        <TableCell colSpan={5}>
                          <div className="flex flex-wrap items-center gap-2">
                            <Input
                              value={resetPass}
                              onChange={(e) => setResetPass(e.target.value)}
                              placeholder={t("新密码（留空则生成一次性密码）")}
                              maxLength={128}
                              className="w-64 font-mono"
                            />
                            <Button
                              type="button"
                              size="sm"
                              disabled={busy !== null}
                              onClick={async () => {
                                setBusy("reset-password");
                                try {
                                  const res = await fetch("/api/admin/users/" + u.id + "/password", {
                                    method: "POST",
                                    headers: jsonAuth(),
                                    body: JSON.stringify(resetPass ? { password: resetPass } : {}),
                                  });
                                  const data = (await res.json().catch(() => ({}))) as { password?: string; error?: string };
                                  if (!res.ok) return notify(data.error ?? t("重置失败"));
                                  setIssued(data.password ?? t("已重置，旧密码立即失效"));
                                  setResetPass("");
                                } finally {
                                  setBusy(null);
                                }
                              }}
                            >
                              {busy === "reset-password" ? <Spinner /> : <KeyRound />} {t("确认重置")}
                            </Button>
                            {issued && (
                              <span className="inline-flex items-center gap-1">
                                <code className="rounded-md bg-deal-subtle px-2 py-1 font-mono text-sm text-deal select-all">{issued}</code>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => void copyText(issued, notify)}
                                  title={t("复制")}
                                  aria-label={t("复制")}
                                >
                                  <Copy />
                                </Button>
                              </span>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {/* 本地账号（账号密码登录）：站点不开放自助注册，只能在这里发号 */}
        <div className="flex flex-wrap items-end gap-4 border-t pt-6">
          <Field className="w-48">
            <FieldLabel htmlFor="local-name">{t("本地账号用户名")}</FieldLabel>
            <Input
              id="local-name"
              value={localName}
              onChange={(e) => setLocalName(e.target.value)}
              placeholder="member-01"
              maxLength={32}
              className="font-mono"
            />
          </Field>
          <Field className="w-52">
            <FieldLabel htmlFor="local-pass">{t("初始密码")}</FieldLabel>
            <Input
              id="local-pass"
              value={localPass}
              onChange={(e) => setLocalPass(e.target.value)}
              placeholder={t("至少 8 位")}
              maxLength={128}
              className="font-mono"
            />
          </Field>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null || !localName.trim() || localPass.length < 8}
            onClick={async () => {
              setBusy("create-local");
              try {
                const res = await fetch("/api/admin/users/local", {
                  method: "POST",
                  headers: jsonAuth(),
                  body: JSON.stringify({ username: localName.trim(), password: localPass }),
                });
                const data = (await res.json().catch(() => ({}))) as { error?: string };
                if (!res.ok) return notify(data.error ?? t("创建失败"));
                notify(t("已创建本地账号 {name}", { name: localName.trim() }));
                setLocalName("");
                setLocalPass("");
                void loadAll();
              } finally {
                setBusy(null);
              }
            }}
          >
            {busy === "create-local" ? <Spinner /> : <KeyRound />} {t("创建本地账号")}
          </Button>
        </div>
      </Section>

      <Section icon={Megaphone} title={t("入站公告与新手引导")} desc={t("公告按版本提示一次，不阻断浏览；聚光灯导览会带新访客走一遍主要入口。两者各自有版本号，改版本号后所有人下次进站重看一次。")}>
        {!onboarding ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner aria-hidden /> {t("加载中…")}</div>
        ) : (
          <FieldGroup className="gap-6">
            <Field>
              <FieldLabel htmlFor="onboarding-title">{t("标题")}</FieldLabel>
              <Input
                id="onboarding-title"
                defaultValue={onboarding.title}
                onBlur={(e) => e.target.value !== onboarding.title && void saveOnboarding({ title: e.target.value })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="onboarding-content">{t("正文")}</FieldLabel>
              <Textarea
                id="onboarding-content"
                defaultValue={onboarding.content}
                rows={6}
                onBlur={(e) => e.target.value !== onboarding.content && void saveOnboarding({ content: e.target.value })}
                className="field-sizing-fixed"
              />
            </Field>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <Field orientation="horizontal" className="w-auto">
                <Checkbox
                  id="onboarding-enabled"
                  checked={onboarding.enabled}
                  onCheckedChange={(v) => void saveOnboarding({ enabled: v === true })}
                />
                <FieldLabel htmlFor="onboarding-enabled" className="font-normal">{t("启用公告")}</FieldLabel>
              </Field>
              <Field orientation="horizontal" className="w-auto">
                <Checkbox
                  id="onboarding-guide"
                  checked={onboarding.showGuideCards}
                  onCheckedChange={(v) => void saveOnboarding({ showGuideCards: v === true })}
                />
                <FieldLabel htmlFor="onboarding-guide" className="font-normal">{t("显示使用指南")}</FieldLabel>
              </Field>
              <Badge variant="outline" className="tabular-nums">{t("当前版本 v{n}", { n: onboarding.version })}</Badge>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void saveOnboarding({ bumpVersion: true })}
              >
                {t("更新版本并重新提示")}
              </Button>
            </div>

            <FieldSeparator />

            {/* 聚光灯导览：与公告共用 Onboarding 配置，但版本号独立 */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <Field orientation="horizontal" className="w-auto">
                <Checkbox
                  id="onboarding-tour"
                  checked={onboarding.tourEnabled !== false}
                  onCheckedChange={(v) => void saveOnboarding({ tourEnabled: v === true })}
                />
                <FieldLabel htmlFor="onboarding-tour" className="font-normal">{t("启用新手导览")}</FieldLabel>
              </Field>
              <Badge variant="outline" className="tabular-nums">{t("当前导览 v{n}", { n: onboarding.tourVersion ?? 1 })}</Badge>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => window.dispatchEvent(new Event("radar-start-tour"))}
                >
                  {t("查看导览")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void saveOnboarding({ bumpTourVersion: true })}
                >
                  {t("重置导览（所有人重看）")}
                </Button>
              </div>
            </div>
          </FieldGroup>
        )}
      </Section>

      <Section
        icon={DownloadCloud}
        title={t("版本与更新")}
        desc={t("容器内无法重建镜像，会如实提示边界，不会假装能自更新。")}
        action={
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void runCheck()}
              disabled={busy !== null}
            >
              {busy === "check" ? <Spinner /> : <RefreshCw />} {t("检查更新")}
            </Button>
            {check?.canAutoUpdate && (
              <Button
                type="button"
                size="sm"
                onClick={() => void runUpdate()}
                disabled={busy !== null}
              >
                {busy === "update" ? <Spinner /> : <DownloadCloud />} {t("备份并一键更新")}
              </Button>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="secondary" className="font-mono">
            v{build?.version ?? "?"} {build?.commitShort ? "· " + build.commitShort : ""}
          </Badge>
          <span className="text-muted-foreground">{build ? (MODE_LABEL[build.runtimeMode] ?? build.runtimeMode) : ""}</span>
        </div>

        {check && (
          <div className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
            <div className="font-medium">
              {check.available ? t("落后 {n} 个提交", { n: check.behind }) : t("已是最新")}
              {check.latest ? t(" · 最新 {short} {message}", { short: check.latest.short, message: check.latest.message }) : ""}
            </div>
            {check.notes.map((n) => (
              <div key={n} className="text-muted-foreground">
                · {n}
              </div>
            ))}
            {check.dirtyFiles.length > 0 && (
              <div className="font-mono text-xs text-destructive">{check.dirtyFiles.slice(0, 6).join(" · ")}</div>
            )}
            {check.commits.length > 0 && (
              <ul className="divide-y rounded-md border">
                {check.commits.slice(0, 8).map((c) => (
                  <li key={c.short} className="flex gap-3 px-3 py-2">
                    <span className="shrink-0 font-mono text-muted-foreground">{c.short}</span>
                    <span className="truncate">{c.message}</span>
                  </li>
                ))}
              </ul>
            )}
            {check.runtimeMode === "docker-readonly" && hostCmd && (
              <code className="block rounded-md border bg-muted px-3 py-2 font-mono text-xs break-all">
                {hostCmd}
              </code>
            )}
          </div>
        )}

        {job && (
          <div className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{t("更新任务 {status}", { status: job.status })}</span>
              {job.restartScheduled && <span className="text-muted-foreground">{t("· 已安排重启")}</span>}
              {job.error && <span className="text-destructive">· {job.error}</span>}
            </div>
            {job.steps.map((s) => (
              <div key={s.name} className="flex items-center gap-2">
                <span className={s.status === "done" ? "text-deal" : s.status === "failed" ? "text-alert" : "text-muted-foreground"}>
                  {s.status === "done" ? "✔" : s.status === "failed" ? "✘" : "…"}
                </span>
                {s.name}
                {s.detail && <span className="truncate text-muted-foreground">· {s.detail}</span>}
              </div>
            ))}
            {job.log && (
              <pre className="max-h-40 overflow-auto rounded-md border bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                {job.log}
              </pre>
            )}
          </div>
        )}
      </Section>

      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <ShieldCheck className="size-4" />
        {t("站点设置仅管理员可修改，普通账号不会获得管理权限。")}
      </p>
    </div>
  );
}
