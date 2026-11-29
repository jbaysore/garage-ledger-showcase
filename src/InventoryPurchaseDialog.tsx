import { useState } from "react";
import { ReceiptText, X } from "lucide-react";
import { api, date, money, parseMoney, type RecordData } from "./api";
import { useDialog } from "./useDialog";

export default function InventoryPurchaseDialog({
  item,
  events,
  purchases,
  onClose,
  onSaved,
  onOpen,
}: {
  item: RecordData;
  events: { type: string; data: { quantity?: number } }[];
  purchases: RecordData[];
  onClose: () => void;
  onSaved: (transaction: RecordData) => Promise<void>;
  onOpen: (transaction: RecordData) => void;
}) {
  const openingQuantity =
    !purchases.length &&
    events.find((e) => e.type === "Opening stock")?.data.quantity;
  const [quantity, setQuantity] = useState(
    String(openingQuantity || item.quantity || 1),
  );
  const [purchaseDate, setPurchaseDate] = useState(item.purchaseDate || date());
  const [vendor, setVendor] = useState(item.vendor || "");
  const [title, setTitle] = useState(item.title);
  const [notes, setNotes] = useState(item.notes || "");
  const [totalOverride, setTotalOverride] = useState<string | null>(null);
  const [addStock, setAddStock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key] = useState(() => crypto.randomUUID());
  const dialogRef = useDialog(() => {
    if (!busy) onClose();
  });
  const suggestedCents =
    item.unitCostCents != null &&
    quantity !== "" &&
    Number.isFinite(Number(quantity))
      ? Math.round(item.unitCostCents * Number(quantity))
      : null;
  const total =
    totalOverride ??
    (suggestedCents == null ? "" : (suggestedCents / 100).toFixed(2));
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Record inventory purchase"
        className="editor inventory-purchase-editor"
      >
        <header>
          <div>
            <span className="eyebrow">
              {item.type === "Part" ? "CAR PARTS" : "INVENTORY"} → TRANSACTIONS
            </span>
            <h2>Record purchase</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close purchase"
            disabled={busy}
            onClick={onClose}
          >
            <X />
          </button>
        </header>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            try {
              const count = Number(quantity);
              const amountCents = parseMoney(total);
              if (!Number.isFinite(count) || count <= 0)
                throw Error("Enter a purchased quantity greater than zero");
              if (amountCents == null || amountCents <= 0)
                throw Error("Enter the total paid for this purchase");
              if (!purchaseDate) throw Error("Enter a purchase date");
              const transaction = await api(
                "/records/transactions",
                {
                  title,
                  itemId: item.id,
                  vehicleId: item.vehicleId || "",
                  direction: "Expense",
                  date: purchaseDate,
                  vendor,
                  quantity: count,
                  amountCents,
                  stockAlreadyRecorded: !addStock,
                  notes,
                  links: item.links || [],
                },
                "POST",
                key,
              );
              await onSaved(transaction);
            } catch (e: any) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="purchase-item-summary">
            <strong>{item.title}</strong>
            <span>
              {item.quantity} {item.unit} currently in stock
            </span>
          </p>
          {!!purchases.length && (
            <div className="purchase-existing">
              <p>
                This item already has{" "}
                {purchases.length === 1
                  ? "a recorded purchase"
                  : `${purchases.length} recorded purchases`}
                . Review before adding another.
              </p>
              {purchases.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  className="related-link"
                  disabled={busy}
                  onClick={() => onOpen(p)}
                >
                  <span>
                    {p.date} · {money(p.amountCents)}
                    {p.vendor ? ` · ${p.vendor}` : ""}
                  </span>
                  <ReceiptText size={15} />
                </button>
              ))}
            </div>
          )}
          <div className="form-grid">
            <label className="wide">
              Description
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              Quantity purchased · {item.unit || "each"}
              <input
                required
                type="number"
                min="0"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </label>
            <label>
              Total paid · USD
              <input
                required
                inputMode="decimal"
                placeholder="0.00"
                value={total}
                onChange={(e) => setTotalOverride(e.target.value)}
              />
            </label>
            <p className="form-help wide">
              {item.unitCostCents != null
                ? `Suggested total uses your stored unit cost of ${money(item.unitCostCents)} × quantity. `
                : "No price has been recorded yet. "}
              Adjust the total for tax, shipping, or discounts.
              {openingQuantity
                ? " Quantity starts from the original opening stock, including any since used."
                : ""}
            </p>
            <label>
              Purchase date
              <input
                required
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </label>
            <label>
              Vendor
              <input
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
              />
            </label>
          </div>
          <label className="detail-step purchase-stock-option">
            <input
              type="checkbox"
              checked={addStock}
              onChange={(e) => setAddStock(e.target.checked)}
            />
            <span>Add this quantity to stock</span>
          </label>
          <p className="form-help">
            {addStock
              ? `Saving records an expense and adds ${quantity || "the purchased quantity"} ${item.unit || "units"} to inventory.`
              : "This item is already in inventory. Saving records its expense without changing stock."}
          </p>
          <label>
            Notes
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <footer>
            <button type="button" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="primary" disabled={busy}>
              <ReceiptText size={16} />
              {busy ? "Saving…" : "Record transaction"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
