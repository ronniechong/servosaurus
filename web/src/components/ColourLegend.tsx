import { priceColourHex } from '../domain/colour';

const legend = [
  { colour: priceColourHex.green, label: 'cheapest third of prices in view' },
  { colour: priceColourHex.amber, label: 'middle third' },
  { colour: priceColourHex.red, label: 'most expensive third' },
  { colour: priceColourHex.grey, label: 'no price for the selected fuel' },
];

export function ColourLegend() {
  return (
    <section className="mb-3">
      <h3 className="text-sm font-semibold text-slate-900">Map pin colours</h3>
      <p className="mt-1 text-xs text-slate-600">
        Pins rank each station's price for the selected fuel against the other stations in view.
      </p>
      <ul className="mt-2 space-y-1 text-xs text-slate-600">
        {legend.map((item) => (
          <li key={item.label} className="flex items-center gap-2">
            <span
              className="h-3 w-3 shrink-0 rounded-full border-2 border-white ring-1 ring-slate-300"
              style={{ backgroundColor: item.colour }}
            />
            {item.label}
          </li>
        ))}
      </ul>
    </section>
  );
}
