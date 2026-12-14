export const config = {
  mapStyleUrl: 'https://tiles.openfreemap.org/styles/liberty',
  defaultCenter: { lat: -37.8136, lon: 144.9631 },
  defaultZoom: 11,
  australiaBounds: [
    [112, -44.5],
    [154.5, -9.5],
  ] as [[number, number], [number, number]],
  defaultFuelType: 'U91',
  photonEndpoint: 'https://photon.komoot.io/api/',
  geoapifyEndpoint: 'https://api.geoapify.com/v1/geocode/search',
  geocoderProvider: 'photon' as 'photon' | 'geoapify',
  geoapifyApiKey: import.meta.env.VITE_GEOAPIFY_API_KEY as string | undefined,
};
