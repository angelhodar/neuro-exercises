"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { joinWaitlist } from "@/app/actions/waitlist";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/errors/messages";

const waitlistSchema = z.object({
  email: z.email("Introduce un email válido"),
});

type WaitlistFormValues = z.infer<typeof waitlistSchema>;

export default function WaitlistForm() {
  const [submitted, setSubmitted] = useState(false);
  const form = useForm<WaitlistFormValues>({
    defaultValues: { email: "" },
    resolver: zodResolver(waitlistSchema),
  });

  const onSubmit = async (values: WaitlistFormValues) => {
    try {
      const result = await joinWaitlist(values.email);

      if (!result.ok) {
        toast.error(getErrorMessage(result.error.code));
        return;
      }

      setSubmitted(true);
    } catch {
      toast.error(getErrorMessage("common.INTERNAL_ERROR"));
    }
  };

  if (submitted) {
    return (
      <output className="mx-auto flex max-w-md animate-in items-center justify-center gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-6 py-5 duration-500 fade-in">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600">
          <ArrowRight className="h-4 w-4 text-white" />
        </span>
        <span className="text-sm leading-snug text-blue-700">
          ¡Apuntado! Te avisaremos en cuanto tengas acceso.
        </span>
      </output>
    );
  }

  return (
    <Form {...form}>
      <form
        className="mx-auto flex max-w-md flex-col gap-3 sm:flex-row"
        method="post"
        noValidate
        onSubmit={form.handleSubmit(onSubmit)}
      >
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem className="flex-1">
              <FormLabel className="sr-only">Correo electrónico</FormLabel>
              <FormControl>
                <Input
                  autoComplete="email"
                  className="h-auto rounded-xl border-slate-200 bg-white px-4 py-3.5 text-slate-900 shadow-sm placeholder:text-slate-400 focus-visible:border-blue-400 focus-visible:ring-blue-100"
                  placeholder="tu@email.com"
                  type="email"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button
          className="h-auto rounded-xl bg-blue-600 px-6 py-3.5 shadow-lg shadow-blue-200 hover:bg-blue-700 hover:shadow-xl hover:shadow-blue-200"
          disabled={form.formState.isSubmitting}
          type="submit"
        >
          Unirse
          <ArrowRight className="h-4 w-4" />
        </Button>
      </form>
    </Form>
  );
}
