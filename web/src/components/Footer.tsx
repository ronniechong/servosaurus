export function Footer() {
  return (
    <footer className="space-y-2 text-xs leading-5 text-slate-600">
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
