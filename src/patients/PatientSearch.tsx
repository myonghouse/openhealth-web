import { tr } from "@/i18n";
import { Button } from "@/components/ui/button";
import { useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { fields, type Field } from "../types";

export function PatientSearch({
  id,
  compact = false,
  filtered,
  submit,
}: {
  id: string;
  compact?: boolean;
  filtered: boolean;
  submit: (field: Field, term: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [field, setField] = useState<Field>("name");
  const input = useRef<HTMLInputElement>(null);
  const placeholder = {
    name: tr("환자 이름을 입력하세요"),
    identifier: tr("식별자 또는 system|value를 입력하세요"),
    id: tr("FHIR ID를 입력하세요"),
  };
  return (
    <form
      className="search"
      role="search"
      id={id}
      onReset={(e) => {
        e.preventDefault();
        setQuery("");
        submit(field, "");
        input.current?.focus();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        submit(field, query.trim());
      }}
    >
      <div className="field">
        <select
          aria-label={tr("검색 기준")}
          value={field}
          onChange={(e) => {
            setField(e.target.value as Field);
            setQuery("");
            input.current?.focus();
          }}
        >
          {Object.entries(fields).map(([v, label]) => (
            <option value={v} key={v}>
              {tr(label)}
            </option>
          ))}
        </select>
        <ChevronDown size={16} />
      </div>
      <div className="query">
        <Search size={20} />
        <Input
          ref={input}
          aria-label={tr("검색어")}
          value={query}
          maxLength={200}
          placeholder={compact ? tr("검색어") : placeholder[field]}
          title={placeholder[field]}
          onChange={(e) => setQuery(e.target.value)}
        />
        {(query || filtered) && (
          <Button
            type="reset"
            variant="ghost"
            size="icon"
            aria-label={tr("검색 초기화")}
          >
            <X />
          </Button>
        )}
      </div>
      <Button className="submit" type="submit">
        {tr("검색")}
      </Button>
    </form>
  );
}
