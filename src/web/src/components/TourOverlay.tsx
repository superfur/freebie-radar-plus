import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { t } from "../lib/i18n.ts";
import { planTour, type TourCloseReason, type TourStep } from "../lib/tour.ts";
import { findVisibleTourTarget, measureTourTarget, type TourRect } from "../lib/tourDom.ts";
import { Button } from "@/components/ui/button";

/**
 * 聚光灯导览的绘制层。
 *
 * 定位靠 `data-tour="..."` 属性而不是给每个组件传 ref：目标组件（频道条、筛选条、
 * 搜索框……）分布在不同文件里，加一个属性比把 ref 一层层传下来便宜得多，
 * 也不会把「导览」这个概念渗进业务组件。
 *
 * 遮罩用 4 块面板围出一个洞（不是 box-shadow 假洞）：box-shadow 的暗区不接收指针事件，
 * 点一下就会漏到页面上；4 块面板既给出真实的洞，又挡住洞外误触。
 *
 * 计划会「长大」：首屏可能先渲染频道条、后渲染筛选条，所以打开后 2.5 秒内用
 * MutationObserver 去抖重算一次计划；空计划要量两次（rAF + 800ms）才算数，
 * 否则会误判成「没有目标」并把自动导览永久跳过。
 */

/** 打开后多久内继续观察 DOM 变化（首屏渲染延迟的窗口） */
const PLAN_WATCH_MS = 2500;
const PLAN_DEBOUNCE_MS = 200;
/** 空计划判定：rAF 量一次，再等这么久量第二次 */
const EMPTY_RECHECK_MS = 800;

const HOLE_PADDING = 8;
const CARD_WIDTH = 320;
const GAP = 12;

