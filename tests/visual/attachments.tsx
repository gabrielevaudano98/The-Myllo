import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AttachmentUploader, type AttachmentView, type UploadState } from '../../src/components/AttachmentUploader';
import { preparePhotos } from '../../src/services/attachments/migrator';
import '../../src/index.css';
import '../../src/styles/workspace.css';

// Photo uploader with synthetic data and no network (#61).
// ?view=states (default) | empty | local ; &theme=dark
const params = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark');
const view = params.get('view') ?? 'states';

const thumb = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#8aa"/></svg>')}`;
const states: UploadState[] = ['queued', 'uploading', 'ready', 'failed', 'local', 'waiting-network', 'deleted'];
const seed: AttachmentView[] = states.map((state, i) => ({
  id: state, name: `foto-${i + 1}.jpg`, thumbUrl: state === 'waiting-network' ? undefined : thumb, caption: state === 'ready' ? 'Muffa sul soffitto' : '',
  visibility: i % 2 ? 'client' : 'internal', state,
  ...(state === 'uploading' ? { progress: 0.4 } : {}), ...(state === 'failed' ? { error: 'Caricamento non riuscito.' } : {}),
}));

function Demo() {
  const [items, setItems] = useState<AttachmentView[]>(view === 'states' ? seed : []);
  const [done, setDone] = useState('');
  const patch = (id: string, change: Partial<AttachmentView>) => setItems(list => list.map(item => item.id === id ? { ...item, ...change } : item));
  return <>
    <AttachmentUploader kind="reference" items={items} storageAvailable={view !== 'local'} quota={{ usedBytes: 1.2 * 1024 ** 3, limitBytes: 5 * 1024 ** 3 }}
      onAdd={files => {
        void preparePhotos(files, photo => setItems(list => [...list, {
          id: `${list.length}-${photo.name}`, name: photo.name, thumbUrl: URL.createObjectURL(new Blob([Uint8Array.from(atob(photo.dataUrl.split(",")[1]), c => c.charCodeAt(0))], { type: "image/jpeg" })), caption: '', visibility: 'internal', state: 'queued',
        }])).then(outcomes => setDone(`${outcomes.filter(o => o.result === 'added').length} pronte`));
      }}
      onCaptionChange={(id, caption) => patch(id, { caption })}
      onVisibilityChange={(id, visibility) => patch(id, { visibility })}
      onRemove={id => patch(id, { state: 'deleted' })}
      onRetry={id => patch(id, { state: 'queued', error: undefined })}
      onReorder={ids => setItems(list => ids.map(id => list.find(item => item.id === id)!))} />
    <label style={{ display: 'block' }}>Note<input data-testid="note" style={{ border: '1px solid', minHeight: 44 }} /></label>
    <output data-testid="done">{done}</output>
  </>;
}

createRoot(document.getElementById('root')!).render(
  <main className="studio workspace" style={{ padding: 16 }}>
    <h1>Foto</h1>
    <Demo />
  </main>,
);
