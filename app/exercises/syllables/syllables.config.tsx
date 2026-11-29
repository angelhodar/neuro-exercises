"use client";

import { useFormContext } from "react-hook-form";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface SyllablesConfigFieldsProps {
  basePath?: string;
}

export function ConfigFields(props: SyllablesConfigFieldsProps) {
  const { basePath = "" } = props;
  const { control } = useFormContext();

  const syllablesCountPath = `${basePath}syllablesCount`;

  return (
    <div className="space-y-4">
      <FormField
        control={control}
        name={syllablesCountPath}
        render={({ field }) => (
          <FormItem>
            <FormLabel>Número de Sílabas</FormLabel>
            <Select<string>
              items={[
                { label: "3 sílabas", value: "3" },
                { label: "4 sílabas", value: "4" },
                { label: "5 sílabas", value: "5" },
                { label: "6 sílabas", value: "6" },
              ]}
              onValueChange={(value) => {
                if (value !== null) {
                  field.onChange(Number.parseInt(value, 10));
                }
              }}
              value={
                typeof field.value === "number" ||
                typeof field.value === "string"
                  ? String(field.value)
                  : undefined
              }
            >
              <FormControl>
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona el número de sílabas" />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                <SelectItem value="3">3 sílabas</SelectItem>
                <SelectItem value="4">4 sílabas</SelectItem>
                <SelectItem value="5">5 sílabas</SelectItem>
                <SelectItem value="6">6 sílabas</SelectItem>
              </SelectContent>
            </Select>
            <FormDescription>
              Las palabras tendrán esta cantidad de sílabas
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}
