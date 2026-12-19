import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageSelectModal } from '../../src/components/LanguageSelectModal';
import { generatePDF } from '../../src/services/pdfService';
import '../../src/index.css';
import '../../src/styles/workspace.css';

// Synthetic quote only. Photos are canvas images whose pixel width identifies them.
const png = (w: number) => { const c = document.createElement('canvas'); c.width = w; c.height = 20; c.getContext('2d')!.fillRect(0, 0, w, 20); return c.toDataURL('image/png'); };
const room = (id: string, photos: any[]) => ({
  id, name: `Ambiente ${id}`, surfaceType: 'TUTTO', priceMode: 'unified', paintType: 'Idropittura', paintCostPerSqm: 8,
  ceilingPaintCost: 6, dimensions: { length: 0, width: 0, height: 0 }, areaWalls: 28, areaCeiling: 12, totalArea: 40,
  extras: [{ id: 'p', name: 'Tinteggiatura', type: 'fixed', price: 100, quantity: 1 }], roomTotalCost: 0, referencePhotos: photos,
});

function Fixture() {
  const scenario = new URLSearchParams(location.search).get('scenario') ?? 'three';
  const quote: any = useMemo(() => {
    const base = { id: 'q', quoteNumber: 'T-1', date: '19/12/2026', type: 'INTERNI', pdfLanguage: 'it', discount: 0 };
    if (scenario === 'none') return { ...base, rooms: [room('A', [])] };
    if (scenario === 'broken') return { ...base, rooms: [room('A', [
      { id: 'a1', name: 'Foto uno', dataUrl: png(31) },
      { id: 'a2', name: 'Foto due (altro dispositivo)', dataUrl: '' },
      { id: 'a3', name: 'Foto tre (corrotta)', dataUrl: 'data:image/png;base64,AAAA' },
    ])] };
    return { ...base, rooms: [
      room('A', [{ id: 'a1', name: 'Foto uno', dataUrl: png(31) }, { id: 'a2', name: 'Foto due', dataUrl: png(32) }]),
      room('B', [{ id: 'b1', name: 'Foto tre', dataUrl: png(33) }]),
    ] };
  }, [scenario]);
  const [result, setResult] = useState('');
  const [open, setOpen] = useState(true);
  return <main className="studio workspace">
    <button onClick={() => setOpen(true)}>Apri opzioni PDF</button>
    <output data-testid="result">{result}</output>
    <LanguageSelectModal isOpen={open} quote={quote} onClose={() => setOpen(false)} onConfirm={async (_lang, options) => {
      setOpen(false);
      const doc = await generatePDF(quote, { name: 'Cliente' } as any, { name: 'Ditta' } as any, { ...options, hideFooter: true });
      const raw = doc.output() as string;
      const widths = [...raw.matchAll(/\/Subtype \/Image[^>]*?\/Width (\d+)|\/Width (\d+)[^>]*?\/Subtype \/Image/g)].map(m => Number(m[1] ?? m[2]));
      setResult(JSON.stringify({ pages: doc.getNumberOfPages(), widths: widths.filter(w => w >= 31 && w <= 33).filter((w, i, a) => a.indexOf(w) === i) }));
    }} />
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
