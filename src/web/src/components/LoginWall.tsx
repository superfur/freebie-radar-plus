import { useState } from "react";
import { AlertTriangle, Github, KeyRound, Lock, LogIn, Radar, ShieldCheck, Ticket } from "lucide-react";
import type { Bootstrap } from "../lib/session.ts";
import { t } from "../lib/i18n.ts";
import { HASH_MESSAGES } from "./AuthModal.tsx";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * 登录墙首屏（LOGIN_REQUIRED=1 且未登录）。
 *
 * 只在登录墙生效时挂载：访客进站看不到列表、频道、统计，只有这一张卡。
 * 刻意不复用 AuthModal：那是「浏览中顺手登录」的浮层，这里是「进站唯一的门」，
 * 两者信息密度与失败提示都不一样（这里要能完整走完邀请码注册）。
 */
export function LoginWall({
  boot,
  initialHash,
  onAdmin,
}: {
  boot: Bootstrap;
  initialHash?: string | null;
  /** 站长入口：登录墙不能把没建成员账号的站长锁在管理区外 */
  onAdmin?: () => void;
}) {
  const inviteRequired = initialHash === "invite-required";
  const [invite, setInvite] = useState("");
  // 纯本地账号部署没有 OAuth，默认就落在密码表单上
  const [mode, setMode] = useState<"oauth" | "password">(boot.oauthConfigured || boot.githubConfigured ? "oauth" : "password");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialHash ? (HASH_MESSAGES[initialHash] ?? null) : null);

  const startLogin = (provider: "linuxdo" | "github" = "linuxdo") => {
    const code = invite.trim();
    window.location.href = `/api/auth/${provider}/login` + (code ? "?invite=" + encodeURIComponent(code) : "");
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
      // 会话已经种好，整页重载让首屏按登录态重新渲染
      window.location.href = "/";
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
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? t("登录失败，请重试"));
        return;
      }
      window.location.href = "/";
    } catch {
      setError(t("网络异常，请重试"));
    } finally {
      setBusy(null);
    }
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
      if (data.needInvite) {
        setError(data.error ?? data.message ?? t("站点开启了邀请码注册，请填写邀请码完成注册"));
        return;
      }
      window.location.href = "/";
    } catch {
      setError(t("网络异常，请重试"));
    } finally {
      setBusy(null);
    }
  };

  const showInviteInput = inviteRequired || boot.registrationMode === "invite";

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex items-center gap-2 self-center font-medium">
          <div className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Radar className="size-4" />
          </div>
          <h1 className="text-sm font-semibold">{t("资源雷达")}</h1>
        </div>

        <Card>
          <CardHeader className="text-center">
            <CardTitle className="flex items-center justify-center gap-2 text-xl">
              <Lock className="size-5 text-muted-foreground" /> {t("需要登录")}
            </CardTitle>
            <CardDescription>
              {t("本站不开放匿名浏览：登录后才能查看福利列表、频道、统计与 RSS 订阅。")}
            </CardDescription>
          </CardHeader>

          <CardContent>
            <FieldGroup className="gap-4">
              {error && (
                <Alert variant="destructive">
                  <AlertTriangle />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              {boot.loginEnabled && (boot.oauthConfigured || boot.githubConfigured) && (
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
              {!boot.loginEnabled ? (
                <Alert>
                  <AlertDescription>{t("站点当前已关闭登录入口，请联系站长。")}</AlertDescription>
                </Alert>
              ) : (
                <>
                  {showInviteInput && mode === "oauth" && (
                    <Field>
                      <FieldLabel htmlFor="wall-invite">{t("邀请码")}</FieldLabel>
                      <Input
                        id="wall-invite"
                        value={invite}
                        onChange={(e) => setInvite(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            if (inviteRequired) void submitInvite();
                            else startLogin();
                          }
                        }}
                        placeholder={inviteRequired ? "FR-XXXX-XXXX" : t("新用户必填，老用户留空")}
                        maxLength={32}
                        autoFocus={inviteRequired}
                        className="font-mono tracking-wider"
                      />
                    </Field>
                  )}

                  {inviteRequired ? (
                    <Button
                      type="button"
                      onClick={() => void submitInvite()}
                      disabled={busy === "invite" || !invite.trim()}
                      className="w-full"
                    >
                      {busy === "invite" ? <Spinner /> : <Ticket />}
                      {t("验证并完成注册")}
                    </Button>
                  ) : mode === "password" ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitPassword();
                      }}
                    >
                      <FieldGroup className="gap-4">
                        <Field>
                          <FieldLabel htmlFor="wall-username">{t("用户名")}</FieldLabel>
                          <Input
                            id="wall-username"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            autoComplete="username"
                            maxLength={32}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="wall-password">{t("密码")}</FieldLabel>
                          <Input
                            id="wall-password"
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
                      </FieldGroup>
                    </form>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <Button
                        type="button"
                        onClick={() => startLogin("linuxdo")}
                        disabled={!boot.oauthConfigured}
                        className="w-full"
                      >
                        <LogIn />
                        {t("跳转 LINUX DO 授权")}
                      </Button>
                      {boot.githubConfigured && (
                        <Button
                          type="button"
                          onClick={() => startLogin("github")}
                          variant="outline"
                          className="w-full"
                        >
                          <Github /> {t("跳转 GitHub 授权")}
                        </Button>
                      )}
                      {!boot.oauthConfigured && !boot.githubConfigured && (
                        <FieldDescription>{t("服务端还没有配置登录凭据，请联系站长。")}</FieldDescription>
                      )}
                    </div>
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
                    </FieldSet>
                  )}
                </>
              )}

              <FieldDescription className="text-center">
                {t("站点不开放自助注册：新账号需要邀请码或由站长创建。")}
              </FieldDescription>
            </FieldGroup>
          </CardContent>

          {/* 站长入口：管理区认的是 ADMIN_TOKEN，不是成员身份；没有这个入口，
              没建成员账号的站长开了登录墙就再也进不去管理区。 */}
          {onAdmin && (
            <CardFooter className="justify-between gap-2 border-t">
              <span className="text-sm text-muted-foreground">{t("站长？")}</span>
              <Button type="button" onClick={onAdmin} variant="ghost" size="sm">
                <ShieldCheck /> {t("管理员登录")}
              </Button>
            </CardFooter>
          )}
        </Card>
      </div>
    </div>
  );
}
