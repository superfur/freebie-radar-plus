import { useEffect, useMemo, useRef, useState } from "react";
import { Globe, RotateCw, Search, SearchX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { Toggle } from "@/components/ui/toggle";
import { ExternalProviderBlock } from "./ExternalHitList.tsx";
import { t } from "../lib/i18n.ts";
import { searchUrl } from "../lib/navigation.ts";
import { useExternalSearch } from "../lib/useExternalSearch.ts";

type ProviderRow = { id: string; label: string; builtin: boolean; enabled: boolean };

const RECENT_KEY = "radar-external-recent";
const RECENT_MAX = 8;

function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function pushRecent(word: string): string[] {
  const next = [word, ...readRecent().filter((v) => v !== word)].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* 隐私模式忽略 */
  }
  return next;
}

/**
 * 独立的「外部资源检索」页。跟搜索框旁的抽屉是同一套来源与渲染，区别在于：
 * 这里没有"当前列表"的上下文，是一个可以空手进来找东西的入口，
 * 状态挂在 URL 上（#search?q=&sources=），刷新和分享都能还原。
 */
export function SearchPage({
  initialQuery,
  initialSources,
}: {
  initialQuery: string;
  initialSources: string[];
}) {
  const [input, setInput] = useState(initialQuery);
  const [submitted, setSubmitted] = useState(initialQuery.trim());
  const [sources, setSources] = useState<string[]>(initialSources);
  const [skipCache, setSkipCache] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [providers, setProviders] = useState<ProviderRow[] | null>(null);
  const [recent, setRecent] = useState<string[]>(() => readRecent());
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    fetch("/api/external/providers")
      .then((r) => (r.ok ? r.json() : { providers: [] }))
      .then((d: { providers?: ProviderRow[] }) => setProviders(d.providers ?? []))
      .catch(() => setProviders([]));
  }, []);

  useEffect(() => {
    if (submitted) setRecent(pushRecent(submitted));
  }, [submitted]);

  const enabled = useMemo(() => (providers ?? []).filter((p) => p.enabled), [providers]);
  const { statuses, done, error, running } = useExternalSearch(submitted, { providers: sources, skipCache, nonce });

  function submit(next: string, nextSources: string[] = sources, refresh = false) {
    const word = next.trim();
    setSubmitted(word);
    setInput(word);
    setSkipCache(refresh);
    setNonce((n) => n + 1);
    history.replaceState(null, "", searchUrl(location.pathname, location.search, word, nextSources));
  }

  function toggleSource(id: string) {
    const next = sources.includes(id) ? sources.filter((s) => s !== id) : [...sources, id];
    setSkipCache(false);
    setSources(next);
    if (submitted) history.replaceState(null, "", searchUrl(location.pathname, location.search, submitted, next));
  }

  const total = statuses.reduce((n, s) => n + s.hits.length, 0);
  const finished = done !== null || error !== null;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Globe className="size-6 text-primary" />
          {t("外部资源检索")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("跨第三方站点直接找资源。结果未经验证，不进时间线、不进推送，也不参与打分。")}
        </p>
      </header>

      <div className="flex flex-col gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(input);
          }}
          className="flex items-center gap-2"
        >
          <InputGroup className="flex-1">
            <InputGroupInput
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t("搜 galgame、网盘资源、网页线索…")}
              autoFocus
            />
            <InputGroupAddon><Search /></InputGroupAddon>
            {input ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  onClick={() => {
                    setInput("");
                    inputRef.current?.focus();
                  }}
                  title={t("清空")}
                >
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>
          <Button type="submit">
            {t("搜索")}
          </Button>
        </form>

        {enabled.length > 1 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">{t("来源")}</span>
            <Toggle
              variant="outline"
              size="sm"
              pressed={sources.length === 0}
              onPressedChange={() => {
                setSkipCache(false);
                setSources([]);
                if (submitted) history.replaceState(null, "", searchUrl(location.pathname, location.search, submitted, []));
              }}
            >
              {t("全部")}
            </Toggle>
            {enabled.map((p) => {
              const on = sources.includes(p.id);
              return (
                <Toggle
                  key={p.id}
                  variant="outline"
                  size="sm"
                  pressed={on}
                  onPressedChange={() => toggleSource(p.id)}
                >
                  {p.label}
                </Toggle>
              );
            })}
          </div>
        ) : null}
      </div>

      {running ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
          <Spinner />
          {t("已完成 {n}/{m} 个源", { n: statuses.length, m: Math.max(done?.providers ?? statuses.length, statuses.length) })}
          {total > 0 ? ` · ${t("{n} 条结果", { n: total })}` : ""}
        </div>
      ) : null}

      {finished && statuses.length ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b pb-3 text-sm text-muted-foreground tabular-nums">
          <span>{t("已完成 {n}/{m} 个源", { n: statuses.length, m: done?.providers ?? statuses.length })}</span>
          <span>·</span>
          <span>{t("{n} 条结果", { n: total })}</span>
          {done && done.existing > 0 ? <span className="text-deal">· {t("{n} 条库内已有", { n: done.existing })}</span> : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => submit(submitted, sources, true)}
            className="ml-auto"
          >
            <RotateCw />
            {t("重新查询")}
          </Button>
        </div>
      ) : null}

      {statuses.length ? (
        <div className="flex flex-col gap-4">
          {statuses.map((status) => (
            <ExternalProviderBlock key={status.provider} status={status} collapsedSize={8} />
          ))}
        </div>
      ) : null}

      {!submitted ? (
        <div className="flex flex-col gap-4">
          {recent.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">{t("最近搜索")}</span>
              {recent.map((word) => (
                <Button
                  key={word}
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => submit(word)}
                >
                  {word}
                </Button>
              ))}
            </div>
          ) : null}
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Search /></EmptyMedia>
              <EmptyDescription>
                {enabled.length ? t("输入关键词，并发查询上面这些来源。") : t("还没有启用任何外部源 —— 到「管理区 → 数据源运维 → 外部检索源」里启用一个。")}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      ) : null}

      {finished && total === 0 && statuses.length > 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><SearchX /></EmptyMedia>
            <EmptyDescription>{t("这些源都没有找到这个关键词")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}

      {finished && statuses.length === 0 ? (
        <p role="alert" className="py-4 text-center text-sm text-destructive">{error || t("外部检索没有可用来源")}</p>
      ) : null}

      {done && done.existing > 0 ? (
        <p className="text-center text-sm text-deal">{t("{n} 条结果已在库内，标绿置顶", { n: done.existing })}</p>
      ) : null}
    </div>
  );
}
