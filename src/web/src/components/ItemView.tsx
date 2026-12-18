import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowUpRight,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Copy,
  Eye,
  EyeOff,
  ShieldAlert,
  Sparkles,
  Star,
  ThumbsUp,
  X,
} from "lucide-react";
import { cn } from "cn";
import { KIND_LABEL, OBTAIN_HINT, OBTAIN_LABEL, categoryLabelForKind, expiresLabel, extractBlockCandidates, timeAgo } from "../lib/sources.ts";
import type { Item } from "../types.ts";
import { ItemClassificationEditor, type ClassificationPatch } from "./ItemClassificationEditor.tsx";
import { t } from "../lib/i18n.ts";
import { CategoryGlyph } from "./CategoryGlyph.tsx";
import { useNow } from "../lib/clock.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/** 抽屉里在这些控件内打字时，Esc / ↑↓ 不劫持 */
const TEXT_ENTRY_SELECTOR = "input, textarea, select, [contenteditable='true']";

/** 相对时间：订阅共享时钟，只有这一小块每 30 秒重渲染。 */
export function RelativeTime({ iso, className = "" }: { iso: string | null | undefined; className?: string }) {
  useNow();
  return <span className={className}>{timeAgo(iso)}</span>;
}

export function CodeChip({ code, onCopy }: { code: string; onCopy: (code: string) => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Badge asChild variant={copied ? "deal" : "code"} className="max-w-48 cursor-pointer font-mono">
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onCopy(code);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1400);
        }}
        title={t("点击复制兑换码")}
      >
        {copied ? <Check /> : <Copy />}
        <span className="truncate">{code}</span>
      </button>
    </Badge>
  );
}

type BadgeVariant = "secondary" | "outline" | "deal" | "code" | "brand";

function PriceBadge({ item }: { item: Item }) {
  if (item.is_free === 1 || item.price === 0) {
    return <Badge variant="deal">{t("免费")}</Badge>;
  }
  if (typeof item.price === "number" && item.price > 0) {
    const label = item.price < 1 ? t("<1 元") : t("{n} 元内", { n: Math.round(item.price) });
    return <Badge variant="brand">{label}</Badge>;
  }
  return null;
}

/** 获取方式徽章：非 free 的一律标出来，避免抽奖/试用/推广混进「完全白嫖」。 */
const OBTAIN_VARIANT: Record<string, BadgeVariant> = {
  conditional: "code",
  lottery: "outline",
  trial: "outline",
  promo: "secondary",
  paid: "secondary",
};

const KIND_VARIANT: Record<string, BadgeVariant> = {
  deal: "code",
  opensource: "deal",
  news: "outline",
  info: "secondary",
};

function KindBadge({ kind, category }: { kind: string | null | undefined; category?: string | null }) {
  if (!kind || kind === "freebie" || kind === "noise") return null;
  // 网盘/网课资源本身是「资源分享」，分类标签已经说清内容性质；
  // kind 五类里没有资源形态，AI 只能落 info，再挂「行业资讯」就和「网盘资源」自相矛盾了
  if ((category === "pan" || category === "course") && (kind === "info" || kind === "news")) return null;
  const label = KIND_LABEL[kind];
  if (!label) return null;
  return <Badge variant={KIND_VARIANT[kind] ?? "secondary"}>{t(label)}</Badge>;
}

function ObtainBadge({ obtain }: { obtain: string | null | undefined }) {
  const mode = obtain ?? "free";
  if (mode === "free") return null;
  return (
    <Badge variant={OBTAIN_VARIANT[mode] ?? "secondary"} title={t(OBTAIN_HINT[mode] ?? "")}>
      {t(OBTAIN_LABEL[mode] ?? mode)}
    </Badge>
  );
}

function RelatedToggle({ item, expanded, onToggleRelated }: { item: Item; expanded?: boolean; onToggleRelated?: (id: number) => void }) {
  if ((item.dupCount ?? 1) <= 1) return null;
  return (
    <Badge asChild variant="outline" className="cursor-pointer">
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onToggleRelated?.(item.id);
        }}
        title={t("同一福利被多个源报道，点击看全部来源")}
      >
        {expanded ? t("收起") : t("{n} 个来源", { n: item.dupCount ?? 1 })}
      </button>
    </Badge>
  );
}

