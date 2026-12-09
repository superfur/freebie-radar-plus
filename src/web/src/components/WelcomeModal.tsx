import { BookOpen, Globe2, Send, ShieldCheck, X } from "lucide-react";
import type { Bootstrap } from "../lib/session.ts";
import { t } from "../lib/i18n.ts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * 完整站点说明由用户主动打开，首次入站使用不阻断浏览的公告。
 * 内容由后台可编辑，这里的引导卡片按站点形态动态决定显示哪几条。
 */
export function WelcomeModal({
  boot,
  onClose,
  onLogin,
}: {
  boot: Bootstrap;
  onClose: () => void;
  onLogin: () => void;
}) {
  const ob = boot.onboarding;
  const isPublic = boot.siteMode === "public";
  const cards = [
    isPublic && {
      icon: ShieldCheck,
      title: t("不登录也不会互相影响"),
      body: t("不想看、收藏、已读、快捷屏蔽都只存在你自己的浏览器里；登录后才跨设备同步。"),
    },
    boot.loginEnabled && {
      icon: Send,
      title: t("绑定自己的 Telegram Bot"),
      body: t("登录后可填自己的 Bot Token 与 Chat ID，按个人规则收推送，不会打扰别人。"),
    },
    {
      icon: Globe2,
      title: t("支持 RSS 订阅"),
      body: t("顶栏「RSS」按钮能生成公开订阅链接；登录后还有带个人屏蔽规则的专属链接。"),
    },
  ].filter(Boolean) as { icon: typeof ShieldCheck; title: string; body: string }[];

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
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
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-8">
            <BookOpen className="text-primary" />
            {t(ob.title)}
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm whitespace-pre-wrap text-muted-foreground">{t(ob.content)}</p>

        {ob.showGuideCards && (
          <div className="divide-y rounded-lg border">
            {cards.map((c) => (
              <div key={c.title} className="flex items-start gap-3 p-4">
                <c.icon className="mt-0.5 size-4 shrink-0 text-primary" />
                <div className="flex flex-col gap-1">
                  <div className="text-sm font-medium">{c.title}</div>
                  <div className="text-sm text-muted-foreground">{c.body}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        <DialogFooter>
          {boot.loginEnabled && !boot.user && (
            <Button type="button" variant="outline" onClick={onLogin}>
              {t("先登录")}
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            {t("开始使用")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
