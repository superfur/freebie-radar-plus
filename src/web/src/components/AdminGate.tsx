import { useEffect, useState } from "react";
import { KeyRound, Lock, ShieldCheck } from "lucide-react";
import { getToken, setToken, clearToken, verifyToken, ADMIN_AUTH_EVENT } from "../lib/auth.ts";
import { t } from "../lib/i18n.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";

/**
 * 管理区登录门：拦在 #/admin/* 前面。
 * 服务端没设 ADMIN_TOKEN 时直接放行（protectedMode=false）。
 */
export function AdminGate({
  protectedMode,
  authChecked = true,
  entryAllowed = true,
  onAuthChange,
  children,
}: {
  protectedMode: boolean;
  /** 服务端是否需要密码还没问清楚前，登录门不能当作免密放行 */
  authChecked?: boolean;
  entryAllowed?: boolean;
  onAuthChange?: (authed: boolean) => void;
  children: React.ReactNode;
}) {
  const [authed, setAuthed] = useState(false);
  const [input, setInput] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  // 服务端是否需要密码还没问清楚之前，既不能放行也不能判拒绝
  useEffect(() => {
    let alive = true;
    if (!authChecked) return;
    if (!entryAllowed) setAuthed(false);
    else if (!protectedMode) setAuthed(true);
    else if (getToken()) {
      setChecking(true);
      void verifyToken(getToken()).then((ok) => {
        if (alive) { setAuthed(ok); onAuthChange?.(ok); }
      }).catch(() => { if (alive) setError(t("无法验证管理凭据，请重试")); })
        .finally(() => { if (alive) setChecking(false); });
    } else setAuthed(false);
    return () => { alive = false; };
  }, [authChecked, protectedMode, onAuthChange, entryAllowed]);

  useEffect(() => {
    const expire = () => { setAuthed(false); setError(t("管理凭据已失效，请重新登录")); onAuthChange?.(false); };
    window.addEventListener(ADMIN_AUTH_EVENT, expire);
    return () => window.removeEventListener(ADMIN_AUTH_EVENT, expire);
  }, [onAuthChange]);

  if (!entryAllowed) {
    return <Alert className="mx-auto max-w-sm">
      <Lock />
      <AlertDescription>{t("此域名不开放管理登录，请从站长配置的专用管理入口访问。普通登录与个人推送不受影响。")}</AlertDescription>
    </Alert>;
  }
  if (!authChecked) return null;
  if (!protectedMode || authed) {
    return (
      <div className="flex flex-col gap-6">
        {protectedMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-4 py-2 text-card-foreground">
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="size-4 text-deal" /> {t("已登录管理区")}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                clearToken();
                setAuthed(false);
                onAuthChange?.(false);
                setInput("");
              }}
            >
              {t("退出登录")}
            </Button>
          </div>
        )}
        {children}
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm">
      <Card>
        <CardHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-lg bg-muted text-primary">
            <Lock className="size-5" />
          </div>
          <CardTitle className="text-xl">{t("管理区需要密码")}</CardTitle>
          <CardDescription className="flex items-center gap-1">{t("在 .env 里设置的")} <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">ADMIN_TOKEN</code></CardDescription>
        </CardHeader>

        <CardContent>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const v = input.trim();
              if (!v) return;
              setChecking(true);
              setError("");
              try {
                if (await verifyToken(v)) {
                  setToken(v);
                  setAuthed(true);
                  onAuthChange?.(true);
                } else {
                  setError(t("密码不对"));
                }
              } catch {
                setError(t("无法连接服务端"));
              } finally {
                setChecking(false);
              }
            }}
          >
            <FieldGroup className="gap-4">
              <Field>
                <InputGroup>
                  <InputGroupInput
                    type="password"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder={t("管理密码")}
                    autoFocus
                  />
                  <InputGroupAddon><KeyRound /></InputGroupAddon>
                </InputGroup>
                {error && <FieldError>{error}</FieldError>}
              </Field>
              <Button
                type="submit"
                disabled={checking || !input.trim()}
                className="w-full"
              >
                {checking ? <Spinner /> : <ShieldCheck />}
                {t("进入管理区")}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>

        <CardFooter>
          <p className="text-sm text-muted-foreground">
            {t("凭据仅保存在当前标签页；关闭后不会继续保存。资源流和每日精选无需管理密码。")}
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
