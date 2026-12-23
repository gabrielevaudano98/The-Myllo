import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { CollaboratorsSection, type CollaboratorsSectionProps } from '../../src/components/CollaboratorsSection';
import { WorkspaceMenu } from '../../src/components/WorkspaceMenu';
import type { MemberView } from '../../src/domain/members';

// Synthetic states of «Collaboratori» (#55). ?state=solo|team|collaborator|off|update|failed and ?theme=dark.
const params = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark');
const state = params.get('state') ?? 'team';

const person = (userId: string, displayName: string, role: MemberView['role'], extra: Partial<MemberView> = {}): MemberView =>
  ({ userId, displayName, role, isMe: false, isCreator: false, joinedAt: '2026-01-01', ...extra });
const marco = person('marco', 'Marco Bianchi', 'owner', { isCreator: true, isMe: state !== 'collaborator' });
const laura = person('laura', 'Laura Verdi', 'member', { isMe: state === 'collaborator' });
const solo = ['solo', 'off', 'update'].includes(state);

const props: CollaboratorsSectionProps = {
  status: state === 'failed' ? 'failed' : 'ready',
  inviting: state === 'off' ? 'off' : state === 'update' ? 'update-required' : 'on',
  myRole: state === 'collaborator' ? 'member' : 'owner',
  companyName: 'Colori Bianchi',
  members: state === 'failed' ? null : solo ? [marco] : [marco, laura],
  invites: state === 'team' ? [{ id: 'i1', label: 'Pino cantiere', expiresAt: '2027-01-02T10:00:00Z', createdAt: '2026-12-22T10:00:00Z' }] : [],
  onCreateInvite: async () => ({ url: 'https://myllo.tyave.com/#/invito/esempio-sintetico-000000' }),
  onShareInvite: () => true,
  onRevokeInvite: async () => {},
  onRemoveMember: async () => { throw new Error('Serve la connessione. Controlla la rete e riprova.'); },
  onChangeRole: async () => {},
  onLeave: async () => {},
  onRetry: () => { document.body.dataset.retried = 'yes'; },
};

createRoot(document.getElementById('root')!).render(
  <main className="workspace-main" style={{ display: 'grid', gap: 24, maxWidth: 720 }}>
    <h1 style={{ font: '400 var(--text-headline)/1.1 var(--font-display)' }}>Collaboratori</h1>
    <CollaboratorsSection {...props} />
    <WorkspaceMenu workspaces={solo ? [{ id: 'a', name: 'Colori Bianchi', active: true, pendingChanges: 0 }]
      : [{ id: 'a', name: 'Colori Bianchi', active: true, pendingChanges: 2 }, { id: 'b', name: 'Edil Rossi', active: false, pendingChanges: 0 }]}
      onSwitch={id => { document.body.dataset.switched = id; }} />
  </main>,
);
