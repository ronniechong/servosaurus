# servosaurus

Current fuel prices for NSW, ACT, Tasmania and Victoria — a free, serverless,
static site. Prices are fetched on a schedule by GitHub Actions and published
as JSON; the site itself never calls the source APIs.

Status: early build.

## Data sources & attribution

- **NSW / ACT / TAS:** [FuelCheck](https://api.nsw.gov.au) (Transport for NSW)
- **VIC:** [Servo Saver Open Data](https://service.vic.gov.au) — © State of
  Victoria accessed via the Victorian Government Service Victoria Platform
- **Postcodes:** [Matthew Proctor's Australian postcodes database](https://matthewproctor.com/australian_postcodes)
- **Basemap & geocoding:** © OpenStreetMap contributors

This project is not affiliated with, endorsed by, or operated by any government body.
