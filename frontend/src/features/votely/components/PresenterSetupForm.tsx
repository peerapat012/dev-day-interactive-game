"use client";

import { useState } from "react";
import { duplicateOrders, type Presenter, type PresenterDraft } from "@/lib/votelyWorkflow";
import { Button } from "@/shared/ui/Button";
import { Input } from "@/shared/ui/Input";
import { CloseIcon, PlusIcon } from "@/shared/ui/icons";

const NAME_MAX = 80;
const IDEA_MAX = 160;

type Row = PresenterDraft & { key: number };

function rowsFrom(presenters: Presenter[]): Row[] {
  if (presenters.length === 0) return [{ key: 1, order: 1, name: "", idea: "" }];
  return presenters.map((p, i) => ({ key: i + 1, order: p.order, name: p.name, idea: p.idea }));
}

export function PresenterSetupForm({
  initial,
  saving,
  onSave,
  onCancel,
  allowEmpty = false,
  submitLabel,
}: {
  initial: Presenter[];
  saving: boolean;
  onSave: (drafts: PresenterDraft[]) => void;
  onCancel?: () => void;
  /** Lets the host save with every row blank, for editing a list that may end up empty. */
  allowEmpty?: boolean;
  submitLabel?: string;
}) {
  const [rows, setRows] = useState<Row[]>(() => rowsFrom(initial));
  const filled = rows.filter((r) => r.name.trim()).length;
  const dupes = duplicateOrders(rows);
  const isDuplicate = (row: Row) => Boolean(row.name.trim()) && dupes.has(row.order);

  function update(key: number, patch: Partial<PresenterDraft>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function addRow() {
    setRows((prev) => {
      const nextKey = Math.max(0, ...prev.map((r) => r.key)) + 1;
      const nextOrder = Math.max(0, ...prev.map((r) => r.order)) + 1;
      return [...prev, { key: nextKey, order: nextOrder, name: "", idea: "" }];
    });
  }

  function removeRow(key: number) {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (dupes.size > 0) return;
        onSave(rows.map(({ order, name, idea }) => ({ order, name, idea })));
      }}
    >
      <div className="hidden grid-cols-[5rem_1fr_1.5fr_2.75rem] gap-2 px-1 text-xs font-semibold uppercase tracking-wide text-fg-muted sm:grid">
        <span>Order</span>
        <span>Name</span>
        <span>Idea topic</span>
        <span />
      </div>

      <ul className="flex flex-col gap-3">
        {rows.map((row, index) => (
          <li
            key={row.key}
            className="grid grid-cols-[5rem_1fr_2.75rem] gap-2 rounded-2xl border border-line bg-surface p-3 sm:grid-cols-[5rem_1fr_1.5fr_2.75rem] sm:border-0 sm:bg-transparent sm:p-0"
          >
            <Input
              type="number"
              min={1}
              inputMode="numeric"
              aria-label={`Order for presenter ${index + 1}`}
              aria-invalid={isDuplicate(row)}
              aria-describedby={isDuplicate(row) ? "order-error" : undefined}
              value={row.order}
              onChange={(e) => update(row.key, { order: Number(e.target.value) || 1 })}
              className={`text-center tabular-nums ${isDuplicate(row) ? "border-danger! text-danger" : ""}`}
            />
            <Input
              aria-label={`Name for presenter ${index + 1}`}
              placeholder="Presenter name"
              maxLength={NAME_MAX}
              value={row.name}
              onChange={(e) => update(row.key, { name: e.target.value })}
            />
            <button
              type="button"
              onClick={() => removeRow(row.key)}
              disabled={rows.length === 1}
              aria-label={`Remove presenter ${index + 1}`}
              className="row-span-2 flex min-h-[48px] items-center justify-center rounded-2xl text-fg-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-30 sm:order-last sm:row-span-1"
            >
              <CloseIcon className="size-5" />
            </button>
            <Input
              aria-label={`Idea topic for presenter ${index + 1}`}
              placeholder="Idea topic"
              maxLength={IDEA_MAX}
              value={row.idea}
              onChange={(e) => update(row.key, { idea: e.target.value })}
              className="col-span-2 sm:col-span-1"
            />
          </li>
        ))}
      </ul>

      {dupes.size > 0 ? (
        <p id="order-error" role="alert" className="text-sm text-danger">
          Each presenter needs a different order. Change order {[...dupes].join(", ")}.
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="ghost" onClick={addRow}>
          <PlusIcon className="mr-1.5 size-4" />
          Add presenter
        </Button>
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          {onCancel ? (
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
          <Button type="submit" disabled={saving || (filled === 0 && !allowEmpty) || dupes.size > 0}>
            {saving
              ? "Saving…"
              : (submitLabel ?? `Save ${filled} presenter${filled === 1 ? "" : "s"} and open lobby`)}
          </Button>
        </div>
      </div>
    </form>
  );
}
