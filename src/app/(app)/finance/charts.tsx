"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import type { FinanceSummaryDto } from "@/server/services/finance.service";

// Theme chart colors (light and dark come from CSS variables).
export const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

export function colorFor(index: number) {
  return CHART_COLORS[index % CHART_COLORS.length] ?? "var(--chart-1)";
}

const tooltipStyle = {
  background: "var(--popover)",
  color: "var(--popover-foreground)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 13,
};

// Donut of category shares. The list next to it carries the same numbers as
// text, so the chart is decorative for screen readers.
export function CategoryDonut({
  data,
  money,
}: {
  data: { name: string; total: string }[];
  money: (amount: string) => string;
}) {
  const t = useTranslations("Finance");
  const values = data.filter((row) => Number(row.total) > 0);
  if (values.length === 0) return null;
  return (
    <figure aria-label={t("chartLabel")} className="mx-auto h-48 w-48 shrink-0">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={values.map((row) => ({
              name: row.name,
              value: Number(row.total),
              total: row.total,
            }))}
            dataKey="value"
            nameKey="name"
            innerRadius="58%"
            outerRadius="100%"
            paddingAngle={values.length > 1 ? 2 : 0}
            stroke="var(--card)"
            isAnimationActive={false}
          >
            {values.map((row, index) => (
              <Cell key={row.name} fill={colorFor(index)} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(_value, name, item) => [
              money(String((item.payload as { total: string }).total)),
              String(name),
            ]}
          />
        </PieChart>
      </ResponsiveContainer>
    </figure>
  );
}

export function TrendBars({
  trend,
  current,
  money,
}: {
  trend: FinanceSummaryDto["trend"];
  current: string;
  money: (amount: string) => string;
}) {
  const t = useTranslations("Finance");
  const format = useFormatter();
  const label = (month: string) =>
    format.dateTime(new Date(`${month}-01T00:00:00Z`), { month: "short", timeZone: "UTC" });
  return (
    <figure aria-label={t("trendLabel")} className="h-44 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={trend.map((row) => ({ ...row, value: Number(row.total), label: label(row.month) }))}
          margin={{ top: 8, right: 4, bottom: 0, left: 4 }}
        >
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <Tooltip
            cursor={{ fill: "var(--muted)" }}
            contentStyle={tooltipStyle}
            formatter={(_value, _name, item) => [
              money(String((item.payload as { total: string }).total)),
              "",
            ]}
            separator=""
          />
          <Bar dataKey="value" radius={[6, 6, 0, 0]} isAnimationActive={false}>
            {trend.map((row) => (
              <Cell
                key={row.month}
                fill={row.month === current ? "var(--chart-1)" : "var(--chart-3)"}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}
