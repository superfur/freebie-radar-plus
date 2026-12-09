import { useState } from "react";
import { Check, Copy, Globe2, Lock, X } from "lucide-react";
import type { Bootstrap } from "../lib/session.ts";
import { t } from "../lib/i18n.ts";
import { visibleChannels, type ChannelConfig } from "../lib/sources.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldSeparator } from "@/components/ui/field";

function CopyRow({ label, hint, url }: { label: string; hint: string; url: string }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-medium">{label}</span>
          <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={async () => {
            setCopied(false); setCopyError(false);
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              setCopyError(true);
            }
          }}
        >
          {copied ? <Check className="text-deal" /> : <Copy />}
          {copied ? t("已复制") : t("复制")}
        </Button>
      </div>
      <code className="block overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs whitespace-nowrap">
        {url}
      </code>
      {copyError && <p role="alert" className="text-sm text-destructive">{t("无法自动复制，请选择上方地址手动复制。")}</p>}
    </div>
  );
}

/**
 * RSS 订阅助手：把「当前筛选」直接变成一条订阅地址，
 * 登录用户还能拿到带个人屏蔽规则的专属地址。
 */
export function RssModal({
  boot,
  currentQuery,
  channels,
  onClose,
}: {
  boot: Bootstrap;
  currentQuery: string;
  /** 运行时频道：示例地址取第一个可见频道，不再硬编码 verified */
  channels: ChannelConfig[];
  onClose: () => void;
}) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const qs = currentQuery.replace(/^\?/, "").replace(/&?limit=\d+/, "");
  const publicUrl = origin + "/rss.xml" + (qs ? "?" + qs : "");
  const user = boot.user;
  const featured = visibleChannels(channels)[0];

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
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
          <DialogTitle className="flex items-center gap-2">
            <Globe2 className="size-4 text-primary" />
            {t("RSS 订阅")}
          </DialogTitle>
          <DialogDescription>{t("丢进任意阅读器即可，公开源不需要登录")}</DialogDescription>
        </DialogHeader>

        <div className="flex min-w-0 flex-col gap-3">
          <CopyRow
            label={t("公开订阅（按当前筛选）")}
            hint={t("套用全站屏蔽词与跨源去重，任何人都能订阅")}
            url={publicUrl}
          />
          {featured && (
            <CopyRow
              label={t("公开订阅（{channel}）", { channel: t(featured.label) })}
              hint={t("固定按该频道输出，不受当前筛选影响")}
              url={origin + "/rss.xml?preset=" + featured.key + "&limit=50"}
            />
          )}

          {user ? (
            <>
              <FieldSeparator className="my-1">{t("我的专属订阅")}</FieldSeparator>
              <CopyRow
                label={t("个人订阅（常规）")}
                hint={t("自动排除你点过「不想看」的条目，并套用你的个人屏蔽词")}
                url={origin + "/rss/u/" + user.rssToken + ".xml"}
              />
              <CopyRow
                label={t("个人订阅（按推送规则）")}
                hint={t("完全按你在「我的推送」里设的分数、分类、获取方式过滤")}
                url={origin + "/rss/u/" + user.rssToken + ".xml?mode=push"}
              />
              <CopyRow
                label={t("个人订阅（只看关注词）")}
                hint={t("只输出命中你关注关键词的条目")}
                url={origin + "/rss/u/" + user.rssToken + ".xml?mode=subs"}
              />
              <p className="flex items-start gap-2 text-xs text-muted-foreground">
                <Lock className="mt-0.5 size-3 shrink-0" />
                {t("这条链接本身就是凭据，别贴到公开场合；泄露后请在「账号与通知」重置 Token。")}
              </p>
            </>
          ) : (
            <Alert role="note">
              <AlertDescription>{t("登录后还能拿到带个人屏蔽规则的专属订阅地址。")}</AlertDescription>
            </Alert>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
