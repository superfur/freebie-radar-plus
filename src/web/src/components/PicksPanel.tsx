// freebie-radar-plus 新增：每日选稿。勾选候选、改文案、复制公众号排版、发布到云服务器。
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Copy, ExternalLink, RotateCcw, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { t } from "../lib/i18n.ts";
import { PageHeading } from "./PageHeading.tsx";

type PickItem = {
  id: number;
  title: string;
  note: string;
  price: number | null;
  isFree: boolean;
  categoryLabel: string;
  kindLabel: string;
  url: string;
  expiresAt: string | null;
  codes: string[];
};

type PickSection = { key: string; label: string; items: PickItem[] };

type PicksView = {
  date: string;
  saved: boolean;
  doc: { title: string; intro: string; outro: string; sections: PickSection[] };
  candidates: PickSection[];
  rendered: { html: string; markdown: string; text: string };
  updatedAt: string | null;
  publishedAt: string | null;
  publishResult: string | null;
  publish: { configured: boolean; host: string | null; autoHour: string | null };
  message?: string;
  error?: string;
};

type Row = { item: PickItem; checked: boolean; title: string; note: string };
type SectionState = { key: string; label: string; rows: Row[] };

/** 已选的排前面（保持稿件里的顺序），没选的候选跟在后面 */
function toSections(view: PicksView): SectionState[] {
  const keys = [...new Set([...view.doc.sections.map((s) => s.key), ...view.candidates.map((s) => s.key)])];
  return keys.map((key) => {
    const picked = view.doc.sections.find((s) => s.key === key);
    const pool = view.candidates.find((s) => s.key === key);
    const pickedIds = new Set(picked?.items.map((i) => i.id));
    return {
      key,
      label: picked?.label ?? pool?.label ?? key,
      rows: [
        ...(picked?.items ?? []).map((item) => ({ item, checked: true, title: item.title, note: item.note })),
        ...(pool?.items ?? []).filter((i) => !pickedIds.has(i.id)).map((item) => ({ item, checked: false, title: item.title, note: item.note })),
      ],
    };
  });
}

function localToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function priceText(item: PickItem): string | null {
  if (item.isFree) return t("免费");
  if (item.price === null) return null;
  return "¥" + (Number.isInteger(item.price) ? String(item.price) : String(Number(item.price.toFixed(2))));
}

function timeText(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("zh-CN", { hour12: false });
}