export function TourOverlay({
  open,
  steps,
  onClose,
}: {
  open: boolean;
  steps: TourStep[];
  /** done = 正常关闭（写 seen）；empty = 打开后没有目标（不写 seen，只抑制本会话） */
  onClose: (reason: TourCloseReason) => void;
}) {
  const [index, setIndex] = useState(0);
  const [plan, setPlan] = useState<TourStep[]>([]);
  const [rect, setRect] = useState<TourRect | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const planRef = useRef<TourStep[]>([]);
  const seenPlanRef = useRef(false);

  const recompute = useCallback(() => {
    const next = planTour(steps, (target) => measureTourTarget(target) !== null);
    const prev = planRef.current;
    // 同一个计划就不要换引用：换引用会让下面的定位 effect 反复重跑、气泡跳来跳去
    const same = prev.length === next.length && prev.every((step, i) => step.id === next[i]?.id);
    if (!same) {
      planRef.current = next;
      setPlan(next);
    }
    if (next.length > 0) seenPlanRef.current = true;
    return next;
  }, [steps]);

  const close = useCallback(
    (reason: TourCloseReason) => {
      setIndex(0);
      onClose(reason);
    },
    [onClose],
  );

  // 打开：先量一次，rAF 再量一次；800ms 后仍为空才判定「这次真的没有目标」
  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setPlan([]);
    planRef.current = [];
    seenPlanRef.current = false;
    recompute();
    const raf = requestAnimationFrame(() => recompute());
    const timer = window.setTimeout(() => {
      if (seenPlanRef.current) return;
      if (recompute().length === 0) close("empty");
    }, EMPTY_RECHECK_MS);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [open, recompute, close]);

  // 首屏是分块渲染的：2.5 秒内盯着 DOM，去抖后重算计划（新出现的步骤自动补进来）
  useEffect(() => {
    if (!open) return;
    if (typeof MutationObserver === "undefined") return;
    let debounce: number | null = null;
    const schedule = () => {
      if (debounce !== null) window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        debounce = null;
        recompute();
      }, PLAN_DEBOUNCE_MS);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    const stop = window.setTimeout(() => {
      observer.disconnect();
      if (debounce !== null) window.clearTimeout(debounce);
    }, PLAN_WATCH_MS);
    return () => {
      observer.disconnect();
      if (debounce !== null) window.clearTimeout(debounce);
      window.clearTimeout(stop);
    };
  }, [open, recompute]);

  const step = plan[Math.min(index, Math.max(0, plan.length - 1))] ?? null;
  const activeIndex = Math.min(index, Math.max(0, plan.length - 1));

  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => setNarrow(window.innerWidth < 640);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);

  // 目标不在视口里先滚进来，再量位置；滚动/缩放/计划变化后重新量（元素可能跟着动）
  useEffect(() => {
    if (!open || !step) return;
    const el = findVisibleTourTarget(step.target);
    if (el) el.scrollIntoView({ block: "center", inline: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
    const sync = () => setRect(measureTourTarget(step.target));
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener("scroll", sync, true);
    const timer = window.setTimeout(sync, reducedMotion ? 0 : 320);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", sync, true);
      window.clearTimeout(timer);
    };
  }, [open, step, plan, reducedMotion]);

  // 洞里的点击会改动布局（切频道、展开筛选）：下一帧补量一次，别让洞停在旧位置
  useEffect(() => {
    if (!open) return;
    const onClick = () => {
      requestAnimationFrame(() => {
        setRect(measureTourTarget(planRef.current[Math.min(index, Math.max(0, planRef.current.length - 1))]?.target ?? null));
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [open, index]);

  // 焦点进气泡：否则 Tab 会跑到背后的工作台上
  useEffect(() => {
    if (!open) return;
    cardRef.current?.focus();
  }, [open, index]);

  const move = useCallback(
    (delta: number) => {
      setIndex((current) => {
        const next = current + delta;
        if (next < 0) return 0;
        if (next >= planRef.current.length) {
          close("done");
          return current;
        }
        return next;
      });
    },
    [close],
  );

  // Esc 跳过；Tab 锁在气泡内的可聚焦元素之间
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close("done");
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = cardRef.current?.querySelectorAll<HTMLElement>("button, [href], input, [tabindex]:not([tabindex='-1'])");
      if (!focusables || focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close, open]);

  const cardStyle = useMemo<React.CSSProperties>(() => {
    if (!rect || narrow) return {};
    const spaceBelow = window.innerHeight - (rect.top + rect.height) - GAP;
    const below = spaceBelow >= 190 || rect.top < 200;
    const top = below ? rect.top + rect.height + GAP : rect.top - GAP - 190;
    const left = Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - CARD_WIDTH - 12));
    return { position: "fixed", top: Math.round(Math.max(12, top)), left: Math.round(left), width: CARD_WIDTH };
  }, [narrow, rect]);

  if (!open) return null;
  if (plan.length === 0) return null;

  const hole = rect && !narrow
    ? {
        top: Math.max(0, rect.top - HOLE_PADDING),
        left: Math.max(0, rect.left - HOLE_PADDING),
        width: rect.width + HOLE_PADDING * 2,
        height: rect.height + HOLE_PADDING * 2,
      }
    : null;

  return (
    <div className={`pointer-events-none fixed inset-0 z-[70] ${reducedMotion ? "" : "tour-fade"}`} role="presentation">
      {/* 遮罩：有洞时用 4 块面板围出来，洞里的页面保持可见（也允许用户点） */}
      {hole ? (
        <>
          <div className="pointer-events-auto fixed inset-x-0 top-0 bg-black/50" style={{ height: hole.top }} aria-hidden="true" />
          <div className="pointer-events-auto fixed inset-x-0 bottom-0 bg-black/50" style={{ top: hole.top + hole.height }} aria-hidden="true" />
          <div className="pointer-events-auto fixed left-0 bg-black/50" style={{ top: hole.top, height: hole.height, width: hole.left }} aria-hidden="true" />
          <div className="pointer-events-auto fixed right-0 bg-black/50" style={{ top: hole.top, height: hole.height, left: hole.left + hole.width }} aria-hidden="true" />
          <div
            className={`pointer-events-none fixed rounded-lg ring-2 ring-primary ${reducedMotion ? "" : "tour-ring"}`}
            style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }}
            aria-hidden="true"
          />
        </>
      ) : (
        <div className="pointer-events-auto fixed inset-0 bg-black/50" aria-hidden="true" />
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-step-title"
        tabIndex={-1}
        className="pointer-events-auto fixed z-[71] flex flex-col gap-4 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none"
        style={narrow ? { position: "fixed", left: 16, right: 16, bottom: 16 } : cardStyle}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            <div className="text-xs text-muted-foreground tabular-nums">
              {activeIndex + 1}/{plan.length}
            </div>
            <h2 id="tour-step-title" className="leading-none font-medium">
              {step?.title}
            </h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => close("done")}
            className="-mt-1 -mr-1 text-muted-foreground"
            title={t("跳过导览")}
            aria-label={t("跳过导览")}
          >
            <X />
          </Button>
        </div>

        <p className="text-sm text-muted-foreground">{step?.body}</p>

        <div className="flex items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => close("done")}>
            {t("跳过")}
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => move(-1)}
              disabled={activeIndex === 0}
            >
              <ChevronLeft /> {t("上一步")}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => move(1)}
            >
              {activeIndex + 1 === plan.length ? t("完成") : t("下一步")} <ChevronRight />
            </Button>
          </div>
        </div>

        {/* 屏幕阅读器播报：视觉上隐藏，但每步变化都会念出来 */}
        <p aria-live="polite" className="sr-only">
          {t("第 {n} 步，共 {total} 步：{title}", { n: activeIndex + 1, total: plan.length, title: step?.title ?? "" })}
        </p>
      </div>
    </div>
  );
}
