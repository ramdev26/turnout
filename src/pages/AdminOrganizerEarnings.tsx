import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { formatLKR } from '../utils/money';
import { formatApiError } from '../utils/apiError';
import { AdminShell } from '../components/admin/AdminShell';
import { FlowAlert, FlowCard, FlowStatCard, APP_FLOW_UI } from '../components/flow/FlowPrimitives';
import { BASADMIN_BASE } from '../utils/adminNav';
import { Skeleton } from '../components/ui/Feedback';

type ExceptionRow = {
  orderId: string;
  amount: number;
  createdAt: string | null;
  orderStatus: string;
  settlementStatus: string;
  eventId: string;
  eventTitle: string;
};

export const AdminOrganizerEarnings: React.FC = () => {
  const { organizerId } = useParams<{ organizerId: string }>();
  const ui = APP_FLOW_UI;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [organizerName, setOrganizerName] = useState('');
  const [totals, setTotals] = useState<{ gross: number; platformFee: number; payout: number; qualifyingOrders: number } | null>(
    null
  );
  const [exceptions, setExceptions] = useState<ExceptionRow[]>([]);

  useEffect(() => {
    if (!organizerId) return;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [statementRes, exceptionsRes] = await Promise.all([
          api.get<{
            statement: {
              organizerName: string;
              totals: { gross: number; platformFee: number; payout: number; qualifyingOrders: number };
              impersonation?: boolean;
            };
          }>(`/api/admin/organizers/${organizerId}/earnings/statement?from=2000-01-01&to=2099-12-31&pageSize=1`),
          api.get<{ organizerName: string; exceptions: ExceptionRow[]; count: number }>(
            `/api/admin/organizers/${organizerId}/earnings/exceptions`
          ),
        ]);
        setOrganizerName(statementRes.statement.organizerName || exceptionsRes.organizerName);
        setTotals(statementRes.statement.totals);
        setExceptions(exceptionsRes.exceptions || []);
      } catch (e: unknown) {
        setError(formatApiError(e, 'Could not load organizer earnings'));
      } finally {
        setLoading(false);
      }
    })();
  }, [organizerId]);

  return (
    <AdminShell title="Organizer earnings (admin)">
      <div className="space-y-4">
        <FlowAlert variant="info">
          Impersonation view for organizer #{organizerId}
          {organizerName ? ` (${organizerName})` : ''}. Includes reconciliation exceptions organizers never see.
        </FlowAlert>
        <p className="text-sm">
          <Link to={`${BASADMIN_BASE}/organizers`} style={{ color: ui.accent }}>
            ← Back to organizers
          </Link>
        </p>
        {error ? <FlowAlert variant="error">{error}</FlowAlert> : null}
        {loading ? <Skeleton className="h-40 rounded-2xl" /> : null}
        {!loading && totals ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FlowStatCard label="Qualifying orders" value={totals.qualifyingOrders} />
            <FlowStatCard label="Gross" value={formatLKR(totals.gross)} />
            <FlowStatCard label="Platform fee" value={formatLKR(totals.platformFee)} />
            <FlowStatCard label="Payout" value={formatLKR(totals.payout)} accent={ui.accent} />
          </div>
        ) : null}
        <FlowCard>
          <h2 className="text-lg font-semibold" style={{ color: ui.text }}>
            Reconciliation exceptions ({exceptions.length})
          </h2>
          <p className="mt-1 text-sm" style={{ color: ui.textMuted }}>
            Paid in Turnout without a matching successful PayHere settlement. Excluded from the organizer statement.
          </p>
          {exceptions.length === 0 ? (
            <p className="mt-4 text-sm" style={{ color: ui.textMuted }}>
              No exceptions.
            </p>
          ) : (
            <div className="mt-4 space-y-2">
              {exceptions.map((row) => (
                <div
                  key={row.orderId}
                  className="rounded-xl border px-3 py-2 text-sm"
                  style={{ borderColor: ui.borderColor }}
                >
                  <p className="font-semibold" style={{ color: ui.text }}>
                    Order #{row.orderId} · {formatLKR(row.amount)} · {row.eventTitle}
                  </p>
                  <p className="text-xs" style={{ color: ui.textMuted }}>
                    Created {row.createdAt || '—'} · order status {row.orderStatus} · settlement{' '}
                    {row.settlementStatus}
                  </p>
                </div>
              ))}
            </div>
          )}
        </FlowCard>
      </div>
    </AdminShell>
  );
};
