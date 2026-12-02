"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { z } from "zod";
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "@/components/ui/combobox";
import { useDebounce } from "@/hooks/use-debounce";
import { getErrorMessage, readResponseErrorCode } from "@/lib/errors/messages";
import { cn } from "@/lib/utils";

const EMPTY_TAGS: string[] = [];
const tagsSchema = z.array(z.string());

async function fetchTags(query: string): Promise<string[]> {
  const res = await fetch(`/api/media/tags?query=${encodeURIComponent(query)}`);
  if (!res.ok) {
    throw new Error(
      readResponseErrorCode(await res.text()) ?? "media.SEARCH_FAILED"
    );
  }
  return tagsSchema.parse(await res.json());
}

export interface MultiSelectTagsProps {
  className?: string;
  onChange?: (tags: string[]) => void;
  placeholder?: string;
  value?: string[];
}

export default function MultiSelectTags({
  value = EMPTY_TAGS,
  onChange,
  className,
  placeholder = "Buscar etiquetas...",
}: MultiSelectTagsProps) {
  const [inputValue, setInputValue] = useState("");
  const debouncedQuery = useDebounce(inputValue, 400);
  const anchor = useComboboxAnchor();

  const {
    data: tags = EMPTY_TAGS,
    error,
    isLoading,
  } = useQuery<string[]>({
    queryFn: () => fetchTags(debouncedQuery),
    queryKey: ["tags", debouncedQuery],
  });

  // Merge selected values with search results so selected items are always available
  const items = useMemo(() => {
    const merged = [...tags];
    for (const tag of value) {
      if (!tags.includes(tag)) {
        merged.push(tag);
      }
    }
    return merged;
  }, [tags, value]);

  return (
    <Combobox
      filter={null}
      items={items}
      multiple
      onInputValueChange={(nextInputValue) => {
        setInputValue(nextInputValue);
      }}
      onValueChange={(nextValues: string[]) => {
        onChange?.(nextValues);
      }}
      value={value}
    >
      <ComboboxChips className={cn(className)} ref={anchor}>
        <ComboboxValue>
          {(selectedValues: string[]) => (
            <>
              {selectedValues.map((tag) => (
                <ComboboxChip key={tag}>{tag}</ComboboxChip>
              ))}
              <ComboboxChipsInput
                placeholder={selectedValues.length > 0 ? "" : placeholder}
              />
            </>
          )}
        </ComboboxValue>
      </ComboboxChips>

      <ComboboxContent anchor={anchor}>
        {isLoading && items.length === 0 && (
          <div className="flex items-center justify-center py-2">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </div>
        )}
        {!!error && (
          <div className="py-2 text-center text-sm text-destructive">
            {getErrorMessage(error.message, "media.SEARCH_FAILED")}
          </div>
        )}
        <ComboboxEmpty>
          {isLoading || error ? null : "Sin resultados"}
        </ComboboxEmpty>
        <ComboboxList>
          {(tag: string) => (
            <ComboboxItem key={tag} value={tag}>
              {tag}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
