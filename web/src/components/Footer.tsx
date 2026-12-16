const linkClass =
  'text-emerald-700 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-800';

export function Footer() {
  return (
    <footer className="space-y-2 text-xs leading-5 text-slate-600">
      <p>
        © State of Victoria accessed via the Victorian Government Service Victoria Platform
        (CC BY 4.0;{' '}
        <a
          className={linkClass}
          href="https://service.vic.gov.au/find-services/transport-and-driving/servo-saver/help-centre/servo-saver-public-api/terms-and-acceptable-use-policy"
          target="_blank"
          rel="noreferrer"
        >
          API terms
        </a>
        ).
      </p>
      <p>
        NSW/ACT fuel price data:{' '}
        <a
          className={linkClass}
          href="https://opendata.transport.nsw.gov.au/dataset/fuelcheck"
          target="_blank"
          rel="noreferrer"
        >
          FuelCheck (NSW Fair Trading)
        </a>{' '}
        under CC BY-SA. Source data modified: fuel types normalised, some fields omitted.
      </p>
      <p>
        Postcode data: Matthew Proctor's Australian postcodes database. Basemap: ©
        OpenStreetMap contributors and OpenFreeMap. Geocoding: Photon / OpenStreetMap
        contributors.
      </p>
      <p>
        Brand marks are shown for identification only and belong to their owners. Puma
        Energy logo reproduced under{' '}
        <a
          className={linkClass}
          href="https://creativecommons.org/licenses/by-sa/3.0/"
          target="_blank"
          rel="noreferrer"
        >
          CC BY-SA 3.0
        </a>
        .
      </p>
      <p>
        Prices are as reported by retailers and may be delayed or incorrect — check the
        pump price before paying. Servosaurus is independent and is not affiliated with,
        endorsed by or operated by any government.
      </p>
      <p>
        Privacy: no cookies and no personal data collected. Anonymous usage statistics via
        GoatCounter. Favourites and location choices stay in your browser.
      </p>
    </footer>
  );
}
