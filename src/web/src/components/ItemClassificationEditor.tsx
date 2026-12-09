import { useEffect, useId, useState } from "react";
import { Pencil, RotateCcw } from "lucide-react";
import { CATEGORY_LABEL, KIND_LABEL } from "../lib/sources.ts";
import { categoryOptionGroups } from "../../../shared/taxonomy.ts";
import { t } from "../lib/i18n.ts";
import type { Item } from "../types.ts";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";

export type ClassificationPatch = { category: string | null; kind: string | null; note?: string } | { clear: true };
export function ItemClassificationEditor({ item, onSave }: { item: Item; onSave: (id: number, patch: ClassificationPatch) => Promise<void> }) {
  const [category, setCategory] = useState("");
  const [kind, setKind] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const uid = useId();
  const manual = item.manualClassification;
  useEffect(() => {
    setCategory(manual?.category ?? ""); setKind(manual?.kind ?? ""); setNote(manual?.note ?? "");
    setError(""); setNotice("");
  }, [item.id, manual?.category, manual?.kind, manual?.note]);
  const perform = async (patch: ClassificationPatch) => {
    setBusy(true); setError(""); setNotice("");
    try { await onSave(item.id, patch); setNotice("clear" in patch ? t("已恢复自动分类（仍遵守来源固定规则）") : t("人工分类已保存，后续采集和重审不会覆盖")); }
    catch (e) { setError(e instanceof Error ? e.message : t("分类保存失败")); }
    finally { setBusy(false); }
  };
  return <details className="rounded-lg border bg-card p-4 text-card-foreground">
    <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-primary"><Pencil className="size-4" /> {t("调整分类（管理员）")}{manual ? t(" · 人工分类已锁定") : ""}</summary>
    <fieldset disabled={busy} className="mt-4 min-w-0">
      <FieldGroup className="gap-4">
        <FieldDescription>{t("这是全站分类。人工设置优先于源固定规则、关键词和 AI；不会触发推送，也不会把 AI 拒绝的内容重新放行。“网盘资源”改分类即可；“好价 → 资讯”需要同时改内容形态。")}</FieldDescription>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={uid + "-category"}>{t("人工分类")}</FieldLabel>
            <NativeSelect id={uid + "-category"} aria-label={t("人工分类")} value={category} onChange={(e) => setCategory(e.target.value)}>
              <NativeSelectOption value="">{t("保持自动分类")}</NativeSelectOption>
              {categoryOptionGroups().map((group) => <NativeSelectOptGroup key={group.label} label={t(group.label)}>{group.options.map((option) => <NativeSelectOption key={option.value} value={option.value}>{t(option.label)}</NativeSelectOption>)}</NativeSelectOptGroup>)}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor={uid + "-kind"}>{t("人工内容形态")}</FieldLabel>
            <NativeSelect id={uid + "-kind"} aria-label={t("人工内容形态")} value={kind} onChange={(e) => setKind(e.target.value)}>
              <NativeSelectOption value="">{t("保持自动形态")}</NativeSelectOption>
              {Object.entries(KIND_LABEL).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">{t("当前：")}{t(KIND_LABEL[item.kind ?? ""] ?? "未识别")} / {t(CATEGORY_LABEL[item.category ?? "other"] ?? item.category ?? "other")}</p>
        <Field>
          <FieldLabel htmlFor={uid + "-note"}>{t("纠正备注（可选）")}</FieldLabel>
          <Input id={uid + "-note"} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={t("例如：旅客经历，不是促销")} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={!category && !kind} onClick={() => void perform({ category: category || null, kind: kind || null, note })}>{busy && <Spinner />} {t("保存人工分类")}</Button>
          {manual && <Button type="button" variant="outline" size="sm" onClick={() => {
            if (window.confirm(t("取消该条目的人工分类并恢复当前自动规则？来源固定分类仍会生效。"))) void perform({ clear: true });
          }}><RotateCcw /> {t("恢复自动分类")}</Button>}
        </div>
        {error && <FieldError>{error}</FieldError>}
        {!error && notice && <p role="status" className="text-sm text-deal">{notice}</p>}
      </FieldGroup>
    </fieldset>
  </details>;
}
