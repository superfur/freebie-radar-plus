import { useId } from "react";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { normalizeAiProtocol, type AiProtocol } from "../../../shared/ai-protocol.ts";
import { t } from "../lib/i18n.ts";

/** 与服务端共用协议取值；空值保持旧配置的调用方式。 */
export function AiProtocolField({ value, onChange }: {
  value?: AiProtocol;
  onChange: (protocol: AiProtocol) => void;
}) {
  const id = useId();
  return (
    <Field className="[&_[data-slot=native-select-wrapper]]:w-full">
      <FieldLabel htmlFor={id}>{t("协议类型")}</FieldLabel>
      <NativeSelect
        id={id}
        value={normalizeAiProtocol(value)}
        onChange={(e) => onChange(normalizeAiProtocol(e.target.value))}
      >
        <NativeSelectOption value="">{t("默认（Chat Completions）")}</NativeSelectOption>
        <NativeSelectOption value="response">Responses</NativeSelectOption>
        <NativeSelectOption value="anthropic">Anthropic Messages</NativeSelectOption>
      </NativeSelect>
      <FieldDescription>
        {t("基础地址只填到 /v1，不含接口路径。Chat Completions 用 /chat/completions，Responses 用 /responses，Anthropic 用 /messages。")}
      </FieldDescription>
    </Field>
  );
}
