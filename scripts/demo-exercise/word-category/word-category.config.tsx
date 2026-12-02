"use client";

import { useFormContext } from "react-hook-form";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import type { WordCategoryConfig } from "@/scripts/demo-exercise/word-category/word-category.schema";

export function ConfigFields() {
  const { control } = useFormContext<WordCategoryConfig>();
  return (
    <FormField
      control={control}
      name="reverseOrder"
      render={({ field }) => (
        <FormItem>
          <div className="flex items-center justify-between gap-4">
            <FormLabel>Mostrar las palabras en orden inverso</FormLabel>
            <FormControl>
              <input
                checked={field.value}
                className="size-4 accent-primary"
                onChange={(event) => field.onChange(event.target.checked)}
                type="checkbox"
              />
            </FormControl>
          </div>
          <FormDescription>
            Empieza por la última palabra de la lista.
          </FormDescription>
        </FormItem>
      )}
    />
  );
}
