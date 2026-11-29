"use client";

import { useEffect } from "react";
import { useFormContext } from "react-hook-form";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

interface ExerciseFieldsBaseProps {
  basePath?: string;
}

type ExerciseBaseFormFields = Record<
  `${string}enableTimeLimit` | `${string}automaticNextQuestion`,
  boolean | undefined
> &
  Record<`${string}endConditionType`, "questions" | "time" | undefined> &
  Record<
    `${string}timeLimitSeconds` | `${string}totalQuestions`,
    number | string | undefined
  >;

export function ExerciseIntrinsicGoalFields(props: ExerciseFieldsBaseProps) {
  const { basePath = "" } = props;
  const { control, watch, setValue } = useFormContext<ExerciseBaseFormFields>();

  const enableTimeLimitPath = `${basePath}enableTimeLimit` as const;
  const timeLimitSecondsPath = `${basePath}timeLimitSeconds` as const;

  const enableTimeLimit = watch(enableTimeLimitPath);

  useEffect(() => {
    if (!enableTimeLimit) {
      setValue(timeLimitSecondsPath, 0);
    }
  }, [enableTimeLimit, timeLimitSecondsPath, setValue]);

  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="col-span-full">
        <FormField
          control={control}
          name={enableTimeLimitPath}
          render={({ field }) => (
            <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
              <div className="space-y-0.5">
                <FormLabel>Habilitar tiempo límite</FormLabel>
                <FormDescription>
                  Si está activado, el ejercicio terminará cuando se acabe el
                  tiempo
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
            </FormItem>
          )}
        />
      </div>
      {enableTimeLimit && (
        <div className="col-span-full">
          <FormField
            control={control}
            name={timeLimitSecondsPath}
            render={({ field }) => (
              <FormItem>
                <FormLabel>Tiempo límite</FormLabel>
                <FormControl>
                  <Input
                    placeholder="60"
                    type="number"
                    {...field}
                    onChange={(e) => field.onChange(e.target.value)}
                  />
                </FormControl>
                <FormDescription>
                  Duración máxima del ejercicio en segundos
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
      )}
    </div>
  );
}

export function ExerciseExplicitGoalFields(props: ExerciseFieldsBaseProps) {
  const { basePath = "" } = props;
  const { control, watch, setValue } = useFormContext<ExerciseBaseFormFields>();

  const endConditionTypePath = `${basePath}endConditionType` as const;
  const totalQuestionsPath = `${basePath}totalQuestions` as const;
  const automaticNextQuestionPath = `${basePath}automaticNextQuestion` as const;
  const enableTimeLimitPath = `${basePath}enableTimeLimit` as const;
  const timeLimitSecondsPath = `${basePath}timeLimitSeconds` as const;

  const endConditionType = watch(endConditionTypePath);
  const enableTimeLimit = watch(enableTimeLimitPath);

  useEffect(() => {
    if (!enableTimeLimit) {
      setValue(timeLimitSecondsPath, 0);
    }
    if (endConditionType === "questions") {
      setValue(timeLimitSecondsPath, 0);
    } else if (endConditionType === "time") {
      setValue(totalQuestionsPath, 0);
    }
  }, [
    enableTimeLimit,
    endConditionType,
    timeLimitSecondsPath,
    totalQuestionsPath,
    setValue,
  ]);

  return (
    <div className="grid grid-cols-2 gap-4">
      <FormField
        control={control}
        name={endConditionTypePath}
        render={({ field }) => (
          <FormItem>
            <FormLabel>Condición de finalización</FormLabel>
            <FormControl>
              <Select
                items={[
                  { label: "Número de ensayos", value: "questions" },
                  { label: "Tiempo límite", value: "time" },
                ]}
                onValueChange={field.onChange}
                value={field.value}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Selecciona una opción" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="questions">Número de ensayos</SelectItem>
                  <SelectItem value="time">Tiempo límite</SelectItem>
                </SelectContent>
              </Select>
            </FormControl>
            <FormDescription>
              Elige cómo finalizará el ejercicio
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      {endConditionType === "questions" && (
        <FormField
          control={control}
          name={totalQuestionsPath}
          render={({ field }) => (
            <FormItem>
              <FormLabel>Número de ensayos</FormLabel>
              <FormControl>
                <Input
                  placeholder="10"
                  type="number"
                  {...field}
                  onChange={(e) => field.onChange(e.target.value)}
                />
              </FormControl>
              <FormDescription>Total de ensayos del ejercicio</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      )}

      {endConditionType === "time" && (
        <FormField
          control={control}
          name={timeLimitSecondsPath}
          render={({ field }) => (
            <FormItem>
              <FormLabel>Tiempo límite</FormLabel>
              <FormControl>
                <Input
                  placeholder="60"
                  type="number"
                  {...field}
                  onChange={(e) => field.onChange(e.target.value)}
                />
              </FormControl>
              <FormDescription>
                Duración máxima del ejercicio en segundos
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      )}

      <div className="col-span-full">
        <FormField
          control={control}
          name={automaticNextQuestionPath}
          render={({ field }) => (
            <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
              <div className="space-y-0.5">
                <FormLabel>Avanzar automáticamente de ensayo</FormLabel>
                <FormDescription>
                  Avanzar automáticamente al siguiente ensayo al terminar el
                  actual
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
            </FormItem>
          )}
        />
      </div>
    </div>
  );
}

export function ExerciseBaseFields(
  props: {
    hasIntrinsicGoal?: boolean;
  } & ExerciseFieldsBaseProps
) {
  const { hasIntrinsicGoal = false, basePath = "" } = props;
  return hasIntrinsicGoal ? (
    <ExerciseIntrinsicGoalFields basePath={basePath} />
  ) : (
    <ExerciseExplicitGoalFields basePath={basePath} />
  );
}