function ReadDot({ read }: { read: boolean }) {
  return (
    <span
      className={cn("size-2 shrink-0 rounded-full", read ? "border border-muted-foreground/40" : "bg-primary")}
      title={read ? t("已读") : t("未读")}
    />
  );
}

function MetaSep({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={cn("text-muted-foreground/60", className)}>·</span>;
}

/** 默认的紧凑列表行：细线分隔，扫货效率最高。 */
export function CompactRow({
  item,
  sourceName,
  selected,
  onPatch,
  onOpen,
  onQuickBlock,
  onToggleRelated,
  expanded,
  onCopyCode,
  showSummary = false,
  canLike = false,
}: {
  item: Item;
  sourceName: (id: string) => string;
  selected?: boolean;
  onPatch: (id: number, body: Record<string, unknown>) => void;
  onOpen: (item: Item) => void;
  onQuickBlock: (item: Item) => void;
  onCopyCode: (code: string) => void;
  /** 合并组：展开/收起同福利的其他来源 */
  onToggleRelated?: (id: number) => void;
  expanded?: boolean;
  showSummary?: boolean;
  /** 公开站登录用户、以及自建站（单用户，写 items 全局列）显示点赞；公开站访客不显示 */
  canLike?: boolean;
}) {
  const exp = expiresLabel(item.expires_at);
  const codes = Array.isArray(item.codes) ? item.codes : [];
  const matched = Array.isArray(item.matched) ? item.matched : [];
  const aiRejected = item.ai?.keep === false;
  const showPrice = item.kind !== "news" && item.kind !== "info";
  const topPick = !item.read && !aiRejected && ((item.ai?.quality ?? item.ai_quality ?? 0) >= 5 || item.score >= 88);
  const name = sourceName(item.source_id);
  const rawCategoryLabel = categoryLabelForKind(item.category, item.kind);
  const categoryLabel = t(rawCategoryLabel);
  // 「其它 / 其它资讯」是兜底分类，挂在每一行上只会制造噪音
  const showCategory = categoryLabel !== t("其它") && categoryLabel !== t("其它资讯");

  return (
    <div
      onClick={() => onOpen(item)}
      data-read={item.read}
      className={cn(
        "resource-row group grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 border-b px-4 py-3 transition-colors last:border-b-0 sm:flex sm:items-center sm:gap-4 sm:px-6",
        selected ? "bg-muted" : "hover:bg-muted/50",
        topPick && "shadow-[inset_2px_0_0_0_var(--color-deal)]",
      )}
    >
      {/* 未读圆点 + 纯数字评分 */}
      <div className="flex shrink-0 items-center gap-2 pt-0.5 sm:pt-0">
        {/* 固定符号槽：行高由标题/元信息决定，24px 的符号不会把它撑高 */}
        <CategoryGlyph category={item.category} kind={item.kind} />
        <ReadDot read={Boolean(item.read)} />
        <span
          className={cn(
            "w-6 text-right text-xs font-semibold tabular-nums",
            item.score >= 70 ? "text-deal" : item.score >= 45 ? "text-foreground" : "text-muted-foreground",
          )}
          title={t("综合评分")}
        >
          {Math.round(item.score)}
        </span>
      </div>

      {/* 主信息 */}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={(event) => { event.stopPropagation(); onOpen(item); }}
            className={cn(
              "row-title min-w-0 rounded-sm text-left text-sm leading-snug font-medium [overflow-wrap:anywhere] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              aiRejected ? "text-muted-foreground line-through" : item.read ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {item.title}
          </button>
          <KindBadge kind={item.kind} category={item.category} />
          {showPrice && <PriceBadge item={item} />}
          {showPrice && <ObtainBadge obtain={item.obtain} />}
          {matched.length > 0 && (
            <Badge variant="code" className="max-w-full whitespace-normal">
              {t("命中：")}{matched.join("/")}
            </Badge>
          )}
          <RelatedToggle item={item} expanded={expanded} onToggleRelated={onToggleRelated} />
          {item.blockedBy && (
            <Badge variant="alert" className="max-w-full whitespace-normal">
              {t("屏蔽：")}{item.blockedBy}
            </Badge>
          )}
        </div>

        <div className="row-meta mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
          <span className="max-w-[45%] truncate font-medium">{name}</span>
          {showCategory && (
            <>
              <MetaSep />
              <span className="max-w-[40%] truncate">{categoryLabel}</span>
            </>
          )}
          {exp && (
            <>
              <MetaSep />
              <span className={cn("shrink-0", exp.urgent && "font-medium text-code")}>{exp.text}</span>
            </>
          )}
          <MetaSep className="sm:hidden" />
          <span className="shrink-0 tabular-nums sm:hidden">
            <RelativeTime iso={item.published_at ?? item.first_seen_at} />
          </span>
        </div>
        {showSummary && item.ai?.reason && (
          <p title={item.ai.reason} className="row-summary mt-1 line-clamp-1 text-sm text-muted-foreground">{item.ai.reason}</p>
        )}
      </div>

      {/* 右端：兑换码 & 快捷操作 & 相对时间 */}
      <div
        className="col-span-2 flex min-w-0 items-center gap-2 sm:col-span-1 sm:shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {codes.length > 0 && (
          <div className="flex min-w-0 items-center gap-1.5">
            {codes.slice(0, 2).map((code) => (
              <CodeChip key={code} code={code} onCopy={onCopyCode} />
            ))}
          </div>
        )}
        <div className="row-actions ml-auto flex shrink-0 items-center gap-1">
          <span className="flex items-center gap-1 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:focus-within:opacity-100">
            {canLike && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-pressed={item.liked}
                onClick={() => onPatch(item.id, { liked: !item.liked })}
                title={item.liked ? t("取消赞") : t("点赞")}
              >
                <ThumbsUp fill={item.liked ? "currentColor" : "none"} />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => onQuickBlock(item)}
              title={t("加入屏蔽词 / 屏蔽")}
            >
              <Ban />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => onPatch(item.id, { status: item.status === "ignored" ? "active" : "ignored" })}
              title={item.status === "ignored" ? t("恢复到列表") : t("不想看，从列表移除（可在「已关闭」找回）")}
            >
              {item.status === "ignored" ? <Eye /> : <EyeOff />}
            </Button>
          </span>
          <Button asChild variant="ghost" size="icon-sm">
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer noopener"
              onClick={() => {
                if (!item.read || (canLike && !item.opened)) {
                  onPatch(item.id, { ...(canLike ? { opened: true } : {}), ...(item.read ? {} : { read: true }) });
                }
              }}
              title={t("新标签打开原帖")}
            >
              <ArrowUpRight />
            </a>
          </Button>
        </div>
        <span className="hidden w-16 shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:inline-block">
          <RelativeTime iso={item.published_at ?? item.first_seen_at} />
        </span>
      </div>
    </div>
  );
}

