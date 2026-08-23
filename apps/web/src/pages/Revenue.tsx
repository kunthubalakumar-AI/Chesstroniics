import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { REVENUE_CATEGORIES } from "@chesstronics/shared";
import { useApi } from "../lib/useApi";
import { DataTable } from "../components/DataTable";
import { formatCurrency, formatDate, titleCase } from "../lib/format";

interface RevenueTransaction {
  id: string;
  transaction_date: string;
  category_code: string;
  gross_amount: string;
  discount_amount: string;
  refund_amount: string;
  net_amount: string;
  payment_source: string | null;
  settlement_status: string;
}
interface SummaryRow { bucket: string; gross: string; net: string; transaction_count: string }

const GROUP_BY_OPTIONS = ["day", "week", "month", "quarter", "year"] as const;

export function Revenue() {
  const [groupBy, setGroupBy] = useState<(typeof GROUP_BY_OPTIONS)[number]>("month");
  const [category, setCategory] = useState<string>("");

  const { data: summary } = useApi<{ data: SummaryRow[] }>(`/revenue/summary?groupBy=${groupBy}`, [groupBy]);
  const { data: list } = useApi<{ data: RevenueTransaction[]; total: number }>(
    `/revenue?pageSize=50${category ? `&category=${category}` : ""}`,
    [category]
  );

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Revenue</h2>

      <div className="filters-row">
        <label className="muted" style={{ fontSize: 13 }}>
          View:
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as typeof groupBy)} style={{ marginLeft: 8 }}>
            {GROUP_BY_OPTIONS.map((g) => (
              <option key={g} value={g}>
                {titleCase(g)}
              </option>
            ))}
          </select>
        </label>
        <label className="muted" style={{ fontSize: 13 }}>
          Category:
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ marginLeft: 8 }}>
            <option value="">All categories</option>
            {REVENUE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {titleCase(c)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={summary?.data ?? []}>
            <CartesianGrid strokeDasharray="3 3" stroke="#eef0f3" />
            <XAxis dataKey="bucket" fontSize={11} tickFormatter={(v) => (groupBy === "day" ? formatDate(v) : String(v).slice(0, 10))} />
            <YAxis fontSize={12} tickFormatter={(v) => `$${Number(v) / 1000}k`} />
            <Tooltip formatter={(v: number) => formatCurrency(v)} labelFormatter={(v) => String(v)} />
            <Bar dataKey="net" fill="#1454b8" radius={[4, 4, 0, 0]} name="Net Revenue" />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="section-title">Recent Transactions</div>
      <DataTable
        rows={list?.data ?? []}
        emptyLabel="No revenue transactions found."
        columns={[
          { key: "date", header: "Date", render: (r) => formatDate(r.transaction_date) },
          { key: "category", header: "Category", render: (r) => titleCase(r.category_code) },
          { key: "gross", header: "Gross", render: (r) => formatCurrency(r.gross_amount) },
          { key: "discount", header: "Discount", render: (r) => formatCurrency(r.discount_amount) },
          { key: "refund", header: "Refund", render: (r) => formatCurrency(r.refund_amount) },
          { key: "net", header: "Net", render: (r) => formatCurrency(r.net_amount) },
          { key: "source", header: "Source", render: (r) => r.payment_source ?? "—" },
          { key: "status", header: "Settlement", render: (r) => titleCase(r.settlement_status) },
        ]}
      />
    </div>
  );
}
