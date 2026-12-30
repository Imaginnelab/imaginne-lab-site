import { filamentLabel, type FilamentOption } from '@/lib/products/filaments';

// The filaments a buyer picked for a cart line, as small swatches with their names and material, and their note.
export function CustomColours({ filaments, note, copy, className }: {
  filaments: FilamentOption[]; note?: string | null; copy: { customColors: string; customNote: string }; className: string;
}) {
  return <>
    <p className={className + ' cart-custom-colours'}>
      <span>{copy.customColors}:</span>
      {filaments.map((filament) => <span className="cart-custom-filament" key={filament.id}>
        <span className="cart-color-swatch" style={{ background: filament.hex }} aria-hidden="true" />{filamentLabel(filament)}</span>)}
    </p>
    {note ? <p className="cart-item-note cart-custom-note">{copy.customNote}: {note}</p> : null}
  </>;
}
