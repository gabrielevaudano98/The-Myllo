import type { QuoteModuleInstance } from '../../types';
import { placeOf } from '../domain/modules';

const Lines = ({ widths }: { widths: number[] }) => <>{widths.map((width, index) => <i key={index} style={{ inlineSize: `${width}%` }} />)}</>;

/** A small page of the PDF that shows where the texts end up. The lists beside it say the same in words. */
export function TextsMap({ items, notes }: { items: QuoteModuleInstance[]; notes: boolean }) {
  const zone = (place: 'start' | 'end', name: string) => {
    const texts = items.filter(item => placeOf(item) === place);
    return <div className="texts-map__zone" data-empty={!texts.length || undefined}>
      <strong>{name}</strong>
      {texts.slice(0, 4).map(item => <span key={item.id}>{item.title || 'Senza titolo'}</span>)}
      {texts.length > 4 && <span>e altri {texts.length - 4}</span>}
    </div>;
  };
  return (
    <figure className="texts-map" aria-hidden="true">
      <figcaption>Così nel PDF</figcaption>
      <div className="texts-map__page">
        <div className="texts-map__head"><b /><Lines widths={[34, 26]} /></div>
        {zone('start', 'Prima dei costi')}
        <div className="texts-map__costs">
          <em>Tabella dei costi</em>
          {[62, 48, 55].map(width => <div key={width}><i style={{ inlineSize: `${width}%` }} /><i style={{ inlineSize: '16%' }} /></div>)}
          <div className="texts-map__total"><i style={{ inlineSize: '20%' }} /><i style={{ inlineSize: '26%' }} /></div>
        </div>
        {zone('end', 'Alla fine')}
        <div className="texts-map__notes" data-empty={!notes || undefined}>Note finali</div>
        <div className="texts-map__sign">Firma del cliente</div>
      </div>
    </figure>
  );
}
