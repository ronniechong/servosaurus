export function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-white px-3 py-1.5 text-[10px] leading-4 text-slate-600 lg:py-2 lg:text-[11px] lg:leading-5">
      <p>© State of Victoria accessed via the Victorian Government Service Victoria Platform</p>
      <p>
        NSW/ACT fuel price data: FuelCheck (Transport for NSW). Postcode data: Matthew Proctor's
        Australian postcodes database. Basemap: © OpenStreetMap contributors and OpenFreeMap.
        Geocoding: Photon / OpenStreetMap contributors.
      </p>
      <p>
        Data licences: NSW/ACT FuelCheck data is licensed Creative Commons Attribution Share-Alike;
        Victorian API data is licensed Creative Commons Attribution 4.0 and subject to Service
        Victoria terms. Servosaurus is independent and is not affiliated with, endorsed by or
        operated by any government.
      </p>
    </footer>
  );
}
