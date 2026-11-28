import { useEffect, useState } from "react";
import {
  listQueue,
  openBook,
  merchantAccount,
  type QueueRecord,
  type Customer,
  type LocalAgreement,
  type Snapshot,
} from "./book";
import { syncQueue } from "./sync";
export function useBook() {
  const [data, setData] = useState<{
    queue: QueueRecord[];
    customers: Customer[];
    agreements: LocalAgreement[];
    snapshots: Snapshot[];
  }>({ queue: [], customers: [], agreements: [], snapshots: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const db = await openBook();
        const [queue, customers, agreements, snapshots] = await Promise.all([
          listQueue(),
          db.getAll("customers"),
          db.getAll("agreements"),
          db.getAll("snapshots"),
        ]);
        if (active) {
          setData({ queue, customers, agreements, snapshots });
          setError("");
        }
      } catch {
        if (active)
          setError(
            "Could not open saved records on this phone. Check browser storage permissions.",
          );
      } finally {
        if (active) setLoading(false);
      }
    }
    void refresh();
    window.addEventListener("book-changed", refresh);
    return () => {
      active = false;
      window.removeEventListener("book-changed", refresh);
    };
  }, []);
  return { ...data, loading, error };
}
export function useQueueSync() {
  useEffect(() => {
    void merchantAccount().catch(() => {
      /* The book screen reports storage errors. */
    });
    const sync = () => {
      void syncQueue().catch(() => {
        /* Preserve records until the next availability check. */
      });
    };
    sync();
    const timer = setInterval(sync, 3000);
    window.addEventListener("online", sync);
    window.addEventListener("book-changed", sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", sync);
      window.removeEventListener("book-changed", sync);
    };
  }, []);
}
// Only records the queue will still act on count as pending.
export const needsSync = (r: QueueRecord) =>
  ![
    "Verified on Avalanche",
    "Paid in full",
    "Declined by customer",
    "Cancelled",
    "Failed",
  ].includes(r.state);
