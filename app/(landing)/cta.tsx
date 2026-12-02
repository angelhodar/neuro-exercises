"use client";

import { useInView } from "motion/react";
import * as motion from "motion/react-client";
import dynamic from "next/dynamic";
import { useRef } from "react";

const WaitlistForm = dynamic(() => import("./waitlist-form"), {
  loading: () => (
    <output className="text-sm text-slate-500">Cargando formulario…</output>
  ),
  ssr: false,
});

export default function CtaSection() {
  const formRef = useRef<HTMLDivElement>(null);
  const formInView = useInView(formRef, { once: true });

  return (
    <section className="relative overflow-hidden px-6 py-20 md:py-32 lg:px-10">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute top-0 left-1/2 h-[500px] w-[900px] -translate-x-1/2 -translate-y-1/4 rounded-full bg-blue-50 blur-[100px]" />
      </div>

      <div className="relative mx-auto max-w-4xl text-center">
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          transition={{ duration: 0.8, ease: [0.21, 0.47, 0.32, 0.98] }}
          viewport={{ once: true }}
          whileInView={{ opacity: 1, y: 0 }}
        >
          <div className="mb-6 inline-block rounded-full border border-blue-200 bg-blue-50 px-3 py-1 font-mono text-xs tracking-widest text-blue-500 uppercase shadow-sm">
            Empieza hoy
          </div>

          <h2 className="mb-6 font-(family-name:--font-display) text-3xl leading-tight font-bold text-slate-900 sm:text-4xl md:text-5xl lg:text-7xl">
            Transforma tu
            <br />
            <span className="bg-linear-to-r from-blue-600 via-cyan-500 to-blue-600 bg-clip-text text-transparent">
              práctica clínica
            </span>
          </h2>

          <p className="mx-auto mb-12 max-w-2xl text-lg leading-relaxed text-slate-600 sm:text-xl">
            Únete a los profesionales de neurología que ya usan NeuroGranada
            para crear rehabilitación cognitiva de vanguardia. Sin curva de
            aprendizaje, sin límites creativos.
          </p>

          <div className="min-h-28 sm:min-h-14" ref={formRef}>
            {formInView ? <WaitlistForm /> : null}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
