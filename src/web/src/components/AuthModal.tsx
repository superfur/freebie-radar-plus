import { useEffect, useState } from "react";
import { AlertTriangle, Github, KeyRound, LogIn, Ticket, X } from "lucide-react";
import type { Bootstrap } from "../lib/session.ts";
import { t } from "../lib/i18n.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSet, FieldLegend } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const HASH_MESSAGES: Record<string, string> = {
  "login-disabled": t("站点当前已关闭登录"),
  "login-unconfigured": t("站点还没配置 LINUX DO 登录凭据"),
  "login-failed": t("登录失败，请重试"),
  "login-state-mismatch": t("登录状态校验失败（可能链接过期），请重新发起登录"),
  "login-inactive": t("该 LINUX DO 账号未激活"),
  "login-silenced": t("该 LINUX DO 账号处于禁言状态，暂时无法登录"),
  "login-trust": t("信任等级不足，站点设置了登录门槛"),
  "login-banned": t("该账号已被站点停用"),
  "register-closed": t("站点当前已停止新用户注册（老用户仍可正常登录）"),
  "quota-full": t("站点注册名额已满，暂时停止新用户注册（老用户仍可正常登录）"),
  "invite-invalid": t("邀请码无效或已用完"),
};

export function AuthModal({
  boot,
  initialHash,
  onClose,
  onDone,
}: {
  boot: Bootstrap;
  initialHash?: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [inviteMode, setInviteMode] = useState(initialHash === "invite-required");
  const [invite, setInvite] = useState("");
  // 账号密码登录（本地账号）：有 OAuth 时默认停在 OAuth，纯本地部署直接给密码表单
  const [mode, setMode] = useState<"oauth" | "password">("oauth");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    initialHash ? (HASH_MESSAGES[initialHash] ?? null) : null,
  );

  useEffect(() => {
    if (initialHash) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }, [initialHash]);

  const startLogin = (code?: string, provider: "linuxdo" | "github" = "linuxdo") => {
    const q = code?.trim() ? "?invite=" + encodeURIComponent(code.trim()) : "";
    window.location.href = `/api/auth/${provider}/login` + q;
  };

  const devLogin = async (preset: "alice" | "bob") => {
    setBusy(preset);
    setError(null);
    try {
      const res = await fetch("/api/auth/dev-login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ preset }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; needInvite?: boolean; message?: string };
      if (!res.ok) {
        setError(data.error ?? t("本地测试登录失败"));
        return;
      }
      // 邀请码模式下后端会返回 needInvite：切到补码界面，走和真实 OAuth 一样的准入
      if (data.needInvite) {
        setInviteMode(true);
        setError(data.error ?? data.message ?? null);
        return;
      }
      onDone();
    } catch {
      setError(t("网络异常，请重试"));
    } finally {
      setBusy(null);
    }
  };

  const submitPassword = async () => {
    if (!username.trim() || !password) return;
    setBusy("password");
    setError(null);
    try {
      const res = await fetch("/api/auth/password/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; locked?: boolean };
      if (!res.ok) {
        setError(data.error ?? t("登录失败，请重试"));
        return;
      }
      setPassword("");
      onDone();
    } catch {
      setError(t("网络异常，请重试"));
    } finally {
      setBusy(null);
    }
  };

  const submitInvite = async () => {
    if (!invite.trim()) return;
    setBusy("invite");
    setError(null);
    try {
      const res = await fetch("/api/auth/redeem-invite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: invite.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; expired?: boolean };
      if (!res.ok) {
        setError(data.error ?? t("邀请码校验失败"));
        return;
      }
      onDone();
    } catch {
      setError(t("网络异常，请重试"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          className="absolute top-3 right-3"
          title={t("关闭")}
        >
          <X />
        </Button>
        <DialogHeader className="pr-8">
          <DialogTitle>
            {inviteMode ? t("输入邀请码完成注册") : t("登录资源雷达")}
          </DialogTitle>
          <DialogDescription>
            {inviteMode
              ? t("你的登录身份已验证，再填一枚邀请码即可开通账号")
              : t("登录后可跨设备同步收藏与屏蔽，并绑定自己的 Telegram Bot")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-w-0 flex-col gap-4">
          {error && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {inviteMode ? (
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="auth-invite">{t("邀请码")}</FieldLabel>
                <Input
                  id="auth-invite"
                  value={invite}
                  onChange={(e) => setInvite(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void submitInvite();
                  }}
                  placeholder="FR-XXXX-XXXX"
                  maxLength={32}
                  autoFocus
                  className="font-mono tracking-wider"
                />
              </Field>
              <Button
                type="button"
                onClick={() => void submitInvite()}
                disabled={busy === "invite" || !invite.trim()}
                className="w-full"
              >
                {busy === "invite" ? <Spinner /> : <Ticket />}
                {t("验证并完成注册")}
              </Button>
              <FieldDescription>
                {t("凭证 10 分钟内有效。过期了就关掉这个窗口重新点「LINUX DO 登录」。")}
              </FieldDescription>
            </FieldGroup>
          ) : (
            <>
              {/* 两种登录方式并列：OAuth 与本地账号密码（账号只能由站长创建） */}
              {boot.loginEnabled && (
                <Tabs
                  value={mode}
                  onValueChange={(value) => {
                    if (value !== "oauth" && value !== "password") return;
                    setMode(value);
                    setError(null);
                  }}
                >
                  <TabsList aria-label={t("登录方式")} className="w-full">
                    {(["oauth", "password"] as const).map((key) => (
                      <TabsTrigger key={key} value={key}>
                        {key === "oauth" ? t("OAuth 登录") : t("账号密码")}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}

              {boot.loginEnabled && mode === "password" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitPassword();
                  }}
                >
                  <FieldGroup className="gap-4">
                    <Field>
                      <FieldLabel htmlFor="auth-username">{t("用户名")}</FieldLabel>
                      <Input
                        id="auth-username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        autoComplete="username"
                        autoFocus
                        maxLength={32}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="auth-password">{t("密码")}</FieldLabel>
                      <Input
                        id="auth-password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        maxLength={128}
                      />
                    </Field>
                    <Button
                      type="submit"
                      disabled={busy !== null || !username.trim() || !password}
                      className="w-full"
                    >
                      {busy === "password" ? <Spinner /> : <KeyRound />}
                      {t("登录")}
                    </Button>
                    <FieldDescription>{t("本地账号由站长创建，本站不开放自助注册。")}</FieldDescription>
                  </FieldGroup>
                </form>
              ) : boot.loginEnabled ? (
                <FieldGroup className="gap-4">
                  {/* 只有邀请码注册时才显示补码输入；开放注册下这里是空噪声 */}
                  {boot.registrationMode === "invite" && (
                    <Field>
                      <FieldLabel htmlFor="auth-invite">{t("邀请码")}</FieldLabel>
                      <Input
                        id="auth-invite"
                        value={invite}
                        onChange={(e) => setInvite(e.target.value.toUpperCase())}
                        placeholder={t("新用户必填，老用户留空")}
                        maxLength={32}
                        className="font-mono tracking-wider"
                      />
                    </Field>
                  )}
                  <div className="flex flex-col gap-2">
                    <Button
                      type="button"
                      onClick={() => startLogin(invite)}
                      disabled={!boot.oauthConfigured}
                      className="w-full"
                    >
                      <LogIn />
                      {t("跳转 LINUX DO 授权")}
                    </Button>
                    {boot.githubConfigured && (
                      <Button
                        type="button"
                        onClick={() => startLogin(invite, "github")}
                        variant="outline"
                        className="w-full"
                      >
                        <Github /> {t("跳转 GitHub 授权")}
                      </Button>
                    )}
                  </div>
                  {!boot.oauthConfigured && (
                    <FieldDescription>
                      {t("服务端还没有配置 LINUXDO_CLIENT_ID / SECRET，先按下方的本地测试账号体验。")}
                    </FieldDescription>
                  )}
                </FieldGroup>
              ) : (
                <Alert>
                  <AlertDescription>{t("站点当前已关闭登录入口。已有登录态不受影响。")}</AlertDescription>
                </Alert>
              )}

              {boot.devMockEnabled && (
                <FieldSet className="gap-3 rounded-lg border p-4">
                  <FieldLegend variant="label" className="mb-0">{t("本地测试账号（仅非生产环境可见）")}</FieldLegend>
                  <div className="flex gap-2">
                    {(["alice", "bob"] as const).map((preset) => (
                      <Button
                        key={preset}
                        type="button"
                        onClick={() => void devLogin(preset)}
                        disabled={busy !== null}
                        variant="outline"
                        size="sm"
                        className="flex-1"
                      >
                        {busy === preset ? <Spinner /> : null}
                        {t("账号")} {preset === "alice" ? "A" : "B"}
                      </Button>
                    ))}
                  </div>
                  <FieldDescription>
                    {t("用来验证「A 关掉的条目不会影响 B」，以及两个账号各自推送到自己的 Bot。")}
                  </FieldDescription>
                </FieldSet>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
