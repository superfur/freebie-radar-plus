import { useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import type { Bootstrap } from "../lib/session.ts";
import { t } from "../lib/i18n.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

/**
 * 「我的」页顶部的账号区块：登录方式 + 设置/修改密码。
 *
 * 放在这里而不是推送到面板里：密码属于账号域（推送面板只该管推送渠道），
 * 而且本地账号登录后唯一会来「我的」找一个账号入口。
 */
export function AccountPanel({ boot }: { boot: Bootstrap }) {
  const user = boot.user;
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // 保存成功后本地翻一下，不用为了一个布尔值整页重载
  const hasPassword = Boolean(user?.hasPassword) || done;

  if (!user) return null;

  const provider = user.linuxdoId === null
    ? t("本地账号")
    : user.linuxdoId < 0
      ? "GitHub"
      : "LINUX DO";

  const submit = async () => {
    setError(null);
    if (newPassword !== confirm) {
      setError(t("两次输入的新密码不一致"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/password/set", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword: currentPassword || undefined, newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? t("保存失败"));
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirm("");
      setDone(true);
    } catch {
      setError(t("网络异常，请重试"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="size-4 text-primary" /> {t("账号与密码")}
          <Badge variant="secondary">{provider}</Badge>
          <span className="font-mono text-sm font-normal text-muted-foreground">@{user.username}</span>
        </CardTitle>
        <CardDescription>
          {hasPassword
            ? t("已设置密码：之后可以用「账号 / 密码」登录，不依赖第三方授权。修改需要先验证当前密码。")
            : t("还没有设置密码。设置后你会多一种登录方式；OAuth 账号第一次设置不需要旧密码。")}
        </CardDescription>
      </CardHeader>

      <form
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <CardContent>
          <FieldGroup className="gap-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {done && !error && (
              <Alert role="status">
                <AlertDescription className="text-deal">{t("密码已保存")}</AlertDescription>
              </Alert>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              {hasPassword && (
                <Field>
                  <FieldLabel htmlFor="account-current-password">{t("当前密码")}</FieldLabel>
                  <Input
                    id="account-current-password"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    maxLength={128}
                  />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="account-new-password">{t("新密码")}</FieldLabel>
                <Input
                  id="account-new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  maxLength={128}
                  placeholder={t("至少 8 位")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="account-confirm-password">{t("确认新密码")}</FieldLabel>
                <Input
                  id="account-confirm-password"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  maxLength={128}
                />
              </Field>
            </div>
          </FieldGroup>
        </CardContent>
        <CardFooter className="border-t">
          <Button
            type="submit"
            disabled={busy || newPassword.length < 8 || !confirm}
          >
            {busy ? <Spinner /> : <KeyRound />}
            {hasPassword ? t("修改密码") : t("设置密码")}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
