// Data API adapter for the data agreement accepted by the Titolare (migration 0013). Read under RLS;
// written only through the SECURITY DEFINER RPC, which records user, time and company details.
import { dataApi } from '../../integrations/neon/client';
import { AGREEMENT_VERSION, type LinkCompany } from '../../domain/clientLinkRules';
import type { AcceptedAgreement } from '../../legal/dataAgreement';

type Row = Record<string, unknown>;
interface Result { data: unknown; error: unknown; status?: number }
interface Query extends PromiseLike<Result> { eq(column: string, value: unknown): Query }
export interface AgreementsClient {
  from(table: string): { select(columns: string): Query };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Result>;
}

const MISSING = ['PGRST202', 'PGRST205', '42P01', '42883'];
/** The server does not have 0013 yet: links stay off. */
export const isAgreementsUnavailable = (error: unknown) => MISSING.includes(String((error as { code?: unknown } | null)?.code));

const toAgreement = (row: Row): AcceptedAgreement => {
  const controller = (row.controller ?? {}) as Partial<LinkCompany>;
  return {
    version: String(row.version), acceptedAt: String(row.accepted_at), acceptedBy: String(row.accepted_by), textSha256: String(row.text_sha256),
    controller: { name: controller.name ?? '', address: controller.address ?? '', vat: controller.vat ?? '', email: controller.email ?? '' },
  };
};
const failure = ({ error, status }: Result) => typeof status === 'number' && error && typeof error === 'object' ? { ...error, status } : error;

export function createAgreementsApi(client: AgreementsClient) {
  return {
    /** The acceptance of the current wording, or null when the Titolare has not accepted it. */
    async current(workspaceId: string): Promise<AcceptedAgreement | null> {
      const result = await client.from('workspace_agreements').select('version, accepted_at, accepted_by, text_sha256, controller')
        .eq('workspace_id', workspaceId).eq('version', AGREEMENT_VERSION);
      if (result.error) throw failure(result);
      const [row] = Array.isArray(result.data) ? result.data as Row[] : [];
      return row ? toAgreement(row) : null;
    },
    /** Idempotent: a second acceptance of the same version returns the first one. */
    async accept(workspaceId: string, controller: LinkCompany, textSha256: string): Promise<AcceptedAgreement> {
      const result = await client.rpc('myllo_accept_agreement', {
        p_workspace_id: workspaceId, p_version: AGREEMENT_VERSION, p_text_sha256: textSha256, p_controller: controller,
      });
      if (result.error) throw failure(result);
      return toAgreement((result.data ?? {}) as Row);
    },
  };
}

export const agreementsApi = createAgreementsApi(dataApi as unknown as AgreementsClient);
