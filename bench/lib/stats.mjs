export function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export function summarize(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const squares = values.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  const sizes = values.map(Math.abs);
  return {
    n: values.length,
    median: percentile(values, 0.5),
    sd: Math.sqrt(squares / (values.length - 1)),
    p95: percentile(sizes, 0.95),
    max: Math.max(...sizes),
  };
}

export function formatTable(rows, digits = 3) {
  const lines = [
    "| quantity | n | median | SD | p95 | max |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const { quantity, values } of rows) {
    if (values.length < 2) {
      lines.push(`| ${quantity} | ${values.length} | - | - | - | - |`);
      continue;
    }
    const { n, median, sd, p95, max } = summarize(values);
    const cells = [median, sd, p95, max].map((value) => value.toFixed(digits));
    lines.push(`| ${quantity} | ${n} | ${cells.join(" | ")} |`);
  }
  return lines.join("\n");
}

export function table(head, rows, textColumns = 2) {
  const align = head.map((_, i) => (i < textColumns ? "---" : "---:"));
  return [head, align, ...rows]
    .map((cells) => `| ${cells.join(" | ")} |`)
    .join("\n");
}
