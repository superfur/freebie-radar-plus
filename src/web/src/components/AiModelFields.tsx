import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import {
  DEFAULT_REASONING_LEVELS,
  REASONING_LEVELS,
  THINKING_GENERATIONS,
  formatCapacity,
  parseCapacity,
  type AiModelProfile,
  type AiReasoningEffort,
} from "../../../shared/ai-model.ts";
import { t } from "../lib/i18n.ts";

/** 探测回来的一条模型，与服务端 `DiscoveredModel` 同形。 */
export type DiscoveredModel = {
  id: string;
  name: string;
  profile: AiModelProfile;
};

/** 「获取可用模型」的下拉：探测结果列表 + 选中回调，不自己发请求。 */
export function ModelPicker({ models, busy, error, onPick, onClose }: {
  models: DiscoveredModel[];
  busy: boolean;
  error?: string;
  onPick: (model: DiscoveredModel) => void;
  onClose: () => void;
}) {
  // 父组件渲染即视为打开；点外部 / Esc 走 onClose，与原先的「关闭」按钮同一出口。
  return (
    <Popover open onOpenChange={(open) => { if (!open) onClose(); }}>
      <PopoverAnchor asChild>
        <div className="mt-2 w-full min-w-0" />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={0}
        // 原先是内联列表，打开时不抢焦点；保持焦点留在触发按钮 / 模型名输入框。
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="w-(--radix-popover-trigger-width) min-w-0 overflow-hidden p-0"
      >
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
          <span className="text-xs font-medium text-muted-foreground">
            {busy ? t("正在向端点索取模型列表…") : error ? t("获取失败") : t("共 {n} 个模型，点选即填入", { n: models.length })}
          </span>
          <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label={t("关闭")}>
            <X />
          </Button>
        </div>
        {error ? (
          <p role="alert" className="px-3 py-3 text-sm break-words text-destructive">{error}</p>
        ) : busy ? (
          <p className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
            <Spinner aria-hidden /> {t("请求中…")}
          </p>
        ) : models.length === 0 ? (
          <p className="px-3 py-3 text-sm text-muted-foreground">{t("端点没有返回任何模型，请手动填写模型名")}</p>
        ) : (
          <ul className="max-h-64 overflow-y-auto py-1">
            {models.map((m) => (
              <li key={m.id} className="min-w-0">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => onPick(m)}
                  className="h-auto w-full min-w-0 items-baseline justify-between gap-3 rounded-none px-3 py-2 text-left font-normal whitespace-normal"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-sm">{m.id}</span>
                    {m.name && m.name !== m.id && (
                      <span className="block truncate text-xs text-muted-foreground">{m.name}</span>
                    )}
                  </span>
                  <span className="hidden shrink-0 text-xs text-muted-foreground tabular-nums sm:inline">
                    {[
                      m.profile.contextWindow ? `${formatCapacity(m.profile.contextWindow)} ${t("上下文")}` : "",
                      m.profile.maxOutputTokens ? `${formatCapacity(m.profile.maxOutputTokens)} ${t("输出")}` : "",
                      m.profile.vision ? t("视觉") : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** 一行思考档位：左选档位，右填该档位在 API 上的写法，可删除。 */
function EffortRow({ row, index, usedLevels, onChange, onRemove, canRemove }: {
  row: AiReasoningEffort;
  index: number;
  /** 其它行已占用的档位，避免下拉里出现两个同名项。 */
  usedLevels: readonly string[];
  onChange: (next: AiReasoningEffort) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const isOff = row.level === "off";
  return (
    <div className="flex items-center gap-2 [&>[data-slot=native-select-wrapper]]:w-32 [&>[data-slot=native-select-wrapper]]:shrink-0">
      <NativeSelect
        value={row.level}
        aria-label={`${t("思考档位")} ${index + 1}`}
        onChange={(e) => {
          const level = e.target.value;
          // off 一律清空写法：off 的语义就是「不发思考参数」，残留的值会让服务端误判成开启。
          if (level === "off") {
            onChange({ level, value: "" });
            return;
          }
          // 换档位时若右侧还是上一档位的默认写法，跟着改成新档位名，免得留个对不上的值。
          onChange({ level, value: row.value === row.level || row.value === "" ? level : row.value });
        }}
      >
        {REASONING_LEVELS.map((level) => (
          <NativeSelectOption key={level} value={level} disabled={level !== row.level && usedLevels.includes(level)}>
            {level}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <Input
        // off 档位不展示残留写法，避免「关着思考却留着参数」的错觉。
        value={isOff ? "" : row.value}
        disabled={isOff}
        aria-label={`${t("API 参数值")} ${index + 1}`}
        onChange={(e) => onChange({ ...row, value: e.target.value })}
        placeholder={isOff ? t("关闭思考") : row.level}
        className="min-w-0 flex-1 font-mono"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onRemove}
        disabled={!canRemove}
        aria-label={`${t("删除档位")} ${index + 1}`}
      >
        <X />
      </Button>
    </div>
  );
}

/** 一个容量输入框：受控于档案，编辑期间保留用户原文（如 "1."），失焦后格式化回显。 */
function CapacityField({ label, placeholder, value, onChange }: {
  label: string;
  placeholder: string;
  value: number | undefined;
  onChange: (next: number | undefined) => void;
}) {
  const [text, setText] = useState(() => formatCapacity(value));
  // 只在「档案被外部改写」时回填输入框。不能直接依赖 value：用户每敲一个字符都会
  // patch 一次，value 随之变化，这里若重置成 formatCapacity(value) 就会把正在输入的
  // "1000000" 在第 5 个字符时改成 "10K"，再接着敲就成了 "10K00"。
  // 记录上次同步的数值，只有它与当前 value 不一致（变化不是本框造成的）才同步。
  const syncedRef = useRef<number | undefined>(value);
  useEffect(() => {
    if (syncedRef.current === value) return;
    syncedRef.current = value;
    setText(formatCapacity(value));
  }, [value]);
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const parsed = parseCapacity(e.target.value);
          // 清空即视为「端点没披露」，写回 undefined 而不是保留上一个模型的数字。
          if (parsed === undefined) {
            syncedRef.current = undefined;
            onChange(undefined);
          } else if (!Number.isNaN(parsed)) {
            // 先记下来源，effect 看到相等就知道这次变化来自本框，不该回写格式化文本。
            syncedRef.current = parsed;
            onChange(parsed);
          }
        }}
        onBlur={() => {
          const parsed = parseCapacity(text);
          setText(formatCapacity(parsed !== undefined && !Number.isNaN(parsed) ? parsed : value));
        }}
        placeholder={placeholder}
        className="font-mono"
      />
    </Field>
  );
}

/**
 * 模型档案：上下文窗口、最大输出、视觉输入与思考档位。
 *
 * 探测回来后这些字段自动填好，也可以手改——不是每个端点都在列表里报容量。
 */
export function ModelProfileFields({ profile, reasoningLevel, onReasoningLevel, onChange, showThinking }: {
  profile: AiModelProfile;
  /** 当前选中的思考档位；空串表示按端点默认。 */
  reasoningLevel: string;
  onReasoningLevel: (level: string) => void;
  onChange: (next: AiModelProfile) => void;
  /** 只有选了 Anthropic 协议才需要声明 thinking 代际。 */
  showThinking: boolean;
}) {
  const [open, setOpen] = useState(false);
  const thinkingId = useId();
  const levelId = useId();
  const efforts = profile.reasoningEfforts ?? [];
  const patch = (next: Partial<AiModelProfile>) => onChange({ ...profile, ...next });
  // 选中的档位可能已被删除或换模型后不存在：此时按「端点默认」显示与提交，不留悬空值。
  const activeLevel = efforts.some((row) => row.level === reasoningLevel) ? reasoningLevel : "";

  const setEfforts = (rows: AiReasoningEffort[]) => {
    // 先算出档位要不要复位，再各自提交；两个 handler 都走函数式更新，互不覆盖。
    const stillPresent = rows.some((row) => row.level === reasoningLevel);
    patch({ reasoningEfforts: rows });
    if (!stillPresent && reasoningLevel !== "") onReasoningLevel("");
  };

  return (
    <div className="flex flex-col gap-6 rounded-lg border bg-muted/30 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <CapacityField
          label={t("上下文窗口")}
          placeholder="1M"
          value={profile.contextWindow}
          onChange={(contextWindow) => patch({ contextWindow })}
        />
        <CapacityField
          label={t("最大输出 token 数")}
          placeholder="128K"
          value={profile.maxOutputTokens}
          onChange={(maxOutputTokens) => patch({ maxOutputTokens })}
        />
      </div>

      <Field>
        <FieldTitle>{t("输入类型")}</FieldTitle>
        <div className="flex flex-wrap items-center gap-6">
          {([["text", t("文本")], ["image", t("图片")]] as const).map(([key, label]) => (
            <Field key={key} orientation="horizontal" className="w-auto">
              <Checkbox
                id={`${thinkingId}-${key}`}
                checked={key === "text" ? true : Boolean(profile.vision)}
                disabled={key === "text"}
                onCheckedChange={(v) => patch({ vision: v === true })}
              />
              <FieldLabel htmlFor={`${thinkingId}-${key}`} className="font-normal">{label}</FieldLabel>
            </Field>
          ))}
        </div>
        <FieldDescription>{t("审核只发文本，视觉能力用于标注模型能力")}</FieldDescription>
      </Field>

      {showThinking && (
        <Field className="[&_[data-slot=native-select-wrapper]]:w-full">
          <FieldLabel htmlFor={thinkingId}>{t("Anthropic 思考配置代际")}</FieldLabel>
          <NativeSelect
            id={thinkingId}
            value={profile.anthropicThinking ?? "none"}
            onChange={(e) => patch({ anthropicThinking: e.target.value as AiModelProfile["anthropicThinking"] })}
          >
            {THINKING_GENERATIONS.map((gen) => (
              <NativeSelectOption key={gen.value} value={gen.value}>{t(gen.label)}</NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldDescription>
            {t("同一个 thinking 写法在不同代模型上会 400：4.5 用 budget_tokens，4.6+/5.x 用 adaptive，5.5+ 只能省略字段。")}
          </FieldDescription>
        </Field>
      )}

      <div className="flex flex-col gap-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="self-start"
        >
          <ChevronDown className={open ? "rotate-180 transition-transform" : "transition-transform"} />
          {t("思考强度")}
          <span className="font-normal text-muted-foreground">
            {efforts.length === 0 ? t("（未声明，按端点默认）") : `（${efforts.map((e) => e.level).join(" / ")}）`}
          </span>
        </Button>
        {open && (
          <div className="flex flex-col gap-3">
            {efforts.length > 0 && (
              <Field orientation="horizontal" className="[&>[data-slot=native-select-wrapper]]:min-w-0 [&>[data-slot=native-select-wrapper]]:flex-1">
                <FieldLabel htmlFor={levelId} className="w-32 shrink-0 font-normal text-muted-foreground">{t("当前使用的档位")}</FieldLabel>
                <NativeSelect
                  id={levelId}
                  value={activeLevel}
                  onChange={(e) => onReasoningLevel(e.target.value)}
                >
                  <NativeSelectOption value="">{t("按端点默认（不发参数）")}</NativeSelectOption>
                  {efforts.map((row) => (
                    <NativeSelectOption key={row.level} value={row.level}>{row.level}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            )}
            {efforts.length === 0 && (
              <FieldContent>
                <FieldDescription>
                  {t("没有声明档位时请求不带任何思考参数，模型是否思考由端点决定。")}
                </FieldDescription>
              </FieldContent>
            )}
            {efforts.map((row, i) => (
              <EffortRow
                key={`${row.level}-${i}`}
                row={row}
                index={i}
                usedLevels={efforts.filter((_, at) => at !== i).map((r) => r.level)}
                canRemove={efforts.length > 1}
                onChange={(next) => setEfforts(efforts.map((r, at) => (at === i ? next : r)))}
                onRemove={() => setEfforts(efforts.filter((_, at) => at !== i))}
              />
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const used = new Set(efforts.map((r) => r.level));
                  const level = DEFAULT_REASONING_LEVELS.find((l) => !used.has(l))
                    ?? REASONING_LEVELS.find((l) => !used.has(l));
                  // 档位用尽时不再新增，否则会造出重复行。
                  if (!level) return;
                  setEfforts([...efforts, { level, value: level === "off" ? "" : level }]);
                }}
                disabled={efforts.length >= REASONING_LEVELS.length}
              >
                + {t("添加档位")}
              </Button>
              {efforts.length === 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setEfforts(DEFAULT_REASONING_LEVELS.map((l) => ({ level: l, value: l === "off" ? "" : l })))}
                >
                  {t("填入常用档位")}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** 「获取可用模型」按钮；探测与展示由父组件持有，这里只管按钮态。 */
export function FetchModelsButton({ busy, disabled, onClick }: { busy: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onClick}
      disabled={busy || disabled}
    >
      {busy ? <Spinner aria-hidden /> : <Download />}
      {t("获取可用模型")}
    </Button>
  );
}
