"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Label,
  Pie,
  PieChart,
  Rectangle,
  XAxis,
  YAxis,
} from "recharts";
import type { BarShapeProps, LabelProps } from "recharts";
import type { ChartConfig } from "@/components/ui/chart";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

export const correctIncorrectChartConfig = {
  correcto: { color: "var(--chart-2)", label: "Correcto" },
  incorrecto: { color: "var(--chart-1)", label: "Incorrecto" },
  tiempo: { label: "Tiempo (s)" },
} satisfies ChartConfig;

const renderTimeBar = (props: BarShapeProps) => {
  const datum: unknown = props.payload;
  const fill =
    datum &&
    typeof datum === "object" &&
    "fill" in datum &&
    typeof datum.fill === "string"
      ? datum.fill
      : props.fill;

  return <Rectangle {...props} fill={fill} />;
};

interface StatItem {
  label: string;
  value: string;
}

export function StatRow({ items }: { items: StatItem[] }) {
  return (
    <div
      className="grid divide-x rounded-lg border text-center"
      style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}
    >
      {items.map((item) => (
        <div className="p-4" key={item.label}>
          <p className="text-sm text-muted-foreground">{item.label}</p>
          <p className="text-2xl font-semibold tracking-tight">{item.value}</p>
        </div>
      ))}
    </div>
  );
}

function buildPieData(correct: number, incorrect: number) {
  return [
    { fill: "var(--color-correcto)", name: "correcto", value: correct },
    { fill: "var(--color-incorrecto)", name: "incorrecto", value: incorrect },
  ];
}

function AccuracyLabel({
  accuracy,
  viewBox,
}: Pick<LabelProps, "viewBox"> & { accuracy: number }) {
  if (!(viewBox && "cx" in viewBox && "cy" in viewBox)) {
    return null;
  }

  return (
    <text
      dominantBaseline="middle"
      textAnchor="middle"
      x={viewBox.cx}
      y={viewBox.cy}
    >
      <tspan
        className="fill-foreground text-3xl font-bold"
        x={viewBox.cx}
        y={viewBox.cy}
      >
        {accuracy.toFixed(0)}%
      </tspan>
      <tspan
        className="fill-muted-foreground"
        x={viewBox.cx}
        y={(viewBox.cy || 0) + 24}
      >
        Precisión
      </tspan>
    </text>
  );
}

export function AccuracyDonutChart({
  correct,
  incorrect,
  accuracy,
}: {
  correct: number;
  incorrect: number;
  accuracy: number;
}) {
  const pieData = buildPieData(correct, incorrect);

  return (
    <ChartContainer
      className="mx-auto aspect-square max-h-[200px] w-full"
      config={correctIncorrectChartConfig}
    >
      <PieChart accessibilityLayer>
        <ChartTooltip content={<ChartTooltipContent hideLabel />} />
        <Pie
          data={pieData}
          dataKey="value"
          innerRadius={60}
          nameKey="name"
          outerRadius={80}
          strokeWidth={5}
        >
          <Label content={<AccuracyLabel accuracy={accuracy} />} />
        </Pie>
      </PieChart>
    </ChartContainer>
  );
}

interface BarChartEntry {
  fill: string;
  question: string;
  tiempo: number;
}

export function ResultBarChart({
  data,
  config,
}: {
  data: BarChartEntry[];
  config: ChartConfig;
}) {
  const chartData = data.map((entry) => ({
    ...entry,
    tiempo: Number((entry.tiempo / 1000).toFixed(2)),
  }));

  return (
    <ChartContainer className="aspect-auto h-[350px] w-full" config={config}>
      <BarChart
        accessibilityLayer
        data={chartData}
        margin={{ bottom: 36, left: 16 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          axisLine={false}
          dataKey="question"
          tickLine={false}
          tickMargin={8}
        >
          <Label
            offset={0}
            position="bottom"
            style={{ fontSize: 14, fontWeight: 500 }}
            value="Pregunta"
          />
        </XAxis>
        <YAxis axisLine={false} tickLine={false} tickMargin={8}>
          <Label
            angle={-90}
            offset={-4}
            position="insideLeft"
            style={{ fontSize: 14, fontWeight: 500, textAnchor: "middle" }}
            value={
              typeof config.tiempo.label === "string" ||
              typeof config.tiempo.label === "number"
                ? config.tiempo.label
                : "Tiempo (s)"
            }
          />
        </YAxis>
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="tiempo" radius={4} shape={renderTimeBar} />
      </BarChart>
    </ChartContainer>
  );
}
