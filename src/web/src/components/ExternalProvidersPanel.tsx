import { useEffect, useState } from "react";
import { Copy, Download, Pencil, Plug, Plus, Save, Store, Trash2, X } from "lucide-react";
import { ExternalStore } from "./ExternalStore.tsx";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { t } from "../lib/i18n.ts";

const JSON_AREA = "field-sizing-fixed min-h-0 resize-y font-mono";
const CODE = "rounded bg-muted px-1 py-0.5 font-mono text-xs";

type Row = { id: string; label: string; builtin: boolean; enabled: boolean; config: Record<string, unknown> };

/** 新增源的默认模板：URL 模板 + 结果数组路径 + 字段映射，覆盖大多数 JSON 搜索接口。 */
const NEW_TEMPLATE = {
  url: "https://example.com/api/search?q={{query}}",
  method: "GET",
  listPath: "data.list",
  fieldMap: { title: "name", url: "link", extractCode: "pwd" },
};

/**
 * 外部检索源管理。
 *
 * 这里只管「外部检索」抽屉用到的第三方源 —— 它们和 collectors（时间线数据源）是两套东西：
 * 外部结果永不落 items，所以这一页没有分类/间隔/游标这些字段，只有地址与字段映射。
 */
export function ExternalProvidersPanel() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editJson, setEditJson] = useState("");

  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<"store" | "installed">("store");
  const [sharing, setSharing] = useState(false);
  const [shareText, setShareText] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [shareResult, setShareResult] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [newId, setNewId] = useState("");
  const [newLabel, setNewLabel] = useState("");

  async function load() {
    try {
      const r = await fetch("/api/external/providers/config", { cache: "no-cache" });
      const body = (await r.json().catch(() => ({}))) as { providers?: Row[]; error?: string };
      if (!r.ok) throw new Error(body.error ?? `${r.status}`);
      setRows(body.providers ?? []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function put(id: string, payload: { label?: string; enabled?: boolean; config?: Record<string, unknown> }) {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/external/providers/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(body.error ?? `${r.status}`);
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function toggle(row: Row) {
    await put(row.id, { enabled: !row.enabled });
  }

  function startEdit(row: Row) {
    setEditing(row.id);
    setEditLabel(row.label);
    setEditJson(JSON.stringify(row.config, null, 2));
    setError(null);
    setAdding(false);
  }

  async function saveEdit(row: Row) {
    let config: Record<string, unknown>;
    try {
      const parsed = JSON.parse(editJson);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(t("config 必须是 JSON 对象"));
      config = parsed as Record<string, unknown>;
    } catch (err) {
      setError(t("配置不是合法 JSON：{msg}", { msg: err instanceof Error ? err.message : String(err) }));
      return;
    }
    if (await put(row.id, { label: editLabel, enabled: row.enabled, config })) setEditing(null);
  }

  async function create() {
    const id = newId.trim().toLowerCase();
    if (!id) {
      setError(t("请先填 id"));
      return;
    }
    if (await put(id, { label: newLabel.trim() || id, enabled: true, config: NEW_TEMPLATE })) {
      setNewId("");
      setNewLabel("");
      setAdding(false);
    }
  }

  async function doImport() {
    if (!shareText.trim() && !shareUrl.trim()) {
      setShareResult(t("粘贴 JSON 或填一个地址"));
      return;
    }
    setBusy(true);
    setShareResult(null);
    try {
      const r = await fetch("/api/external/providers/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: shareText.trim(), url: shareUrl.trim() }),
      });
      const body = (await r.json().catch(() => ({}))) as { imported?: number; skipped?: { id: string; reason: string }[]; error?: string };
      if (!r.ok) throw new Error(body.error ?? `${r.status}`);
      await load();
      const skipped = body.skipped ?? [];
      setShareResult(
        skipped.length
          ? t("导入 {n} 个，跳过 {m} 个：{list}", { n: body.imported ?? 0, m: skipped.length, list: skipped.map((s) => `${s.id}（${s.reason}）`).join("、") })
          : t("已导入 {n} 个源", { n: body.imported ?? 0 }),
      );
      setShareText("");
      setShareUrl("");
    } catch (err) {
      setShareResult(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function copyOne(row: Row) {
    try {
      const r = await fetch(`/api/external/providers/${encodeURIComponent(row.id)}/export`);
      const body = (await r.json()) as Record<string, unknown>;
      if (!r.ok) throw new Error(String(body.error ?? r.status));
      await navigator.clipboard.writeText(JSON.stringify(body, null, 2));
      setCopied(row.id);
      setTimeout(() => setCopied(null), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function copyAll() {
    try {
      const r = await fetch("/api/external/providers/export");
      const body = await r.json();
      await navigator.clipboard.writeText(JSON.stringify(body, null, 2));
      setCopied("__all__");
      setTimeout(() => setCopied(null), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function remove(row: Row) {
    if (!window.confirm(t("删除外部源「{name}」？它的缓存也会一起清掉。", { name: row.label }))) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/external/providers/${encodeURIComponent(row.id)}`, { method: "DELETE" });
      const body = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(body.error ?? `${r.status}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }


  return (
    <div className="flex flex-col gap-6">
      <Tabs
        value={view}
        onValueChange={(v) => { if (v === "store" || v === "installed") setView(v); }}
      >
        <TabsList>
          <TabsTrigger value="store">
            <Store />
            {t("插件商店")}
          </TabsTrigger>
          <TabsTrigger value="installed">
            <Plug />
            {t("已安装 ({n})", { n: rows?.length ?? 0 })}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {view === "store" ? (
        <ExternalStore onInstalled={() => void load()} />
      ) : (
      <>
      <Card>
        <CardHeader>
          <CardTitle>{t("外部检索源")}</CardTitle>
          <CardDescription>
            {t("只服务搜索框右侧的「外部检索」抽屉：结果不入库、不进时间线、不推送。")}
          </CardDescription>
          <CardAction className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant={adding ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setAdding((v) => !v);
                setSharing(false);
                setEditing(null);
                setError(null);
              }}
            >
              <Plus />
              {t("新增源")}
            </Button>
            <Button
              type="button"
              variant={sharing ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setSharing((v) => !v);
                setAdding(false);
                setEditing(null);
                setShareResult(null);
              }}
            >
              <Download />
              {t("导入")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void copyAll()}
            >
              <Copy />
              {copied === "__all__" ? t("已复制") : t("导出全部")}
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {sharing ? (
            <FieldGroup className="gap-4 rounded-lg border bg-muted/50 p-4">
              <Field>
                <FieldLabel htmlFor="ext-share-text">{t("粘贴源定义 JSON（单源，或 {sources:[...]} 索引）")}</FieldLabel>
                <Textarea
                  id="ext-share-text"
                  value={shareText}
                  onChange={(e) => setShareText(e.target.value)}
                  spellCheck={false}
                  rows={5}
                  placeholder={'{\n  "id": "my-pan-search",\n  "label": "我的网盘搜索",\n  "url": "https://example.com/api?q={{query}}",\n  "listPath": "data.list",\n  "fieldMap": { "title": "name", "url": "link" }\n}'} /* i18n-ignore 数据：配置 JSON */
                  className={JSON_AREA}
                />
              </Field>
              <div className="flex flex-wrap items-end gap-2">
                <Field className="min-w-0 flex-1">
                  <FieldLabel htmlFor="ext-share-url">{t("或者填一个索引地址（https://…/sources.json），二选一")}</FieldLabel>
                  <Input
                    id="ext-share-url"
                    value={shareUrl}
                    onChange={(e) => setShareUrl(e.target.value)}
                    placeholder="https://raw.githubusercontent.com/<你>/<仓库>/main/sources.json" /* i18n-ignore 数据：示例地址模板 */
                    className="font-mono"
                  />
                </Field>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void doImport()}
                >
                  <Download />
                  {t("导入")}
                </Button>
              </div>
              {shareResult ? <p role="status" className="text-sm">{shareResult}</p> : null}
              <FieldDescription>
                {t("内置插件（searchgal / pansou / searxng）不能通过导入覆盖，它们的实现在代码里。导出的 JSON 会自动清空 token 与鉴权 header。")}
              </FieldDescription>
            </FieldGroup>
          ) : null}

          {adding ? (
            <FieldGroup className="gap-4 rounded-lg border bg-muted/50 p-4">
              <div className="flex flex-wrap items-end gap-4">
                <Field className="w-56">
                  <FieldLabel htmlFor="ext-new-id">{t("id（唯一，小写字母/数字/-/_）")}</FieldLabel>
                  <Input
                    id="ext-new-id"
                    value={newId}
                    onChange={(e) => setNewId(e.target.value)}
                    placeholder="my-pan-search"
                  />
                </Field>
                <Field className="w-56">
                  <FieldLabel htmlFor="ext-new-label">{t("显示名称")}</FieldLabel>
                  <Input
                    id="ext-new-label"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder={t("我的网盘搜索")}
                  />
                </Field>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void create()}
                >
                  <Save />
                  {t("创建并继续编辑配置")}
                </Button>
              </div>
              <FieldDescription>
                {t("创建后会在列表里出现，点「编辑」填接口地址与字段映射。配置里的 header 会原样发给该域名，注意不要泄露无关 token。")}
              </FieldDescription>
            </FieldGroup>
          ) : null}

          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {rows === null ? (
            <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"><Spinner />{t("加载中…")}</p>
          ) : rows.length === 0 ? (
            <p className="rounded-lg border border-dashed py-6 text-center text-sm text-muted-foreground">{t("还没有外部检索源")}</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {rows.map((row) => (
                <li key={row.id} className="flex flex-col gap-3 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <Checkbox
                      checked={row.enabled}
                      disabled={busy}
                      onCheckedChange={() => void toggle(row)}
                      aria-label={t("启用 {name}", { name: row.label })}
                    />
                    <span className={"text-sm font-medium " + (row.enabled ? "" : "text-muted-foreground")}>
                      {row.label}
                    </span>
                    <code className={CODE + " text-muted-foreground"}>{row.id}</code>
                    {row.builtin ? (
                      <Badge variant="secondary">{t("内置")}</Badge>
                    ) : (
                      <Badge variant="brand">{t("自定义")}</Badge>
                    )}
                    <span className="ml-auto flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => startEdit(row)}
                      >
                        <Pencil />
                        {t("编辑")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void copyOne(row)}
                        title={t("复制该源的分享 JSON（不含凭据）")}
                      >
                        <Copy />
                        {copied === row.id ? t("已复制") : t("复制")}
                      </Button>
                      {row.builtin ? null : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => void remove(row)}
                          className="text-destructive hover:text-destructive"
                        >
                          <Trash2 />
                          {t("删除")}
                        </Button>
                      )}
                    </span>
                  </div>

                  {editing === row.id ? (
                    <FieldGroup className="gap-4 rounded-lg border bg-muted/50 p-4">
                      <Field className="max-w-sm">
                        <FieldLabel htmlFor={"ext-edit-label-" + row.id}>{t("显示名称")}</FieldLabel>
                        <Input
                          id={"ext-edit-label-" + row.id}
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={"ext-edit-json-" + row.id}>{t("配置 JSON")}</FieldLabel>
                        <Textarea
                          id={"ext-edit-json-" + row.id}
                          value={editJson}
                          onChange={(e) => setEditJson(e.target.value)}
                          spellCheck={false}
                          rows={row.builtin ? 5 : 9}
                          className={JSON_AREA}
                        />
                        {row.builtin ? (
                          <FieldDescription>
                            {t("内置插件支持 baseUrl / perSite / timeoutMs / fallbacks。改完立刻生效，缓存 6 小时过期。")}
                          </FieldDescription>
                        ) : null}
                      </Field>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy}
                          onClick={() => void saveEdit(row)}
                        >
                          <Save />
                          {t("保存")}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditing(null);
                            setError(null);
                          }}
                        >
                          <X />
                          {t("取消")}
                        </Button>
                      </div>
                    </FieldGroup>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Alert>
        <AlertDescription className="block">
          <p>
            {t("配置式插件的字段：")}
            <code className={CODE}>url</code> {t("（用 {{query}} 占位，必填）· ")}
            <code className={CODE}>method</code> ·{" "}
            <code className={CODE}>headers</code> ·{" "}
            <code className={CODE}>body</code> ·{" "}
            <code className={CODE}>listPath</code>{" "}
            {t("（结果数组的点路径，留空会自动找第一个对象数组）· ")}
            <code className={CODE}>fieldMap</code>{" "}
            {t("（title/url/summary/imageUrl/publishedAt/extractCode/size/tags 的字段名）")}
          </p>
          <p className="mt-2">
            {t("只吃 JSON 响应；需要 SSE、POST 表单或解析 HTML 的源得写成代码插件（src/server/external/）。")}
          </p>
        </AlertDescription>
      </Alert>
      </>
      )}
    </div>
  );
}
