"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight } from "lucide-react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Form, FormField } from "@/components/ui/form";
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireTitle,
} from "@/components/ui/questionnaire";
import type {
  AskUserQuestionInput,
  AskUserQuestionOutput,
} from "@/lib/ai/agents/refiner/tools/ask-user-question";
import { questionAnswerSchema } from "@/lib/schemas/exercise-refinement";

type QuestionAnswerForm = z.infer<typeof questionAnswerSchema>;

export function QuestionAnswer({ answer }: { answer: AskUserQuestionOutput }) {
  return (
    <div className="flex flex-wrap gap-2">
      {answer.selected.map((selection) => (
        <span
          className="rounded-full bg-blue-100 px-2.5 py-1 text-xs font-medium text-blue-800"
          key={selection}
        >
          {selection}
        </span>
      ))}
      {answer.freeText ? (
        <p className="w-full text-sm whitespace-pre-wrap">{answer.freeText}</p>
      ) : null}
    </div>
  );
}

export function QuestionCard({
  input,
  onAnswer,
}: {
  input: AskUserQuestionInput;
  onAnswer: (answer: QuestionAnswerForm) => void;
}) {
  const form = useForm<QuestionAnswerForm>({
    defaultValues: { freeText: "", selected: [] },
    resolver: zodResolver(questionAnswerSchema),
  });
  // oxlint-disable-next-line react/incompatible-library -- React Hook Form's watch subscribes this form to its field values.
  const selected = form.watch("selected");
  const freeText = form.watch("freeText");
  const error =
    form.formState.errors.selected?.message ??
    form.formState.errors.freeText?.message;

  function toggleSelection(label: string, checked: boolean) {
    let nextSelected: string[] = [];
    if (input.multiSelect) {
      nextSelected = checked
        ? [...selected, label]
        : selected.filter((selection) => selection !== label);
    } else if (checked) {
      nextSelected = [label];
    }
    form.setValue("selected", nextSelected, { shouldValidate: true });
  }

  return (
    <Card className="border-blue-100 bg-white shadow-sm" size="sm">
      <CardContent>
        <Form {...form}>
          <Questionnaire
            items={[
              {
                choices: input.options?.map((option) => ({
                  value: option.label,
                })),
                name: "answer",
              },
            ]}
            onSubmit={form.handleSubmit(onAnswer)}
            shortcuts="letters"
          >
            <QuestionnaireItem
              invalid={Boolean(error)}
              multiple={input.multiSelect}
              name="answer"
            >
              <QuestionnaireTitle>{input.question}</QuestionnaireTitle>
              <QuestionnaireDescription>
                {input.options
                  ? "Puedes elegir una opción, escribir un matiz o combinar ambas."
                  : "Escribe tu respuesta para continuar."}
              </QuestionnaireDescription>
              <QuestionnaireChoices>
                {input.options?.map((option) => (
                  <QuestionnaireChoice
                    checked={selected.includes(option.label)}
                    key={option.label}
                    onChange={(event) =>
                      toggleSelection(option.label, event.currentTarget.checked)
                    }
                    value={option.label}
                  >
                    <span className="font-medium">{option.label}</span>
                    {option.description ? (
                      <QuestionnaireChoiceDescription>
                        {option.description}
                      </QuestionnaireChoiceDescription>
                    ) : null}
                  </QuestionnaireChoice>
                ))}
                <FormField
                  control={form.control}
                  name="freeText"
                  render={({ field }) => (
                    <QuestionnaireInput
                      {...field}
                      aria-label="Añadir una respuesta personalizada"
                      placeholder={
                        input.options
                          ? "Añade un matiz o escribe otra respuesta..."
                          : "Escribe tu respuesta..."
                      }
                    />
                  )}
                />
              </QuestionnaireChoices>
              <QuestionnaireError>{error}</QuestionnaireError>
            </QuestionnaireItem>
            <QuestionnaireActions>
              <Button
                className="col-start-3 justify-self-end"
                disabled={selected.length === 0 && freeText.trim() === ""}
                onClick={form.handleSubmit(onAnswer)}
                type="button"
              >
                Continuar
                <ArrowRight />
              </Button>
            </QuestionnaireActions>
          </Questionnaire>
        </Form>
      </CardContent>
    </Card>
  );
}