export function PicksPanel() {
  const [date, setDate] = useState(localToday);
  const [view, setView] = useState<PicksView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  const [outro, setOutro] = useState("");
  const [sections, setSections] = useState<SectionState[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"load" | "save" | "publish" | "reset" | null>("load");

  const apply = useCallback((next: PicksView) => {
    setView(next);
    setTitle(next.doc.title);
    setIntro(next.doc.intro);
    setOutro(next.doc.outro);
    setSections(toSections(next));
    setDirty(false);
  }, []);

  useEffect(() => {
    let alive = true;
    setBusy("load");
    setError(null);
    fetch(`/api/plus/picks/${date}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as PicksView;
        if (!alive) return;
        if (!res.ok) setError(data.error ?? t("加载失败，请稍后重试"));
        else apply(data);
      })
      .catch(() => { if (alive) setError(t("加载失败，请稍后重试")); })
      .finally(() => { if (alive) setBusy(null); });
    return () => { alive = false; };
  }, [apply, date]);

  const pickedCount = useMemo(() => sections.reduce((n, s) => n + s.rows.filter((r) => r.checked).length, 0), [sections]);

  const patchRow = (sectionKey: string, id: number, patch: Partial<Row>) => {
    setSections((prev) => prev.map((s) => (s.key !== sectionKey ? s : { ...s, rows: s.rows.map((r) => (r.item.id === id ? { ...r, ...patch } : r)) })));
    setDirty(true);
  };

  const moveRow = (sectionKey: string, index: number, delta: -1 | 1) => {
    setSections((prev) => prev.map((s) => {
      if (s.key !== sectionKey) return s;
      const target = index + delta;
      if (target < 0 || target >= s.rows.length) return s;
      const rows = [...s.rows];
      [rows[index], rows[target]] = [rows[target]!, rows[index]!];
      return { ...s, rows };
    }));
    setDirty(true);
  };

  const body = () => ({
    title,
    intro,
    outro,
    sections: sections.map((s) => ({ key: s.key, label: s.label, items: s.rows.filter((r) => r.checked).map((r) => ({ id: r.item.id, title: r.title, note: r.note })) })),
  });

  const save = async (): Promise<boolean> => {
    setBusy("save");
    try {
      const res = await fetch(`/api/plus/picks/${date}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body()) });
      const data = (await res.json().catch(() => ({}))) as PicksView;
      if (!res.ok) { toast(data.error ?? t("保存失败")); return false; }
      apply(data);
      toast(t("已保存"));
      return true;
    } catch {
      toast(t("保存失败"));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const reset = async () => {
    if (!window.confirm(t("丢掉这一天的手动修改，回到自动挑选的候选？"))) return;
    setBusy("reset");
    try {
      const res = await fetch(`/api/plus/picks/${date}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as PicksView;
      if (res.ok) apply(data); else toast(data.error ?? t("操作失败"));
    } catch {
      toast(t("操作失败"));
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    if (dirty && !(await save())) return;
    setBusy("publish");
    try {
      const res = await fetch(`/api/plus/picks/${date}/publish`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as PicksView;
      if (data.doc) apply(data);
      toast(data.message ?? data.error ?? (res.ok ? t("已发布") : t("发布失败")));
    } catch {
      toast(t("发布失败"));
    } finally {
      setBusy(null);
    }
  };

  const copy = async (kind: "html" | "markdown" | "text") => {
    if (!view) return;
    try {
      if (kind === "html") {
        // 同时放富文本和纯文本：粘到公众号编辑器是带排版的，粘到记事本是纯文字
        await navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([view.rendered.html], { type: "text/html" }),
          "text/plain": new Blob([view.rendered.text], { type: "text/plain" }),
        })]);
      } else {
        await navigator.clipboard.writeText(view.rendered[kind]);
      }
      toast(t("已复制"));
    } catch {
      toast(t("复制失败，请手动选中预览内容复制"));
    }
  };

  const heading = (
    <PageHeading
      title={t("每日选稿")}
      description={t("每天自动挑出候选，你勾选并改好文案后，复制到公众号，或发布到云服务器供其他地方调用。")}
      actions={<>
        <Input type="date" value={date} max={localToday()} onChange={(e) => { if (e.target.value) setDate(e.target.value); }} aria-label={t("选稿日期")} className="w-auto" />
        <Button type="button" variant="outline" onClick={() => void save()} disabled={busy !== null || !view}>
          {busy === "save" ? <Spinner /> : <Save />} {t("保存")}
        </Button>
        <Button type="button" onClick={() => void publish()} disabled={busy !== null || !view || !view.publish.configured || pickedCount === 0}>
          {busy === "publish" ? <Spinner /> : <Send />} {t("发布到云服务器")}
        </Button>
      </>}
    />
  );

  if (error) return <div className="flex flex-col gap-6">{heading}<Alert variant="destructive"><AlertTitle>{t("加载失败")}</AlertTitle><AlertDescription>{error}</AlertDescription></Alert></div>;
  if (!view) return <div className="flex flex-col gap-6">{heading}<Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>;

  return (
    <div className="flex flex-col gap-6">
      {heading}

      <Card>
        <CardHeader>
          <CardTitle>{t("发布状态")}</CardTitle>
          <CardDescription>
            {view.publish.configured
              ? t("发布目标：{host}", { host: view.publish.host ?? "" }) + (view.publish.autoHour ? " · " + t("每天 {hour} 点后自动发布当天的稿件", { hour: view.publish.autoHour }) : "")
              : t("还没配置云服务器地址。在 .env 里设置 PLUS_PUBLISH_URL 和 PLUS_PUBLISH_TOKEN 后重启；不配置也能照常选稿和复制。")}
          </CardDescription>
          <CardAction className="flex flex-wrap items-center gap-2">
            {dirty && <Badge variant="code">{t("有未保存的修改")}</Badge>}
            <Badge variant={view.saved ? "secondary" : "outline"}>{view.saved ? t("手动稿") : t("自动候选")}</Badge>
            <Badge variant={view.publishedAt ? "deal" : "outline"}>{view.publishedAt ? t("已发布") : t("未发布")}</Badge>
          </CardAction>
        </CardHeader>
        {(view.publishedAt || view.publishResult) && (
          <CardContent className="text-sm text-muted-foreground">
            {view.publishedAt && <p>{t("上次发布：{time}", { time: timeText(view.publishedAt) })}</p>}
            {view.publishResult && <p>{view.publishResult}</p>}
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("稿件信息")}</CardTitle>
          <CardDescription>{t("标题、开头和结尾会出现在三种排版里。")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="picks-title">{t("标题")}</FieldLabel>
              <Input id="picks-title" value={title} maxLength={60} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} />
            </Field>
            <Field>
              <FieldLabel htmlFor="picks-intro">{t("开头")}</FieldLabel>
              <Textarea id="picks-intro" rows={2} value={intro} maxLength={400} onChange={(e) => { setIntro(e.target.value); setDirty(true); }} />
            </Field>
            <Field>
              <FieldLabel htmlFor="picks-outro">{t("结尾")}</FieldLabel>
              <Textarea id="picks-outro" rows={2} value={outro} maxLength={400} onChange={(e) => { setOutro(e.target.value); setDirty(true); }} />
              <FieldDescription>{t("公众号正文里的外链点不了，排版里链接以文字给出，读者可以复制。")}</FieldDescription>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      {sections.map((section) => {
        const picked = section.rows.filter((r) => r.checked).length;
        return (
          <Card key={section.key}>
            <CardHeader>
              <CardTitle>{section.label}</CardTitle>
              <CardDescription>{t("已选 {n} 条，候选 {m} 条", { n: picked, m: section.rows.length })}</CardDescription>
            </CardHeader>
            <CardContent>
              {section.rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("这个版块今天没有候选。")}</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {section.rows.map((row, index) => {
                    const price = priceText(row.item);
                    return (
                      <li key={row.item.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:gap-3">
                        <Checkbox
                          checked={row.checked}
                          onCheckedChange={(v) => patchRow(section.key, row.item.id, { checked: v === true })}
                          aria-label={t("选入稿件")}
                          className="mt-2"
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <Input value={row.title} maxLength={120} disabled={!row.checked} onChange={(e) => patchRow(section.key, row.item.id, { title: e.target.value })} aria-label={t("标题")} />
                          <Input value={row.note} maxLength={200} disabled={!row.checked} placeholder={t("一句话点评（可留空）")} onChange={(e) => patchRow(section.key, row.item.id, { note: e.target.value })} aria-label={t("点评")} />
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            {price && <Badge variant="deal">{price}</Badge>}
                            <Badge variant="secondary">{row.item.categoryLabel}</Badge>
                            <Badge variant="outline">{row.item.kindLabel}</Badge>
                            {row.item.codes.length > 0 && <Badge variant="code">{t("含兑换码")}</Badge>}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button type="button" variant="ghost" size="icon-sm" disabled={index === 0} onClick={() => moveRow(section.key, index, -1)} aria-label={t("上移")} title={t("上移")}><ArrowUp /></Button>
                          <Button type="button" variant="ghost" size="icon-sm" disabled={index === section.rows.length - 1} onClick={() => moveRow(section.key, index, 1)} aria-label={t("下移")} title={t("下移")}><ArrowDown /></Button>
                          <Button asChild variant="ghost" size="icon-sm">
                            <a href={row.item.url} target="_blank" rel="noreferrer noopener" aria-label={t("打开原页面")} title={t("打开原页面")}><ExternalLink /></a>
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        );
      })}

      <Card>
        <CardHeader>
          <CardTitle>{t("预览与复制")}</CardTitle>
          <CardDescription>{dirty ? t("预览是上次保存的内容，保存后更新。") : t("共 {n} 条。复制后粘贴到公众号编辑器或群里。", { n: pickedCount })}</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="html">
            <TabsList>
              <TabsTrigger value="html">{t("公众号排版")}</TabsTrigger>
              <TabsTrigger value="markdown">Markdown</TabsTrigger>
              <TabsTrigger value="text">{t("纯文本")}</TabsTrigger>
            </TabsList>
            <TabsContent value="html" className="flex flex-col gap-3">
              {/* 排版由服务端生成并转义；放进不允许脚本的 iframe 里预览，和页面样式互不影响 */}
              <iframe title={t("公众号排版预览")} sandbox="" srcDoc={`<!doctype html><meta charset="utf-8"><body style="margin:16px;font-family:system-ui,sans-serif;background:#fff">${view.rendered.html}</body>`} className="h-96 w-full rounded-lg border bg-white" />
              <div><Button type="button" variant="outline" onClick={() => void copy("html")}><Copy /> {t("复制公众号排版")}</Button></div>
            </TabsContent>
            <TabsContent value="markdown" className="flex flex-col gap-3">
              <Textarea readOnly rows={14} value={view.rendered.markdown} className="font-mono" />
              <div><Button type="button" variant="outline" onClick={() => void copy("markdown")}><Copy /> {t("复制 Markdown")}</Button></div>
            </TabsContent>
            <TabsContent value="text" className="flex flex-col gap-3">
              <Textarea readOnly rows={14} value={view.rendered.text} className="font-mono" />
              <div><Button type="button" variant="outline" onClick={() => void copy("text")}><Copy /> {t("复制纯文本")}</Button></div>
            </TabsContent>
          </Tabs>
        </CardContent>
        <CardFooter className="border-t">
          <Button type="button" variant="ghost" onClick={() => void reset()} disabled={busy !== null || !view.saved || Boolean(view.publishedAt)}>
            {busy === "reset" ? <Spinner /> : <RotateCcw />} {t("恢复为自动候选")}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
