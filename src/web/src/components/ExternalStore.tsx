import { useEffect, useState } from "react";
import { Check, Copy, Download, Plug, RefreshCw, Terminal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { t } from "../lib/i18n.ts";

type CatalogEntry = {
  id: string;
  name: string;
  category: string;
  description: string;
  builtin?: boolean;
  selfHosted?: { docs: string; command: string };
  installed: boolean;
  enabled: boolean;
  needsSetup: boolean;
};

const CATEGORY_LABEL: Record<string, string> = {
  resource: t("资源"),
  game: t("游戏"),
  book: t("图书论文"),
  code: t("代码模型"),
  news: t("资讯"),
  media: t("影音"),
  web: t("网页"),
};

/**
 * 插件商店。卡片来自服务端目录（src/server/external/catalog.ts），
 * 安装即写入 external_providers —— 纯配置式的装完立刻能用，
 * 需自建服务的（PanSou / SearXNG）装完给出部署命令并保持停用，填了地址再开。
 */
export function ExternalStore({ onInstalled }: { onInstalled: () => void }) {
  const [entries, setEntries] = useState<CatalogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);

  async function load() {
    try {
      const r = await fetch("/api/external/catalog", { cache: "no-cache" });
      const body = (await r.json().catch(() => ({}))) as { entries?: CatalogEntry[]; error?: string };
      if (!r.ok) throw new Error(body.error ?? `${r.status}`);
      setEntries(body.entries ?? []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function install(entry: CatalogEntry) {
    setBusy(entry.id);
    try {
      const r = await fetch(`/api/external/catalog/${encodeURIComponent(entry.id)}/install`, { method: "POST" });
      const body = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!r.ok) throw new Error(body.error ?? `${r.status}`);
      setNote((prev) => ({ ...prev, [entry.id]: body.message ?? t("已安装") }));
      await load();
      onInstalled();
    } catch (err) {
      setNote((prev) => ({ ...prev, [entry.id]: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(null);
    }
  }

  async function test(entry: CatalogEntry) {
    setTesting(entry.id);
    try {
      const r = await fetch(`/api/external/providers/${encodeURIComponent(entry.id)}/test`, { method: "POST" });
      const body = (await r.json().catch(() => ({}))) as { ok?: boolean; hits?: number; elapsedMs?: number; error?: string };
      if (!r.ok) throw new Error(body.error ?? `${r.status}`);
      setNote((prev) => ({
        ...prev,
        [entry.id]: body.ok
          ? t("连通正常 · {n} 条 · {ms}ms", { n: body.hits ?? 0, ms: body.elapsedMs ?? 0 })
          : t("失败：{msg}", { msg: body.error ?? "?" }),
      }));
    } catch (err) {
      setNote((prev) => ({ ...prev, [entry.id]: err instanceof Error ? err.message : String(err) }));
    } finally {
      setTesting(null);
    }
  }

  async function copyCommand(entry: CatalogEntry) {
    if (!entry.selfHosted) return;
    try {
      await navigator.clipboard.writeText(entry.selfHosted.command);
      setCopied(entry.id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* 忽略 */
    }
  }

  const categories = ["all", ...new Set((entries ?? []).map((e) => e.category))];
  const shown = (entries ?? []).filter((e) => category === "all" || e.category === category);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          spacing={2}
          value={category}
          onValueChange={(v) => { if (v) setCategory(v); }}
          className="flex-wrap"
        >
          {categories.map((c) => (
            <ToggleGroupItem key={c} value={c}>
              {c === "all" ? t("全部") : t(CATEGORY_LABEL[c] ?? c)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void load()}
          className="ml-auto"
        >
          <RefreshCw />
          {t("刷新")}
        </Button>
      </div>

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

      {entries === null ? (
        <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"><Spinner />{t("加载中…")}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((entry) => {
            const noteText = note[entry.id];
            return (
              <Card key={entry.id} className="gap-4 py-4">
                <CardHeader className="px-4">
                  <CardTitle className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{entry.name}</span>
                    {entry.installed ? (
                      <Check className={"size-4 shrink-0 " + (entry.enabled ? "text-deal" : "text-muted-foreground")} />
                    ) : null}
                  </CardTitle>
                  <CardDescription>
                    <Badge variant="secondary">{t(CATEGORY_LABEL[entry.category] ?? entry.category)}</Badge>
                  </CardDescription>
                  {entry.installed ? (
                    <CardAction>
                      <Badge variant={entry.enabled ? "deal" : "outline"}>{entry.enabled ? t("已启用") : t("已停用")}</Badge>
                    </CardAction>
                  ) : null}
                </CardHeader>

                <CardContent className="flex flex-1 flex-col gap-3 px-4">
                  <p className="flex-1 text-sm text-muted-foreground">{entry.description}</p>

                  {entry.selfHosted ? (
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => void copyCommand(entry)}
                        className="flex w-full items-center gap-2 rounded-md bg-muted px-3 py-2 text-left font-mono text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        title={entry.selfHosted.command}
                      >
                        <Terminal className="size-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{copied === entry.id ? t("已复制部署命令") : entry.selfHosted.command}</span>
                        <Copy className="size-3.5 shrink-0" />
                      </button>
                      <a
                        href={entry.selfHosted.docs}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-fit text-xs text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
                      >
                        {t("部署文档")}
                      </a>
                    </div>
                  ) : null}

                  {noteText ? <p className="text-xs text-muted-foreground">{noteText}</p> : null}
                </CardContent>

                <CardFooter className="gap-2 px-4">
                  {entry.installed ? (
                    <>
                      <span className="text-sm text-muted-foreground">
                        {entry.needsSetup ? t("待填实例地址") : t("已安装")}
                      </span>
                      {entry.needsSetup ? null : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={testing === entry.id}
                          onClick={() => void test(entry)}
                          className="ml-auto"
                        >
                          {testing === entry.id ? <Spinner /> : <Plug />}
                          {t("检测")}
                        </Button>
                      )}
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy === entry.id}
                      onClick={() => void install(entry)}
                    >
                      {busy === entry.id ? <Spinner /> : <Download />}
                      {t("安装")}
                    </Button>
                  )}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