function CoverImage({
  src,
  className = "",
  children,
}: {
  src: string | null | undefined;
  className?: string;
  children?: React.ReactNode;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [src]);

  if (!src || broken) return null;
  return (
    <div className={cn("relative overflow-hidden bg-muted", className)}>
      <img
        src={src}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="h-full w-full object-cover"
      />
      {children}
    </div>
  );
}

/** 网格卡片视图（支持 2列 / 3列与封面图，无图条目保持紧凑纯文字卡片） */
export function ItemCard({
  item,
  sourceName,
  onPatch,
  onOpen,
  onQuickBlock,
  onCopyCode,
  onToggleRelated,
  expanded,
  relatedItems,
  canLike = false,
}: {
  item: Item;
  sourceName: (id: string) => string;
  onPatch: (id: number, body: Record<string, unknown>) => void;
  onOpen: (item: Item) => void;
  onQuickBlock: (item: Item) => void;
  onCopyCode: (code: string) => void;
  onToggleRelated?: (id: number) => void;
  expanded?: boolean;
  relatedItems?: (Item & { sourceName?: string })[];
  /** 公开站登录用户、以及自建站（单用户，写 items 全局列）显示点赞；公开站访客不显示 */
  canLike?: boolean;
}) {
  const exp = expiresLabel(item.expires_at);
  const codes = Array.isArray(item.codes) ? item.codes : [];
  const matched = Array.isArray(item.matched) ? item.matched : [];
  const aiRejected = item.ai?.keep === false;
  const showPrice = item.kind !== "news" && item.kind !== "info";
  const [imgBroken, setImgBroken] = useState(false);
  // 图片「还没到第一帧」与「图挂了」要分开：前者只是在符号上盖了一层，后者干脆不再渲染 <img>。
  // 与 App 侧 item_thumb.dart 的 frameBuilder / errorBuilder 同一口径。
  const [imgReady, setImgReady] = useState(false);
  useEffect(() => {
    setImgBroken(false);
    setImgReady(false);
  }, [item.image_url]);
  const hasImage = Boolean(item.image_url && !imgBroken);
  const scoreVariant: BadgeVariant = item.score >= 70 ? "deal" : "secondary";
  const hasBadges =
    Boolean(item.kind && item.kind !== "freebie" && item.kind !== "noise") ||
    showPrice ||
    matched.length > 0 ||
    codes.length > 0 ||
    (item.dupCount ?? 1) > 1;

  return (
    <Card
      onClick={() => onOpen(item)}
      className={cn(
        "group h-full cursor-pointer overflow-hidden transition-shadow hover:shadow-md",
        "pt-0",
        item.read && "opacity-70 hover:opacity-100",
      )}
    >
      {/* 媒体位固定存在：图片没到第一帧 / 无图 / 图挂了，底下铺的都是同一块类别符号，卡片高度不跟着「有没有封面」跳。
          符号垫在 <img> 下面：慢图先看到符号，图到了再盖上去。 */}
      <div className="relative h-40 w-full shrink-0 overflow-hidden border-b bg-muted">
        <CategoryGlyph category={item.category} kind={item.kind} className="absolute inset-0 h-full w-full rounded-none" iconSize={34} />
        {hasImage && (
          <img
            src={item.image_url!}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onLoad={() => setImgReady(true)}
            onError={() => setImgBroken(true)}
            className={
              "relative h-full w-full object-cover transition-[transform,opacity] duration-300 group-hover:scale-[1.03] " +
              (imgReady ? "opacity-100" : "opacity-0")
            }
          />
        )}
        {hasImage && (
          <Badge variant={scoreVariant} className="absolute top-3 right-3 tabular-nums" title={t("综合评分")}>
            {Math.round(item.score)}
          </Badge>
        )}
      </div>

      <CardHeader>
        <CardTitle className={cn("line-clamp-2 leading-snug", aiRejected && "text-muted-foreground line-through")}>
          {item.title}
        </CardTitle>
        <CardDescription className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs">
          <ReadDot read={Boolean(item.read)} />
          <span className="truncate font-medium">{sourceName(item.source_id)}</span>
          {item.category && (
            <>
              <MetaSep />
              <span>{t(categoryLabelForKind(item.category, item.kind))}</span>
            </>
          )}
        </CardDescription>
        {!hasImage && (
          <CardAction>
            <Badge variant={scoreVariant} className="tabular-nums" title={t("综合评分")}>
              {Math.round(item.score)}
            </Badge>
          </CardAction>
        )}
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-3">
        {item.summary && <p className="line-clamp-2 text-sm text-muted-foreground">{item.summary}</p>}

        {hasBadges && (
          <div className="flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
            <KindBadge kind={item.kind} category={item.category} />
            {showPrice && <PriceBadge item={item} />}
            {showPrice && <ObtainBadge obtain={item.obtain} />}
            {matched.length > 0 && (
              <Badge variant="code" className="max-w-full whitespace-normal">
                {t("命中：")}{matched.join("/")}
              </Badge>
            )}
            {codes.slice(0, 2).map((code) => (
              <CodeChip key={code} code={code} onCopy={onCopyCode} />
            ))}
            <RelatedToggle item={item} expanded={expanded} onToggleRelated={onToggleRelated} />
          </div>
        )}

        {item.ai?.reason && (
          <p className={cn("line-clamp-1 text-xs", item.ai.keep === false ? "text-muted-foreground" : "text-deal")}>
            {item.ai.reason}
          </p>
        )}

        {expanded && relatedItems && relatedItems.length > 0 && (
          <div className="pop-enter rounded-md border bg-muted/50 p-3" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 text-xs font-medium text-muted-foreground">
              {t("其他 {n} 条来源报道", { n: relatedItems.length })}
            </div>
            <ul className="flex flex-col gap-1.5">
              {relatedItems.map((r) => (
                <li key={r.id} className="flex items-center gap-2 text-xs">
                  <span className="w-20 shrink-0 truncate text-muted-foreground">{r.sourceName ?? r.source_id}</span>
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate hover:text-primary hover:underline"
                  >
                    {r.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>

      <CardFooter className="justify-between gap-2" onClick={(e) => e.stopPropagation()}>
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span className="tabular-nums"><RelativeTime iso={item.published_at ?? item.first_seen_at} /></span>
          {exp && (
            <span className={cn("inline-flex items-center gap-1 truncate", exp.urgent && "font-medium text-code")}>
              <Clock3 className="size-3" /> {exp.text}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button asChild variant="ghost" size="icon-sm">
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer noopener"
              onClick={() => {
                if (!item.read || (canLike && !item.opened)) {
                  onPatch(item.id, { ...(canLike ? { opened: true } : {}), ...(item.read ? {} : { read: true }) });
                }
              }}
              title={t("打开原文")}
            >
              <ArrowUpRight />
            </a>
          </Button>
          {canLike && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-pressed={item.liked}
              onClick={() => onPatch(item.id, { liked: !item.liked })}
              title={item.liked ? t("取消赞") : t("点赞")}
            >
              <ThumbsUp fill={item.liked ? "currentColor" : "none"} />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-pressed={item.starred}
            onClick={() => onPatch(item.id, { starred: !item.starred })}
            title={item.starred ? t("取消收藏") : t("收藏")}
          >
            <Star fill={item.starred ? "currentColor" : "none"} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onQuickBlock(item)}
            title={t("屏蔽")}
          >
            <Ban />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onPatch(item.id, { status: item.status === "ignored" ? "active" : "ignored" })}
            title={item.status === "ignored" ? t("恢复到列表") : t("不想看，从列表移除（可在「已关闭」找回）")}
          >
            <EyeOff />
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}

function formatStamp(value: string | null | undefined): string {
  return value ? value.replace("T", " ").slice(0, 19) : "—";
}

/** 右侧滑出详情抽屉（按 Esc 关闭，↑/↓ 可在列表上下切换） */
export function ItemDetailDrawer({
  item,
  sourceName,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onPatch,
  onQuickBlock,
  onCopyCode,
  loading = false,
  error = null,
  onRetry,
  onClassificationSave,
  canLike = false,
}: {
  item: Item;
  sourceName: (id: string) => string;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onPatch: (id: number, body: Record<string, unknown>) => void;
  onQuickBlock: (item: Item) => void;
  onCopyCode: (code: string) => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onClassificationSave?: (id: number, patch: ClassificationPatch) => Promise<void>;
  /** 公开站登录用户、以及自建站（单用户，写 items 全局列）显示点赞；公开站访客不显示 */
  canLike?: boolean;
}) {
  const exp = expiresLabel(item.expires_at);
  const codes = Array.isArray(item.codes) ? item.codes : [];
  const showPrice = item.kind !== "news" && item.kind !== "info";
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // 焦点陷阱、滚动锁、关闭后焦点归还交给 Sheet；这里只保留列表上下切换。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest(TEXT_ENTRY_SELECTOR)) return;
      if (e.key === "ArrowUp" && hasPrev) {
        e.preventDefault();
        onPrev();
      }
      if (e.key === "ArrowDown" && hasNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasPrev, hasNext, onPrev, onNext]);

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent
        ref={dialogRef}
        side="right"
        showCloseButton={false}
        tabIndex={-1}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          dialogRef.current?.focus();
        }}
        onEscapeKeyDown={(e) => {
          const target = (e.target as HTMLElement | null) ?? (document.activeElement as HTMLElement | null);
          if (target?.closest(TEXT_ENTRY_SELECTOR)) e.preventDefault();
        }}
        className="w-full gap-0 outline-none sm:max-w-lg"
      >
        <SheetHeader className="gap-3 border-b">
          <div className="flex items-center justify-between">
            <ButtonGroup>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                disabled={!hasPrev}
                onClick={onPrev}
                title={t("上一条 (↑)")}
                aria-label={t("上一条")}
              >
                <ChevronUp />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                disabled={!hasNext}
                onClick={onNext}
                title={t("下一条 (↓)")}
                aria-label={t("下一条")}
              >
                <ChevronDown />
              </Button>
            </ButtonGroup>
            <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} title={t("关闭 (Esc)")}>
              <X />
            </Button>
          </div>
          <div className="flex flex-col gap-1.5">
            <SheetTitle className="text-lg leading-snug">{item.title}</SheetTitle>
            <SheetDescription>
              <span className="sr-only">{t("资源详情")} · </span>
              {sourceName(item.source_id)}
            </SheetDescription>
          </div>
        </SheetHeader>

        {/* 内容区 */}
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-4">
          {loading && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> {t("正在加载完整正文…")}
            </p>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>
                <p>{error}</p>
                <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                  {t("重试")}
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <CoverImage src={item.image_url} className="aspect-video w-full rounded-lg border" />
          <div className="flex flex-wrap items-center gap-1.5">
            <KindBadge kind={item.kind} category={item.category} />
            {item.category && (
              <Badge variant="secondary">{t(categoryLabelForKind(item.category, item.kind))}</Badge>
            )}
            {showPrice && <PriceBadge item={item} />}
            {showPrice && <ObtainBadge obtain={item.obtain} />}
            <Badge variant="outline" className="tabular-nums">
              {t("评分")} {Math.round(item.score)}
            </Badge>
            {exp && (
              <span className={cn("inline-flex items-center gap-1 text-xs", exp.urgent ? "font-medium text-code" : "text-muted-foreground")}>
                <Clock3 className="size-3" /> {exp.text}
              </span>
            )}
          </div>
          {onClassificationSave && item.manualClassification !== undefined && !loading && !error && <ItemClassificationEditor key={item.id} item={item} onSave={onClassificationSave} />}

          {item.ai?.reason && (
            <Alert>
              <Sparkles className={item.ai.keep === false ? "text-muted-foreground" : "text-deal"} />
              <AlertDescription className="block">
                <strong className="font-medium text-foreground">{item.manualClassification ? t("原 AI 说明：") : t("AI 判定：")}</strong>
                {!item.manualClassification && (item.ai.keep === false
                  ? t("低价值/水帖 · ")
                  : item.kind === "news"
                    ? t("重要新闻 · ")
                    : item.kind === "info"
                      ? t("行业资讯 · ")
                      : item.kind === "opensource"
                        ? t("开源项目 · ")
                        : item.kind === "deal"
                          ? t("特价好价 · ")
                          : t("可领取福利 · "))}
                {item.ai.reason}
              </AlertDescription>
            </Alert>
          )}

          {codes.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">{t("提取到的兑换码（点击复制）")}</h3>
              <div className="flex flex-wrap gap-2">
                {codes.map((code) => (
                  <CodeChip key={code} code={code} onCopy={onCopyCode} />
                ))}
              </div>
            </section>
          )}

          {item.summary && (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">{t("摘要")}</h3>
              <p className="text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">{item.summary}</p>
            </section>
          )}

          {item.content && item.content !== item.summary && (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">{t("正文快照（原帖被删也能留档）")}</h3>
              <p className="max-h-64 overflow-auto rounded-md border bg-muted/50 p-3 text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">
                {item.content}
              </p>
            </section>
          )}

          <Separator />

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div className="flex flex-col gap-1">
              <dt className="text-muted-foreground">{t("发布时间")}</dt>
              <dd className="tabular-nums">{formatStamp(item.published_at)}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-muted-foreground">{t("截止时间")}</dt>
              <dd className="tabular-nums">{formatStamp(item.expires_at)}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-muted-foreground">{t("收录时间")}</dt>
              <dd className="tabular-nums">{formatStamp(item.first_seen_at)}</dd>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-muted-foreground">{t("来源 ID")}</dt>
              <dd className="truncate font-mono">{item.source_id}</dd>
            </div>
          </dl>

          {item.tags.length > 0 && (
            <>
              <Separator />
              <div className="flex flex-wrap gap-1.5">
                {item.tags.map((tag) => (
                  <Badge key={tag} variant="outline">
                    #{tag}
                  </Badge>
                ))}
              </div>
            </>
          )}
        </div>

        {/* 底部动作栏 */}
        <SheetFooter className="border-t">
          <Button asChild className="w-full">
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer noopener"
              onClick={() => {
                if (!item.read || (canLike && !item.opened)) {
                  onPatch(item.id, { ...(canLike ? { opened: true } : {}), ...(item.read ? {} : { read: true }) });
                }
              }}
            >
              {item.kind === "news" || item.kind === "info" ? t("查看原文详情") : t("打开原帖领取")} <ArrowUpRight />
            </a>
          </Button>
          <div className="flex flex-wrap gap-2">
            {canLike && (
              <Button
                type="button"
                variant={item.liked ? "secondary" : "outline"}
                aria-pressed={item.liked}
                onClick={() => onPatch(item.id, { liked: !item.liked })}
                className="flex-1"
              >
                <ThumbsUp fill={item.liked ? "currentColor" : "none"} /> {item.liked ? t("已赞") : t("点赞")}
              </Button>
            )}
            <Button
              type="button"
              variant={item.starred ? "secondary" : "outline"}
              aria-pressed={item.starred}
              onClick={() => onPatch(item.id, { starred: !item.starred })}
              className="flex-1"
            >
              <Star fill={item.starred ? "currentColor" : "none"} /> {item.starred ? t("已收藏") : t("收藏")}
            </Button>
            <Button type="button" variant="outline" onClick={() => onPatch(item.id, { read: !item.read })} className="flex-1">
              <Eye /> {item.read ? t("标未读") : t("标已读")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onClose();
                onQuickBlock(item);
              }}
              className="flex-1"
            >
              <ShieldAlert /> {t("屏蔽")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onPatch(item.id, { status: "ignored" });
                onClose();
              }}
              className="flex-1"
              title={t("单纯不想看，不进屏蔽词")}
            >
              <EyeOff /> {t("关闭")}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** 快捷屏蔽弹窗 */
export function QuickBlockModal({
  item,
  sourceName,
  onClose,
  onIgnoreOne,
  onAddRule,
}: {
  item: Item;
  sourceName: (id: string) => string;
  onClose: () => void;
  onIgnoreOne: (id: number) => void;
  onAddRule: (pattern: string, scope: string) => Promise<void>;
}) {
  const candidates = extractBlockCandidates(item.title);
  const [pattern, setPattern] = useState(candidates[0] ?? "");
  const [scope, setScope] = useState("all");
  const [busy, setBusy] = useState(false);
  const patternId = useId();

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-destructive" /> {t("屏蔽处理")}
          </DialogTitle>
          <DialogDescription className="line-clamp-2">{item.title}</DialogDescription>
        </DialogHeader>

        <FieldGroup className="gap-6">
          <Field>
            <FieldTitle>{t("点选标题关键词快速加入屏蔽：")}</FieldTitle>
            <div className="flex flex-wrap gap-2">
              {candidates.map((c) => (
                <Button
                  key={c}
                  type="button"
                  variant={pattern === c ? "secondary" : "outline"}
                  size="sm"
                  aria-pressed={pattern === c}
                  onClick={() => setPattern(c)}
                >
                  {c}
                </Button>
              ))}
            </div>
          </Field>

          <Field>
            <FieldLabel htmlFor={patternId}>
              {t("屏蔽关键词（命中该词的新老条目都会隐藏，且不推 Telegram）")}
            </FieldLabel>
            <Input
              id={patternId}
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder={t("输入要屏蔽的关键词…")}
            />
          </Field>

          <ToggleGroup
            type="single"
            variant="outline"
            spacing={2}
            value={scope}
            onValueChange={(value) => { if (value) setScope(value); }}
            className="w-full flex-col items-stretch sm:flex-row"
          >
            {[
              { key: "all", label: t("全部来源屏蔽") },
              { key: item.source_id, label: t("仅对「{name}」生效", { name: sourceName(item.source_id) }) },
            ].map((o) => (
              <ToggleGroupItem key={o.key} value={o.key} className="min-w-0 flex-1">
                <span className="truncate">{o.label}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </FieldGroup>

        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onIgnoreOne(item.id);
              onClose();
            }}
          >
            {t("仅隐藏这一条")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!pattern.trim() || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onAddRule(pattern.trim(), scope);
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("加入屏蔽规则")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
